// Tier-3 (2026-05-20) — additive expansion. Manan asked for need_info +
// follow_up_1/2/3 (granular follow-up tracking) and split the four terminal
// "approved/not_approved/cancelled/transferred" values into a *separate*
// admin-only `approval_status` column. The legacy four values stay in this
// enum so 240 imported tasks keep rendering; new code should write the new
// statuses + approval_status independently.
export const TASK_STATUSES = [
  "dont_know",      // "Not Seen" — not yet looked at (amber; grey now = On Hold)
  "not_started",
  "initiated",
  "follow_up",
  "need_help",
  "on_hold",
  "need_info",      // NEW
  "follow_up_1",    // NEW
  "follow_up_2",    // NEW
  "follow_up_3",    // NEW
  "done",
  /**
   * Work STOPPED and will not be finished — the doer's own report, not a
   * verdict. Distinct from `cancelled` (a legacy ruling, retired) and from the
   * owner's `on_hold` (which expects the work to resume). Terminal, so it
   * never counts as pending.
   */
  "abandoned",
  // Legacy terminal values — kept for backward compat with imported data.
  // New code should use the `approval_status` column instead.
  "approved",
  "not_approved",
  "cancelled",
  "transferred",
] as const;

export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Statuses available to non-admin users in the in-app status picker.
 *  The legacy four (approved / not_approved / cancelled / transferred) are
 *  excluded — those are admin-only via the separate approval_status column.
 *  2026-06-08 (sir's changes #2): the granular follow_up_1/2/3 collapsed back
 *  into the single `follow_up`; cancelled is gone (use Archive instead). */
export const USER_TASK_STATUSES = [
  "dont_know",
  "not_started",
  "initiated",
  "follow_up",
  "on_hold",
  "need_info",
  "done",
  // Here as well as in the doer list: this drives the kanban columns and the
  // filter dropdowns, and a status you can set but cannot then find or filter
  // for is how work disappears.
  "abandoned",
] as const satisfies readonly TaskStatus[];

/** What the DOER's own status picker offers — the worker's progress report,
 *  nothing more.
 *
 *  `on_hold` is deliberately absent: putting a task on hold is a MANAGER's
 *  ruling, not a worker's progress report, so it lives in the bulk bar's
 *  "Manager Status" menu as "Mark Hold On". The approval verdicts were never
 *  doer statuses at all — they are `approval_status`, a separate column.
 *  USER_TASK_STATUSES (which keeps on_hold) still drives kanban columns,
 *  filter dropdowns and the importer. */
export const DOER_TASK_STATUSES = [
  "dont_know",
  "not_started",
  "initiated",
  "follow_up",
  "need_info",
  "done",
  // Giving up on a piece of work is a REPORT about it, not a ruling on it —
  // the doer is the one who knows, so it belongs in their list beside "Done".
  "abandoned",
] as const satisfies readonly TaskStatus[];

export const PENDING_STATUSES = [
  "dont_know",
  "not_started",
  "initiated",
  "follow_up",
  "on_hold",
  "need_info",
] as const satisfies readonly TaskStatus[];

/** Statuses retired on 2026-06-08 (sir's changes #2/#4/#6) and 2026-06-10
 *  (need_help). The physical pgEnum keeps them so already-imported rows still
 *  render, but nothing user-facing should offer them: filter them out of every
 *  picker, filter dropdown and kanban column. The follow_up_* rows migrate to
 *  `follow_up`; cancelled/transferred rows migrate to Archived; need_help rows
 *  migrate to `need_info` (see db/migrations/0051_retire_need_help.sql). */
export const DEPRECATED_TASK_STATUSES = [
  "follow_up_1",
  "follow_up_2",
  "follow_up_3",
  "cancelled",
  "transferred",
  "need_help",
] as const satisfies readonly TaskStatus[];

const DEPRECATED_STATUS_SET: ReadonlySet<TaskStatus> = new Set(
  DEPRECATED_TASK_STATUSES,
);

/** True for statuses retired on 2026-06-08 — use to drop them from any
 *  dynamically-built status list (filter options, kanban columns, …). */
export function isDeprecatedStatus(status: TaskStatus): boolean {
  return DEPRECATED_STATUS_SET.has(status);
}

/** What admins see in the in-app status pickers: every live status (incl.
 *  the approval verdicts, so they can force a state) minus retired values. */
export const ADMIN_TASK_STATUSES: readonly TaskStatus[] = TASK_STATUSES.filter(
  (s) => !DEPRECATED_STATUS_SET.has(s),
);

// New admin-only column. Defaults to NULL (no approval verdict yet); the
// terminal verdict moves the task out of "pending" without touching status.
export const APPROVAL_STATUSES = [
  "approved",
  "not_approved",
  "cancelled",
  "transferred",
] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

/**
 * How far a verdict has travelled through two-stage sign-off (migration 0102).
 *
 * A THIRD axis, independent of both `status` (the doer's progress report) and
 * `approval_status` (the manager's verdict). The verdict says *what* was
 * decided; the level says *who has signed it off so far*:
 *
 *   none    → nobody has ruled yet
 *   manager → the doer's manager accepted it
 *   admin   → final sign-off, which only a founder (super-admin) can give
 *
 * Collapsing this into `approval_status` is the classic mistake: it would make
 * "approved" mean two different things depending on who pressed it.
 */
export const APPROVAL_LEVELS = ["none", "manager", "admin"] as const;
export type ApprovalLevel = (typeof APPROVAL_LEVELS)[number];

/** Human labels for the sign-off stages. As with statuses, never inline a
 *  string in a component — read it from here. */
export const APPROVAL_LEVEL_LABELS: Record<ApprovalLevel, string> = {
  none: "Awaiting review",
  manager: "Manager approved",
  admin: "Final sign-off",
};

/* ── Project Plan (migration 0103) ────────────────────────────────────────
 *
 * Two vocabularies on the plan tree, exactly mirroring the two the task module
 * already runs on — the doer's progress report and the manager's verdict —
 * because a project and the actions under it must never be described in two
 * different languages.
 *
 * The working six ARE `DOER_TASK_STATUSES`, spelled out rather than aliased so
 * the DB CHECK constraint in 0103 and this list can be read side by side. The
 * `satisfies` below is what keeps them from drifting apart: drop a value from
 * the doer list and this file stops compiling.
 */
export const PLAN_WORKING_STATUSES = [
  "dont_know", // displays as "Not Read"
  "not_started",
  "initiated",
  "follow_up",
  "need_info",
  "done",
  "abandoned",
] as const satisfies typeof DOER_TASK_STATUSES;
export type PlanWorkingStatus = (typeof PLAN_WORKING_STATUSES)[number];

/**
 * The verdicts an owner or admin may rule.
 *
 * `archived` is in this list because it is one of the things a person picks
 * from the same menu — but it is STORED as `is_archived`, never as a seventh
 * string, which is why the DB CHECK constraint only knows the first four.
 */
export const PLAN_RESTRICTED_STATUSES = [
  "not_approved",
  "approved",
  "on_hold",
  "cancelled",
  "archived",
] as const;
export type PlanRestrictedStatusChoice =
  (typeof PLAN_RESTRICTED_STATUSES)[number];

/** What may actually land in `project_nodes.approval_status` — the choices
 *  above minus `archived`, which is a boolean column of its own. */
export type PlanRestrictedStatus = Exclude<
  PlanRestrictedStatusChoice,
  "archived"
>;

/**
 * Raw timer presses (migration 0102). `text` in the DB rather than a pgEnum so
 * a future 'pause' doesn't need an `ALTER TYPE` outside a transaction.
 */
export const TIME_EVENT_KINDS = ["start", "stop"] as const;
export type TimeEventKind = (typeof TIME_EVENT_KINDS)[number];

// 28 canonical subject categories the New Task form constrains to. Free
// text remains valid in the DB (the column is `text`) — older tasks may
// hold values outside this list; the dropdown adds "Other…" as an escape
// hatch when needed.
// Tier-4 (2026-05-20) — recurrence options for the GCal-style scheduling
// block on each task. Stored as text on tasks.recurrence; null/'none'
// mean a one-off. Not wired to any real calendar (no Google API yet).
export const TASK_RECURRENCES = [
  "none",
  "daily",
  "weekly",
  "monthly",
  "yearly",
] as const;
export type TaskRecurrence = (typeof TASK_RECURRENCES)[number];

export const RECURRENCE_LABELS: Record<TaskRecurrence, string> = {
  none:    "Does not repeat",
  daily:   "Daily",
  weekly:  "Weekly",
  monthly: "Monthly",
  yearly:  "Yearly",
};

export const TASK_SUBJECTS = [
  "Marketing",
  "Exhibition",
  "CP Sign Up",
  "Mandate",
  "Invoicing",
  "MIS",
  "Admin",
  "Recruitment",
  "Accounts",
  "PR",
  "Customer Visit",
  "Documentation",
  "Liasoning",
  "Sales",
  "Systems",
  "KPI",
  "Assessment",
  "Basic Checklist",
  "CF Checklist",
  "Follow Up Basic Docs",
  "Call Client to complete File",
  "Call CP to complete File",
  "Reimbursement",
  "Collection",
  "Lead Management",
  "Agreement Signing",
  "Bank Follow Up",
] as const;
export type TaskSubject = (typeof TASK_SUBJECTS)[number];

export const EMPLOYEE_ROLES = ["doer", "initiator", "both"] as const;
export type EmployeeRole = (typeof EMPLOYEE_ROLES)[number];

export const TASK_PRIORITIES = [
  "imp_urgent",
  "imp_not_urgent",
  "not_imp_urgent",
  "not_imp_not_urgent",
] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

// Manan 2026-05-30 — priorities renamed to a simple 1-4 scale. The
// underlying Eisenhower enum values are unchanged (no data migration); only
// the user-facing labels change, system-wide via this single map.
//   Critical  = Important & Urgent
//   Important = Important, Not Urgent
//   Urgent    = Not Important, Urgent
//   Normal    = Not Important, Not Urgent
export const PRIORITY_LABELS: Record<TaskPriority, string> = {
  imp_urgent:         "Critical",
  imp_not_urgent:     "Important",
  not_imp_urgent:     "Urgent",
  not_imp_not_urgent: "Normal",
};

/**
 * LEGACY seed list — NOT the source of truth for departments.
 *
 * Departments live in the `departments` table and are managed at
 * /admin/departments; read them with `listActiveDepartmentNames()`.  This array
 * survives only so `scripts/sync-departments.ts` can seed a fresh DB.  Do not
 * use it to build pickers or to validate filter input: anything added through
 * the admin UI is absent here, and filtering against it silently drops it.
 */
export const DEPARTMENTS = [
  "Founder Office",
  "Handholding",
  "Apps",
  "Sales",
  "Marketing",
  "Social Media",
  "Accounts",
  "Admin",
  "HR",
  "Consulting",
  "CRM",
] as const;
export type Department = (typeof DEPARTMENTS)[number];

/**
 * 0077 — row-level visibility, shared by tasks and project roots.
 *
 *   private     only the people ON the row (doer / initiator / creator, plus
 *               project members) and the super-admins — the personal space
 *   internal    everyone; the default, and what every pre-existing row got
 *   restricted  the people on the row, the super-admins, and whoever the
 *               matching audience rows name (departments / management / people)
 *
 * Stored as text with a CHECK rather than a pgEnum: adding a value to a
 * Postgres enum needs a standalone `ALTER TYPE … ADD VALUE` outside a
 * transaction, which the migration runner has to special-case (see 0024).
 */
export const VISIBILITIES = ["private", "internal", "restricted"] as const;
export type Visibility = (typeof VISIBILITIES)[number];

/** Who a `restricted` row is opened up to. */
export const AUDIENCE_KINDS = ["department", "management", "employee"] as const;
export type AudienceKind = (typeof AUDIENCE_KINDS)[number];

export const AGE_BUCKETS = [
  { id: "0-3", label: "0-3 days", min: 0, max: 3 },
  { id: "4-7", label: "4-7 days", min: 4, max: 7 },
  { id: "8-14", label: "8-14 days", min: 8, max: 14 },
  { id: "15-20", label: "15-20 days", min: 15, max: 20 },
  { id: "21-30", label: "21-30 days", min: 21, max: 30 },
  { id: "31-45", label: "31-45 days", min: 31, max: 45 },
  { id: "46-60", label: "46-60 days", min: 46, max: 60 },
  { id: "60+", label: "60+ days", min: 61, max: Infinity },
] as const;

export type AgeBucketId = (typeof AGE_BUCKETS)[number]["id"];

// ── Attendance / Incentive / Outstanding (migration 0053) ──────────────────
// Ported from the Altus Ecosystem static forms (2026-06-10). The DB columns
// are `text` (not pgEnums) so these unions are the canonical source of truth.

export const ATTENDANCE_KINDS = ["in", "out"] as const;
export type AttendanceKind = (typeof ATTENDANCE_KINDS)[number];

// Attendance codes. Phase A: P / H/D / A / W/O / incomplete. Phase B (0059)
// adds holiday (H / HP / H-H/D), leave (PL paid, LWP unpaid) and comp-off (CO).
// "WV" (0126): an HR waiver — one payable day, no late/early mark; punches untouched.
export const ATTENDANCE_CODES = ["P","H/D","A","W/O","incomplete","H","HP","H-H/D","PL","LWP","CO","WV"] as const;
export type AttendanceCode = (typeof ATTENDANCE_CODES)[number];
export const ATTENDANCE_CODE_VALUES: Record<AttendanceCode, number> = {
  "P":1, "H/D":0.5, "A":0, "W/O":1, "incomplete":0,
  "H":1, "HP":2, "H-H/D":1.5, "PL":1, "LWP":0, "CO":1,
  "WV":1, // waived: one payable day, like paid leave (approved treatment)
};
export const ATTENDANCE_CODE_LABELS: Record<AttendanceCode, string> = {
  "P":"Present", "H/D":"Half Day", "A":"Absent", "W/O":"Weekly Off", "incomplete":"No Check-out",
  "H":"Holiday", "HP":"Holiday Present", "H-H/D":"Holiday Half-Day",
  "PL":"Paid Leave", "LWP":"Unpaid Leave", "CO":"Comp Off",
  "WV":"Waived",
};

// Phase B (0059) — leave_requests / comp_off_credits enums. The DB columns are
// `text` (not pgEnums) so these unions are the canonical source of truth.
export const LEAVE_KINDS = ["paid","unpaid"] as const;
export type LeaveKind = (typeof LEAVE_KINDS)[number];
export const LEAVE_KIND_LABELS: Record<LeaveKind, string> = {
  paid:   "Paid Leave",
  unpaid: "Unpaid Leave",
};

/** What the employee says the leave is, on the Apply-for-Leave form (0108). */
export const LEAVE_TYPES = ["emergency", "planned"] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];
export const LEAVE_TYPE_LABELS: Record<LeaveType, string> = {
  emergency: "Emergency",
  planned: "Planned",
};

export const LEAVE_STATUS = ["pending","approved","rejected","cancelled"] as const;
export type LeaveStatus = (typeof LEAVE_STATUS)[number];
export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = {
  pending:   "Pending",
  approved:  "Approved",
  rejected:  "Rejected",
  cancelled: "Cancelled",
};

export const COMP_OFF_STATUS = ["open","redeemed"] as const;
export type CompOffStatus = (typeof COMP_OFF_STATUS)[number];
export const PUNCH_SOURCES = ["self","admin"] as const;
export type PunchSource = (typeof PUNCH_SOURCES)[number];
export const PUNCH_REASONS = ["client_visit","wfh","forgot","correction"] as const;
export type PunchReason = (typeof PUNCH_REASONS)[number];

export const INCENTIVE_TYPES = [
  "bss_conversion",
  "sales_pitch",
  "client_happiness",
  "group_intro",
] as const;
export type IncentiveType = (typeof INCENTIVE_TYPES)[number];

export const INCENTIVE_TYPE_LABELS: Record<IncentiveType, string> = {
  bss_conversion:   "BSS Conversion",
  sales_pitch:      "Sales Pitch",
  client_happiness: "Client Happiness",
  group_intro:      "Group Introduction",
};

export const INCENTIVE_STATUSES = ["pending", "approved", "rejected"] as const;
export type IncentiveStatus = (typeof INCENTIVE_STATUSES)[number];

export const INCENTIVE_STATUS_LABELS: Record<IncentiveStatus, string> = {
  pending:  "Pending",
  approved: "Approved",
  rejected: "Rejected",
};

// ── Incentive Tracker (Sales-BH rebuild) — new scheme enums ──────────────────
// These power the rebuilt /incentive engine (docs/incentive-tracker/PLAN.md).
// The four legacy INCENTIVE_TYPES above are removed in the Phase-0 teardown.

/** Sales-order tag that routes a transaction to a rule (PDF §2.5). */
export const ORDER_CATEGORY_CODES = ["A", "B", "C", "N", "I", "R", "V"] as const;
export type OrderCategoryCode = (typeof ORDER_CATEGORY_CODES)[number];

/** Rule line codes A.1…G.2. */
export const INCENTIVE_LINE_CODES = [
  "A.1", "A.2", "A.3", "B.1", "C.1", "D.1", "D.2", "E.1", "F.1", "F.2", "F.3", "G.1", "G.2",
] as const;
export type IncentiveLineCode = (typeof INCENTIVE_LINE_CODES)[number];

export const INCENTIVE_CATEGORY_CODES = ["A", "B", "C", "D", "E", "F", "G"] as const;
export type IncentiveCategoryCode = (typeof INCENTIVE_CATEGORY_CODES)[number];

/** Append-only ledger entry types. */
export const LEDGER_ENTRY_TYPES = [
  "accrual", "decay", "clawback", "discretionary", "reversal", "adjustment",
] as const;
export type LedgerEntryType = (typeof LEDGER_ENTRY_TYPES)[number];

/** Period lifecycle: open → computing → review → locked → paid. */
export const INCENTIVE_PERIOD_STATUSES = ["open", "computing", "review", "locked", "paid"] as const;
export type IncentivePeriodStatus = (typeof INCENTIVE_PERIOD_STATUSES)[number];

export const TESTIMONIAL_KINDS = ["google_review", "email", "letterhead"] as const;
export type TestimonialKind = (typeof TESTIMONIAL_KINDS)[number];

/** Evidence-backed submission review state. */
export const SUBMISSION_REVIEW_STATUSES = ["pending", "approved", "rejected"] as const;
export type SubmissionReviewStatus = (typeof SUBMISSION_REVIEW_STATUSES)[number];

export const MEETING_POTENTIAL_BANDS = ["low", "medium", "high"] as const;
export type MeetingPotentialBand = (typeof MEETING_POTENTIAL_BANDS)[number];

export const OUTSTANDING_STATUSES = [
  "open",
  "partial",
  "paid",
  "written_off",
] as const;
export type OutstandingStatus = (typeof OUTSTANDING_STATUSES)[number];

export const OUTSTANDING_STATUS_LABELS: Record<OutstandingStatus, string> = {
  open:        "Open",
  partial:     "Partially Paid",
  paid:        "Paid",
  written_off: "Written Off",
};

// M5.1 — palette tokens used by status_settings.color_token and accepted by the
// admin ColorPicker. The 6 names map to canonical pill backgrounds; admins can
// also store a raw hex string (validated by lib/validators/color-token.ts).
export const STATUS_COLOR_TOKENS = [
  "blue",
  "green",
  "amber",
  "red",
  "rose",
  "purple",
  // Extended palette for Manan's status colour scheme.
  "yellow",
  "orange",
  "slate",
  "brown",
  "stone",  // light grey
  "cyan",
  "tangerine",
  "crimson",
  "pink",
] as const;
export type StatusColorToken = (typeof STATUS_COLOR_TOKENS)[number];

// ── Outstanding tracker (native rebuild) ───────────────────────────────────
export const OUTSTANDING_CYCLES = [
  "subscription",
  "monthly_bill",
  "full_payment",
  "partial_payment",
  "slabs",
] as const;
export type OutstandingCycle = (typeof OUTSTANDING_CYCLES)[number];
export const OUTSTANDING_CYCLE_LABELS: Record<OutstandingCycle, string> = {
  subscription:    "Subscription",
  monthly_bill:    "Monthly Bill",
  full_payment:    "Full Payment",
  partial_payment: "Partial Payment",
  slabs:           "Slabs",
};

// Subscription billing cadence (iter-2). Stored as text on
// outstanding_contracts.frequency; only meaningful for the subscription cycle.
export const SUBSCRIPTION_FREQUENCIES = [
  "10_days",
  "15_days",
  "30_days",
  "weekly",
] as const;
export type SubscriptionFrequency = (typeof SUBSCRIPTION_FREQUENCIES)[number];
export const SUBSCRIPTION_FREQUENCY_LABELS: Record<SubscriptionFrequency, string> = {
  "10_days": "10 Days",
  "15_days": "15 Days",
  "30_days": "30 Days",
  weekly:    "Weekly",
};

export const GST_RATES = [0, 5, 12, 18, 28] as const;
export type GstRate = (typeof GST_RATES)[number];

// iter-2: the New Contract form offers only 0% / 18% GST (the source sheet
// never used the other slabs). The wider GST_RATES list stays for any legacy
// data / other callers.
export const GST_FORM_RATES = [0, 18] as const;

export const OUTSTANDING_CONTRACT_STATUS = [
  "active",
  "closed",
  "written_off",
] as const;
export type OutstandingContractStatus = (typeof OUTSTANDING_CONTRACT_STATUS)[number];

// Derived per-installment state (never stored).
export const INSTALLMENT_STATES = ["not_due", "due_soon", "overdue", "paid"] as const;
export type InstallmentState = (typeof INSTALLMENT_STATES)[number];

// Overdue-by-days buckets — boundaries match the source dashboard.
export const OUTSTANDING_OVERDUE_BUCKETS = [
  { id: "0-3",   label: "0–3 Days Overdue",   min: 0,  max: 3 },
  { id: "4-7",   label: "4–7 Days Overdue",   min: 4,  max: 7 },
  { id: "8-15",  label: "8–15 Days Overdue",  min: 8,  max: 15 },
  { id: "16-30", label: "16–30 Days Overdue", min: 16, max: 30 },
  { id: "31-45", label: "31–45 Days Overdue", min: 31, max: 45 },
  { id: "46-60", label: "46–60 Days Overdue", min: 46, max: 60 },
  { id: "60+",   label: "60+ Days Overdue",   min: 61, max: Infinity },
] as const;
export type OverdueBucketId = (typeof OUTSTANDING_OVERDUE_BUCKETS)[number]["id"];

// Seed roster values (admin-editable after seeding). Updated for iter-2 to
// match the source sheet's master lists. BSU is intentionally dropped from the
// fresh-seed product list (it stays in the DB for any already-imported rows).
export const SEED_RESPONSIBLES = [
  "Anand Singh",
  "Dhanashree Solkar",
  "Jeevan Bharambe",
  "Kiran Bhosale",
  "Manan Vasa",
  "Mishtie Kanani",
  "Rohan Choudhary",
  "Ruchita Ambre",
  "Rutvisha Mehta",
  "Sanket Thorat",
  "Satish Sonawane",
  "Siddesh Walve",
] as const;
export const SEED_ENTITIES = [
  "JMT Drive Solutions",
  "Unleashed",
  "Cash",
  "Khushboo",
  "MJV HUF",
  "JSV HUF",
  "Dharav Enterprises",
  "Colour Graphics",
  "Smita Raut",
  "Sunil Raut",
] as const;
export const SEED_PRODUCTS = [
  "BSS",
  "Billing",
  "Commission",
  "Consulting",
  "PS",
  "Rent",
  "Retainer",
] as const;
// ── Training Centre (migration 0079) ──────────────────────────────────────
// DB columns are `text` with CHECK constraints, so these unions are the
// canonical source of truth.

export const TRAINING_MATERIAL_KINDS = [
  "video_link",
  "document",
  "pdf",
  "slide",
  "other",
] as const;
export type TrainingMaterialKind = (typeof TRAINING_MATERIAL_KINDS)[number];
export const TRAINING_MATERIAL_KIND_LABELS: Record<TrainingMaterialKind, string> = {
  video_link: "Video link",
  document: "Document",
  pdf: "PDF",
  slide: "Slides",
  other: "Other",
};

export const SELF_LEARNING_KINDS = ["book", "video", "youtube", "other"] as const;
export type SelfLearningKind = (typeof SELF_LEARNING_KINDS)[number];
export const SELF_LEARNING_KIND_LABELS: Record<SelfLearningKind, string> = {
  book: "Book",
  video: "Video",
  youtube: "YouTube",
  other: "Other",
};

// The three Training policy numbers — monthly self-learning target, weekly
// share minimum, session cadence — deliberately do NOT live here. They are org
// policy that admins change from Training → Settings, so they live on
// `org_settings` (migration 0080) and are read via `getTrainingSettings()`.
// Putting them back here would make a policy change a code change again.

// ── Phase 1 master data (migration 0081) ──────────────────────────────────
// DB columns are `text` + CHECK, so these unions are the source of truth.

export const FLANGE_TYPES = ["with_flange", "without_flange", "not_applicable"] as const;
export type FlangeType = (typeof FLANGE_TYPES)[number];
export const FLANGE_TYPE_LABELS: Record<FlangeType, string> = {
  with_flange: "With Flange",
  without_flange: "Without Flange",
  not_applicable: "Not Applicable",
};

export const VOLUME_CLASSES = ["A", "B", "C"] as const;
export type VolumeClass = (typeof VOLUME_CLASSES)[number];
export const VOLUME_CLASS_LABELS: Record<VolumeClass, string> = {
  A: "A — High volume",
  B: "B — Medium volume",
  C: "C — Low volume",
};

export const PURCHASE_PATTERNS = ["regular", "seasonal", "one_time"] as const;
export type PurchasePattern = (typeof PURCHASE_PATTERNS)[number];
export const PURCHASE_PATTERN_LABELS: Record<PurchasePattern, string> = {
  regular: "Regular (monthly)",
  seasonal: "Seasonal (specific cycles)",
  one_time: "One-time",
};

export const CUSTOMER_SENSITIVITIES = ["cost_sensitive", "neutral", "loyal"] as const;
export type CustomerSensitivity = (typeof CUSTOMER_SENSITIVITIES)[number];
export const CUSTOMER_SENSITIVITY_LABELS: Record<CustomerSensitivity, string> = {
  cost_sensitive: "Cost sensitive (price-driven)",
  neutral: "Neutral",
  loyal: "Loyal / relationship-based",
};

/**
 * Editable dropdowns, keyed by `lookup_items.list_key`. Adding a KEY here adds
 * a managed list to /admin/libraries; adding OPTIONS to a list needs no code —
 * that is the whole point of the table.
 */
export const LOOKUP_LISTS = [
  {
    key: "customer_category",
    label: "Customer Categories",
    hint: "What kind of business a customer is — OEM, User, Dealer, Panel Builder and so on. Drives the Category column and filter on Customer Masters.",
  },
  {
    key: "enquiry_pending_reason",
    label: "Enquiry — Pending Reasons",
    hint: "Why an enquiry is still open. Shown wherever an enquiry is parked.",
  },
  {
    key: "enquiry_lost_reason",
    label: "Enquiry — Lost Reasons",
    hint: "Why an enquiry was lost. Drives lost-reason reporting.",
  },
  // 0088 — Create New Client KYC form dropdowns. Each seeded with only the
  // values the reference design showed as selected/example — everything
  // else is left for an admin to add via /master-setup/libraries, same rule
  // customer_category above already follows.
  {
    key: "customer_type",
    label: "Client KYC — Customer Types",
    hint: "The sales channel — OEM (L), OEM (NL), User, Dealer, Sub dealer, Panel Builder/Electrician. Multi-select on the Create New Client KYC form and the Client Master bulk sheet.",
  },
  {
    key: "industry_type",
    label: "Client KYC — Industry Types",
    hint: "Mining, Pharma, Petrochem and so on. Multi-select on the Create New Client KYC form.",
  },
  {
    key: "gst_registration_type",
    label: "Client KYC — GST Registration Types",
    hint: "The seven statutory GST registration types — Regular, Composition, Unregistered, SEZ, Overseas, UIN, Deemed Export.",
  },
  {
    key: "currency",
    label: "Client KYC — Currencies",
    hint: "Billing currency offered on the Create New Client KYC form.",
  },
  {
    key: "country",
    label: "Client KYC — Countries",
    hint: "Country options on the Create New Client KYC form.",
  },
  {
    key: "credit_days",
    label: "Client KYC — Credit Days",
    hint: "Preset credit-period options (plain numbers — rendered as \"N days\").",
  },
  {
    key: "kyc_payment_terms",
    label: "Client KYC — Payment Terms",
    hint: "Against Delivery, Advance and so on. Separate from the free-text Payment Terms field elsewhere in Masters.",
  },
  {
    key: "freight_charges",
    label: "Client KYC — Freight Charges",
    hint: "Who bears freight — Paid by Us, To Pay and so on.",
  },
  {
    key: "transporter",
    label: "Client KYC — Transporters",
    hint: "Preferred transporter options on the Create New Client KYC form.",
  },
  {
    key: "quantity_deviation",
    label: "Client KYC — Quantity Deviation",
    hint: "Allowed order-quantity tolerance, e.g. ±5%.",
  },
  {
    key: "bank_account_type",
    label: "Client KYC — Bank Account Types",
    hint: "Current, Savings and so on.",
  },
  {
    key: "bank_name",
    label: "Client KYC — Bank Names",
    hint: "Seeded empty — add the banks your clients actually use.",
  },
  // Added with Client Master DD, which made every Client KYC dropdown
  // editable. Both were previously fixed: Credit Limit was a free-text number
  // and State came from the hardcoded GST state list.
  {
    key: "credit_limit",
    label: "Client KYC — Credit Limits",
    hint: "Preset credit-limit figures offered on the Create New Client KYC form.",
  },
  {
    key: "state",
    label: "Client KYC — States",
    hint: "The State dropdown on client addresses. Falls back to the official GST state list while empty.",
  },
  // Sales Order import: the WMS has no ledger master, so the Tally ledgers an order may use (sales, tax,
  // freight, round-off, additional cost) are listed here. Seeded empty — nothing is invented.
  {
    key: "tally_ledger",
    label: "Sales Orders — Tally Ledgers",
    hint: "The Tally ledgers a Sales Order may use besides the customer: sales, tax, freight, round-off, additional cost. While empty, ledger names in an import aren't checked; once any are listed, an order using a ledger not listed here is held back until it is matched or added.",
  },
] as const;
export type LookupListKey = (typeof LOOKUP_LISTS)[number]["key"];

/** The list key whose options populate the customer Category dropdown. */
export const CUSTOMER_CATEGORY_LIST_KEY = "customer_category";

export const IMPORT_SOURCES = ["csv", "google_sheets", "tally"] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number];
export const IMPORT_SOURCE_LABELS: Record<ImportSource, string> = {
  csv: "CSV upload",
  google_sheets: "Google Sheets export",
  tally: "Tally extract",
};

export const IMPORT_TARGETS = [
  "customers",
  "products",
  "skus",
  "categories",
  // 0084 — Tally actuals for Targets & Forecasts. Lands in `forecast_actuals`,
  // never in `sales_orders`, so an import can't move anybody's incentive.
  "forecast_actuals",
] as const;
export type ImportTarget = (typeof IMPORT_TARGETS)[number];

/* ── Targets & Forecasts (0084) ─────────────────────────────────────────────*/

/**
 * The four levels the annual turnover target breaks into. Ordered
 * coarse → fine; `lib/targets/period.ts` relies on that order for the cascade.
 */
export const FORECAST_PERIOD_KINDS = ["annual", "quarter", "month", "week"] as const;
export type ForecastPeriodKind = (typeof FORECAST_PERIOD_KINDS)[number];

export const FORECAST_PERIOD_LABELS: Record<ForecastPeriodKind, string> = {
  annual: "Annual",
  quarter: "Quarterly",
  month: "Monthly",
  week: "Weekly",
};

/** How many children each level seeds into. Month→week is the "divide by 4". */
export const FORECAST_CHILD_COUNT: Record<ForecastPeriodKind, number> = {
  annual: 4, // → quarters
  quarter: 3, // → months
  month: 4, // → weeks
  week: 0, // leaf
};

export const TALLY_MAPS_TO = ["customer", "supplier", "product", "ignore"] as const;
export type TallyMapsTo = (typeof TALLY_MAPS_TO)[number];
export const TALLY_MAPS_TO_LABELS: Record<TallyMapsTo, string> = {
  customer: "Customer master",
  supplier: "Supplier (not imported as customer)",
  product: "Product master",
  ignore: "Ignore",
};

/**
 * One row of the permission matrix (/master-setup/access-control).
 *
 *   defaultAllowed    the built-in default when nobody has set anything.
 *   group             heading the matrix shows the row under; absent = a
 *                     field-edit right (the original rows).
 *   sensitive         only super-admins may grant or revoke it, and it is
 *                     never implied by admin or super-admin status: the person
 *                     (or their department, or the org-wide row) must be
 *                     granted it explicitly.
 *   adminBypass       false = admins don't get it automatically (default true).
 *   superAdminBypass  false = super-admins don't get it automatically (default true).
 */
export interface PermissionFieldDef {
  key: string;
  label: string;
  hint: string;
  defaultAllowed: boolean;
  group?: string;
  sensitive?: boolean;
  adminBypass?: boolean;
  superAdminBypass?: boolean;
}

/**
 * Sensitive fields and capabilities whose rights are toggled per
 * person/department in /master-setup/access-control. Adding one here adds a row
 * to the matrix; the guards are `canEditField()` / `requireCapability()` in
 * lib/auth/field-access.ts and lib/auth/capability.ts.
 */
export const PERMISSION_FIELDS = [
  {
    key: "enquiry.quantity",
    label: "Enquiry — Quantity",
    hint: "Edit quantities on an enquiry line.",
    defaultAllowed: true,
  },
  {
    key: "enquiry.avg_rate",
    label: "Enquiry — Average Rate",
    hint: "Edit the average rate on an enquiry line.",
    defaultAllowed: false,
  },
  {
    key: "forecast.quantity",
    label: "Forecast — Quantity",
    hint: "Edit forecast quantities during sales forecasting.",
    defaultAllowed: true,
  },
  {
    key: "forecast.avg_rate",
    label: "Forecast — Average Rate",
    hint: "Edit the average rate during sales forecasting.",
    defaultAllowed: false,
  },
  {
    key: "master.product",
    label: "Masters — Products & SKUs",
    hint: "Create and edit product masters.",
    defaultAllowed: false,
  },
  {
    key: "master.customer",
    label: "Masters — Customers",
    hint: "Create and edit customer masters.",
    defaultAllowed: false,
  },
  // ── Collections. The Forms area (where Collection lives) is admin-only, so
  // these refine what an admin may do there. Ordinary operations keep today's
  // behaviour — every admin, unless denied — and the sensitive ones need an
  // explicit grant, made by a super-admin.
  {
    key: "collection.view",
    label: "Collections — View",
    hint: "Open the Collection Dashboard, Tracker and Collection Master.",
    defaultAllowed: false,
    group: "Collections",
  },
  {
    key: "collection.master.import",
    label: "Collections — Import Collection Master",
    hint: "Preview and import (or re-import) the company master file.",
    defaultAllowed: false,
    group: "Collections",
  },
  {
    // The Collection Tracker's Bulk Upload. Holding it shows the Bulk Upload
    // button and allows the preview and the confirmed import; without it the
    // button is not rendered and both server actions refuse. Explicit grant
    // only — never implied by admin or super-admin status.
    key: "collection.balances.import",
    label: "Collection Tracker — Bulk Upload",
    hint: "Show and use Bulk Upload in the Collection Tracker: preview a Tally customer summary (Debit / Credit) and confirm the import. The latest confirmed upload replaces the balances shown.",
    defaultAllowed: false,
    group: "Collections",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "collection.followup.write",
    label: "Collections — Follow-ups",
    hint: "Save next follow-up dates and notes in the Tracker.",
    defaultAllowed: false,
    group: "Collections",
  },
  {
    key: "collection.confirmation.set",
    label: "Collections — Amount confirmation",
    hint: "Set the Collection Amount Confirmation: enter the confirmed amount in the Tracker (and the Yes / No answer where an approved source supplies the outstanding amount).",
    defaultAllowed: false,
    group: "Collections",
  },
  {
    key: "collection.escalation.create",
    label: "Collections — Escalate for review",
    hint: "Escalate a company to the escalation reviewers.",
    defaultAllowed: false,
    group: "Collections",
  },
  {
    key: "collection.coordinator.assign",
    label: "Collections — Assign Sales Coordinator",
    hint: "Set or correct a company's Sales Coordinator in the Tracker.",
    defaultAllowed: false,
    group: "Collections",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    // The Commitment section inside the Collection Tracker's company popup
    // (view). Independent of the Commitments & Escalations PAGE below: this
    // never opens that page, and that page's key never opens this section.
    key: "collection.commitments.view",
    label: "Collection Tracker — Company Popup — Commitment Section: View",
    hint: "Show the Commitment section in a company's popup in the Collection Tracker: commitment status, committed amount, committed date and Tracker comments. Does not open the Commitments & Escalations page.",
    defaultAllowed: false,
    group: "Collections",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "collection.commitments.edit",
    label: "Collection Tracker — Company Popup — Commitment Section: Record",
    hint: "Record a new committed amount and date from a company's popup in the Collection Tracker. Give with the View permission above to also see what was recorded.",
    defaultAllowed: false,
    group: "Collections",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    // The separate Commitments & Escalations page (Collection rail). Opening
    // it needs THIS key; what the page shows still follows the popup View key
    // (commitment columns) and Review escalations (escalation column). Explicit
    // grant only — never implied by admin or super-admin status, and never by
    // the popup keys.
    key: "collection.commitments.page",
    label: "Collection — Commitments Page Access",
    hint: "Open the Commitments page from the Collection sidebar (all companies' recorded commitments; seeing them also needs Commitment Section: View). With both, the holder can also edit and delete ANY comment shown on that page (not only their own). Separate from the company popup's Commitment section: holding one never gives the other. Escalations have their own page, opened with Review escalations.",
    defaultAllowed: false,
    group: "Collections",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "collection.escalation.review",
    label: "Collections — Review escalations",
    hint: "Receive and review open escalations (every holder is a reviewer).",
    defaultAllowed: false,
    group: "Collections",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "collection.escalation.close",
    label: "Collections — Close escalations",
    hint: "Close an open escalation.",
    defaultAllowed: false,
    group: "Collections",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    // Ordinary (like collection.view): the log itself holds only what Tracker
    // users already see — company, dates, source and final figures. Restricted
    // history inside a log (commitments, escalations) keeps its own sensitive
    // capability; holding this one never reveals it.
    key: "collection.logs.view",
    label: "Collections — View Collection Logs",
    hint: "Open Collection Logs: companies whose collection was closed, with their history (read-only).",
    defaultAllowed: false,
    group: "Collections",
  },
  {
    // Widens the Collection scope (lib/collections/scope-server.ts) from the
    // holder's own Sales Coordinator companies to EVERY company — what a
    // super-admin sees. Sensitive: explicit grant only, never implied by admin
    // or super-admin status, so nobody's view widens until it is granted. It
    // only widens WHICH companies the Collection screens list; each screen and
    // action still needs its own capability (commitments, escalations, assign
    // Sales Coordinator, …), and holding this grants none of them.
    key: "collection.tracker.view_all",
    label: "Collection Tracker — View All Collection Person Data",
    hint: "See every company in the Collection Tracker and the other Collection screens — those of every Collection Person, plus unassigned ones — instead of only the companies assigned to you. Grants nothing else: commitments, escalations, assigning Sales Coordinators and the other Collection permissions stay separate.",
    defaultAllowed: false,
    group: "Collections",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    // MARK AS PRIORITY in the Collection Tracker (and removing it). Ordinary,
    // like Follow-ups: admins hold it through the admin bypass unless denied;
    // a specific person can be granted it. Who holds it decides who can mark —
    // nobody is named in code.
    key: "collection.priority.set",
    label: "Collection Tracker — Mark as Priority",
    hint: "Mark a company as a priority in the Collection Tracker (yellow, at the top of the list) and remove the mark again. Who marked it and when is recorded.",
    defaultAllowed: false,
    group: "Collections",
  },
  {
    // COLLECTION DONE in the Collection Tracker and PAYMENT DONE on the
    // Commitments page (one action). Sensitive — explicit grant only, never
    // implied by admin or super-admin status: it moves a company out of
    // everyone's Tracker into Collection Logs (a closure episode, migration
    // 0144) until a newly confirmed Bulk Upload gives it a non-zero Debit or Credit. Also undoes an
    // older done mark, which only faded the row.
    key: "collection.done.set",
    label: "Collection Tracker — Collection Done",
    hint: "Mark a company's collection as done — Collection Done in the Collection Tracker, Payment Done on the Commitments page. The company moves to Collection Logs with everything recorded (comments, commitments, confirmations, escalations, balances) and returns to the Tracker when a newly confirmed Bulk Upload gives it a non-zero Debit or Credit. Who did it and when is recorded. Also undoes an older Collection Done mark.",
    defaultAllowed: false,
    group: "Collections",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  // ── Daily Compliance Checklist (DCC). Ordinary keys: admins hold them through
  // the admin bypass; a specific person or everyone can be granted them. A
  // manager still sees their own reporting line without either (lib/dcc/access.ts).
  {
    key: "dcc.team.view",
    label: "DCC — View every employee's checklist",
    hint: "Open any employee's Daily Compliance Checklist and the DCC Team dashboard, not only your own and your reporting line's. Filling stays each person's own.",
    defaultAllowed: false,
    group: "Daily Compliance (DCC)",
  },
  {
    key: "dcc.kpi.manage",
    label: "DCC — Configure KPIs",
    hint: "Add, edit, reorder and remove the KPI parameters on the checklists you can see: which employee has which KPI, its frequency, answer type and target.",
    defaultAllowed: false,
    group: "Daily Compliance (DCC)",
  },
  // ── Leave approvals. Leave requests are personal HR data, so all three need an
  // explicit grant made by a super-admin; nothing is implied by admin status.
  // `leave_approvers` only decides where a new request is ROUTED — who may see
  // and decide is these grants.
  {
    key: "leave.approvals.view",
    label: "Leave approvals — View queue",
    hint: "Open Leave Approvals and see the pending requests assigned to you.",
    defaultAllowed: false,
    group: "Leave approvals",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "leave.approvals.decide",
    label: "Leave approvals — Approve or reject",
    hint: "Approve or reject leave requests assigned to you. Viewing the queue is a separate permission.",
    defaultAllowed: false,
    group: "Leave approvals",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "leave.approvals.override",
    label: "Leave approvals — Act on any request",
    hint: "With 'Approve or reject' (and 'View queue'): see and decide pending requests assigned to other approvers, or to nobody. Never your own.",
    defaultAllowed: false,
    group: "Leave approvals",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  // ── Attendance settings (Admin Panel → Attendance Settings): shift timings and
  // check-in / check-out grace decide who is late or left early, so it is an
  // explicit grant made by a super-admin, never implied by admin status.
  // Super-admins themselves may always manage it (lib/auth/attendance-settings.ts).
  {
    key: "attendance.settings.manage",
    label: "Attendance settings — Manage shifts and grace periods",
    hint: "Create and change work shifts, assign them to employees or departments, and set the check-in and check-out grace periods (Admin Panel → Attendance Settings). Super-admins always have this.",
    defaultAllowed: false,
    group: "Attendance settings",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  // ── Attendance waivers (HR → Attendance Correction): waiving a day pays it and
  // removes its late/early mark, so it is an explicit grant made by a
  // super-admin, never implied by admin status. Super-admins themselves may
  // always waive (lib/auth/attendance-waivers.ts). HR module access is needed too.
  {
    key: "attendance.waivers.manage",
    label: "Attendance waivers — Waive and reverse",
    hint: "Waive an employee's attendance for a date (counted as a paid day with no late/early mark) and reverse a waiver, with a reason, in HR → Attendance Correction. Super-admins always have this.",
    defaultAllowed: false,
    group: "Attendance waivers",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  // ── Salary slip template (HR and Salary → Salary Slip Template; moved from Employees → Salary Slip): how every employee's slip looks, in View slip
  // and the PDF, so it is an explicit grant made by a super-admin, never implied by admin or super-admin status.
  {
    key: "salary.slip.template",
    label: "Salary slip template — Edit and save",
    hint: "Change how salary slips look in View slip and the PDF (HR and Salary → Salary Slip Template): company header, logo, which details and salary lines show and in what order, spacing. Each save is a new version; no salary figure is ever changed.",
    defaultAllowed: false,
    group: "Salary slip template",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  // ── HR and Salary → Salary (the admin Salary section, moved from Employees): who may open it. An administrator grants
  // or denies it per person or department here. Admins keep the access they always had (the admin bypass) unless denied
  // by name or department; super-admins always have it. The person needs the HR and Salary module as well — neither
  // grant implies the other, so HR access alone never shows Salary and a Salary grant opens no other HR section.
  // Guard: lib/auth/salary-access.ts. An employee's own My Salary, Salary Slip and payslips never need it.
  {
    key: "hr.salary.access",
    label: "HR and Salary — Salary section access",
    hint: "Open HR and Salary → Salary: monthly salary runs, Generate / Recalculate Salary, marking runs disbursed, salary history, the employee salary report, Import Salary Log, the Excel export, and other employees' salary statements and payslips. The person also needs the HR and Salary module. Admins have it unless denied here; super-admins always have it.",
    defaultAllowed: false,
    group: "HR and Salary",
  },
  // ── HR and Salary → HR management pages (candidates, employee letters, HR records, assets, KPI, backups). HR module
  // access alone opens only the self-service pages; these hold other people's personal data. Guard: lib/hr/access.ts.
  {
    key: "hr.manage",
    label: "HR and Salary — HR management",
    hint: "Open and edit candidates and interviews, issue employee letters, HR records, exit paperwork, asset register, address book, KPI assignment and record downloads. The person also needs the HR and Salary module. Admins have it unless denied here; super-admins always have it.",
    defaultAllowed: false,
    group: "HR and Salary",
  },
  // ── Tally Data Import. Writes accounting history, so it is an explicit grant
  // made by a super-admin, never implied by admin status.
  {
    key: "tally.import",
    label: "Tally Data Import — Upload and import",
    hint: "Open Forms → Tally Data Import and Sales Orders → Import, and upload, validate and import Tally exports into the WMS; the person needs the Forms module too. Without it an admin can still view the import history, unless this is set to Deny for them.",
    defaultAllowed: false,
    group: "Tally Data Import",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  // ── Sales Order fields (Admin & Master Setup → Sales Order Fields): which fields every Sales Order must carry, on the
  // form and in every import, so it is an explicit grant made by a super-admin, never implied by admin status.
  // Super-admins themselves may always manage it (lib/auth/sales-order-fields.ts).
  {
    key: "sales-orders.fields.manage",
    label: "Sales Order fields — Configure",
    hint: "Change Sales Order fields' labels, sections, order, mandatory/optional/conditional rules, form/import/order-page availability and allowed values; add and retire custom fields (Admin & Master Setup → Sales Order Fields). Super-admins always have this.",
    defaultAllowed: false,
    group: "Sales Order fields",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  // ── Sales Order pre-closing (the matrix's "Update" fields): closing what's left of a delivery of an order changes
  // what the business still owes the customer, so it is an explicit grant made by a super-admin, never implied by
  // admin status. Super-admins themselves may always pre-close (lib/auth/sales-order-preclose.ts).
  {
    key: "sales-orders.preclose",
    label: "Sales Orders — Pre-close deliveries",
    hint: "Record a Pre-Close Quantity, Reason and Date against a delivery of a stored Sales Order (Forms → Sales Orders → the order). Every pre-closure is kept with who recorded it; none can be changed or removed.",
    defaultAllowed: false,
    group: "Sales Order fields",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  // ── Incentive Rules (Admin & Master Setup → Incentive Rules, migration 0131): the rules incentives are paid by, so
  // every right is an explicit grant made by a super-admin, never implied by admin status. Super-admins themselves
  // hold them (lib/auth/incentive-rules.ts) — but the database still refuses anyone approving a version they wrote
  // or submitted, super-admin or not.
  {
    key: "incentive.rules.view",
    label: "Incentive Rules — View",
    hint: "See incentive programmes, their configuration versions, previews and comparisons (Admin & Master Setup → Incentive Rules).",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.rules.edit",
    label: "Incentive Rules — Edit drafts",
    hint: "Create programmes and draft configurations, edit drafts, discard drafts and return a version to draft.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.rules.submit",
    label: "Incentive Rules — Submit for approval",
    hint: "Submit a complete draft for approval, and withdraw a submission.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.rules.approve",
    label: "Incentive Rules — Approve or reject",
    hint: "Approve or reject a submitted version. Never one you created, edited or submitted yourself.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.rules.publish",
    label: "Incentive Rules — Publish",
    hint: "Publish an approved version from a month onwards; the version in force before it ends the day before.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.rules.backdate",
    label: "Incentive Rules — Publish from an earlier month",
    hint: "Publish a version effective from a month before the current one (with Publish).",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.rules.history",
    label: "Incentive Rules — View history",
    hint: "See the complete change history of incentive programmes and versions, with every before and after value.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.rules.delete",
    label: "Incentive Rules — Delete a programme",
    hint: "Delete an unused programme: its draft and rejected versions are discarded and the programme is deactivated (its history is kept). Refused while it has a version in Rules Approval, approved or published, or any calculation, adjustment or payment.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  // Stage 4 — calculation. Separate from configuring, and from approving or paying a month (a later stage).
  {
    key: "incentive.calc.view",
    label: "Incentive Calculation — View",
    hint: "See Category A calculations: every salesperson's sales, incentive, each order's share and each receipt's delay (Admin & Master Setup → Incentive Rules → Calculation).",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.calc.run",
    label: "Incentive Calculation — Calculate",
    hint: "Calculate a month from Forms and the published configuration. Never changes a locked, approved or paid month.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.calc.lock",
    label: "Incentive Calculation — Lock or reopen a month",
    hint: "Lock a calculated month so it stops changing, or reopen a locked one. Never an approved or paid month.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.calc.inputs",
    label: "Incentive Calculation — Manage inputs",
    hint: "Record or retire order salespeople, customer representative periods and receipt events (refunds, bounced cheques, reversals, allocations, holds, sales returns).",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.calc.approvals",
    label: "Incentive Calculation — View approvals",
    hint: "See submissions, each approval step, rejections with their reasons, and who may approve next (Incentive Rules → Approvals). Submit and Approve include it.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.calc.payouts",
    label: "Incentive Calculation — View payout history",
    hint: "See release dates, payout references, amounts and each salesperson's payout line. Record payout includes it.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.calc.submit",
    label: "Incentive Calculation — Submit for approval",
    hint: "Submit a locked month's calculation for approval, and withdraw a submission.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.calc.approve",
    label: "Incentive Calculation — Approve or reject",
    hint: "Approve or reject a submitted month, one step at a time. Never a month you submitted, and never two steps of one submission.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.calc.pay",
    label: "Incentive Calculation — Record payout",
    hint: "Record that an approved month was paid, with its payout reference. Records only; the WMS moves no money.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.calc.qualify",
    label: "Incentive Calculation — Decide Category B qualification",
    hint: "Decide by hand, with a reason, that a Sales Order qualifies for Category B or doesn't (review cases: unmatched customers or products), and retire such a decision. Whoever decides an order never approves that month.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.calc.review",
    label: "Incentive Calculation — Decide Category C review cases",
    hint: "Link an unmatched Category C record (a Sales Order without a customer, an invoice without a Sales Order, a credit note without an invoice, a sales return not on a credit note) to what it belongs to, or exclude it — always with a reason — and retire such a decision. A decision never qualifies anything by itself; whoever decides a case of a month never approves that month.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.calc.void",
    label: "Incentive Calculation — Void an unpaid Category C month",
    hint: "Void an abandoned, unpaid Category C month (open or locked — never submitted, approved or paid), with a reason, so it no longer blocks later months. Its calculations are kept; its amounts and the adjustments carried into it are carried to the next open month, and the balances it counted stay carried forward. Never undone.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.f.verify",
    label: "Incentive Calculation — Verify Category F reviews and testimonials (F.1–F.4)",
    hint: "Check a submitted Google review (F.1), email testimonial (F.2) or customer letterhead testimonial (F.3) against its original and record what it actually is and says — its type, original date, a Google review's rating, the customer and the email's or letter's identity, who it names, and who it appreciates by name (F.4: the reward doubled) — or reject it, hold it for review, resolve a duplicate, link a short link to its review — and attribute it, always with a reason. Nobody verifies a testimonial they submitted, and whoever decides one of a month never approves that month.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.f.invalidate",
    label: "Incentive Calculation — Invalidate a Category F review or testimonial",
    hint: "Request that a verified Google review (F.1), email testimonial (F.2) or customer letterhead testimonial (F.3) found deleted, withdrawn or invalid is invalidated (with a reason and evidence), or approve / refuse someone else's request. A paid month never changes: the amount it earned, F.4 doubling included, is recovered from later months. Nobody approves their own request.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.f.writeOff",
    label: "Incentive Calculation — Write off a Category F recovery",
    hint: "Request the write-off of a Category F recovery — the amount owed back after a Google review, email or letterhead testimonial (F.1–F.4) was invalidated — that can't be recovered (with a reason), or approve / refuse someone else's request. Only the approved amount is settled, once; nobody approves their own request; every request and decision is kept in the input history.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: false,
  },
  {
    key: "incentive.activity.anyMonth",
    label: "Incentive Tracker — Log activity for an earlier month",
    hint: "Log your own leads, enquiries, meetings and reviews (Categories D, E and F) for an earlier month, never a future one. Refused while that month is locked or paid, or its category's calculation is locked, submitted, approved or paid.",
    defaultAllowed: false,
    group: "Incentive Rules",
    sensitive: true,
    adminBypass: false,
    superAdminBypass: true,
  },
  // ── Employees → the person's own pay screens. Allowed for everyone unless denied, so they stay as they were until
  // an administrator says otherwise. No super-admin bypass: a Deny set here holds for anyone. Neither opens another
  // person's salary. Guard: lib/auth/salary-access.ts.
  {
    key: "employee.my_salary.view",
    label: "My Salary Access",
    hint: "Show Employees → My Salary and open the person's own monthly pay, deductions and attendance.",
    defaultAllowed: true,
    group: "Employees",
    superAdminBypass: false,
  },
  {
    key: "employee.salary_slip.view",
    label: "Salary Slip Access",
    hint: "Show Employees → Salary Slip and open, view and download the person's own salary slips.",
    defaultAllowed: true,
    group: "Employees",
    superAdminBypass: false,
  },
] as const satisfies readonly PermissionFieldDef[];
export type PermissionFieldKey = (typeof PERMISSION_FIELDS)[number]["key"];

/** The registry widened to its declared shape, for reading optional metadata. */
export const PERMISSION_FIELD_DEFS: readonly PermissionFieldDef[] = PERMISSION_FIELDS;

/** Every registered key — anything else is rejected by the grant actions. */
export const PERMISSION_FIELD_KEYS: ReadonlySet<string> = new Set(PERMISSION_FIELDS.map((f) => f.key));

/** Look up one registered entry (undefined for an unknown key). */
export const permissionFieldDef = (key: string): PermissionFieldDef | undefined =>
  PERMISSION_FIELD_DEFS.find((f) => f.key === key);

/** Sensitive keys: explicit grants only, granted and revoked only by super-admins. */
export const isSensitivePermission = (key: string): boolean => permissionFieldDef(key)?.sensitive === true;

export const SEED_PAYMENT_MODES = [
  "Kotak - Altus",
  "Pay U",
  "Jodo",
  "Cash",
  "Kotak - Unleashed",
  "Kotak - Khushboo",
  "Kotak - MJV HUF",
  "Kotak - JSV HUF",
  "Gpay - JSV HUF",
  "Gpay - MJV",
  "Gpay - CMV",
  "PDC",
  "Barter",
] as const;

/**
 * 0093 — the three kinds of Contact Person a Client KYC record can hold.
 * Each is its own "add more" group on the form; a client may have any
 * number of each, and the first Purchase contact is the primary.
 *
 * `other` is also what pre-0093 contacts were backfilled to, since those
 * rows predate the distinction and nothing recorded which kind they were.
 */
export const CLIENT_CONTACT_TYPES = ["purchase", "accounts", "other"] as const;
export type ClientContactType = (typeof CLIENT_CONTACT_TYPES)[number];
export const CLIENT_CONTACT_TYPE_LABELS: Record<ClientContactType, string> = {
  purchase: "Purchase Contact",
  accounts: "Accounts Contact",
  other: "Other Contact",
};

/**
 * 0094 — the three kinds of Address a Client KYC record can hold. Each is its
 * own "add more" group on the form.
 *
 * `delivery` is what 0088 called `shipping`; 0094 renamed the stored value so
 * the two names can't both exist and mean the same place. `invoice_mailing`
 * is the address an invoice is posted or emailed to, which is often a head
 * office that never receives goods — the distinction the old two-way split
 * could not express.
 */
export const CLIENT_ADDRESS_TYPES = ["billing", "delivery", "invoice_mailing"] as const;
export type ClientAddressType = (typeof CLIENT_ADDRESS_TYPES)[number];
export const CLIENT_ADDRESS_TYPE_LABELS: Record<ClientAddressType, string> = {
  billing: "Billing Address",
  delivery: "Delivery Address",
  invoice_mailing: "Invoice Mailing Address",
};

/**
 * 0096 — where a Client KYC record sits in its lifecycle.
 *
 * `draft` is anything still missing a requirement from
 * lib/masters/kyc-completeness.ts; `complete` is a real client and the only
 * stage the Client Master lists; `recycled` is a draft nobody finished
 * within DRAFT_EXPIRY_DAYS. Mutually exclusive by design — see the migration
 * comment for why this is one column and not two booleans.
 */
export const KYC_STAGES = ["draft", "complete", "recycled"] as const;
export type KycStage = (typeof KYC_STAGES)[number];
export const KYC_STAGE_LABELS: Record<KycStage, string> = {
  draft: "Draft",
  complete: "Complete",
  recycled: "Recycle Bin",
};
