import {
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  index,
  boolean,
  jsonb,
  integer,
  numeric,
  primaryKey,
  time,
  date,
  uniqueIndex,
  check,
  doublePrecision,
  real,
  bigint,
  smallint,
  type AnyPgColumn,
  serial,
} from "drizzle-orm/pg-core";
import type { SalesOrderDetails, SoAllocation, SoGst, SoHsn } from "@/lib/tally/sales-order-catalogue";
import { sql } from "drizzle-orm";
import {
  TASK_STATUSES,
  EMPLOYEE_ROLES,
  TASK_PRIORITIES,
  APPROVAL_STATUSES,
  APPROVAL_LEVELS,
} from "./enums";
import type {
  AudienceKind,
  ClientAddressType,
  CustomerSensitivity,
  KycStage,
  FlangeType,
  ForecastPeriodKind,
  ImportSource,
  ImportTarget,
  PlanRestrictedStatus,
  PlanWorkingStatus,
  PurchasePattern,
  SelfLearningKind,
  TallyMapsTo,
  TimeEventKind,
  TrainingMaterialKind,
  Visibility,
  VolumeClass,
} from "./enums";
import type { FormFieldDef } from "@/lib/forms/field-types";

export const taskStatusEnum = pgEnum("task_status", TASK_STATUSES);
export const employeeRoleEnum = pgEnum("employee_role", EMPLOYEE_ROLES);
export const taskPriorityEnum = pgEnum("task_priority", TASK_PRIORITIES);
export const approvalStatusEnum = pgEnum("approval_status", APPROVAL_STATUSES);
// 0102 — how far a verdict has travelled through two-stage sign-off. A third
// axis, independent of both `status` and `approval_status`. See db/enums.ts.
export const approvalLevelEnum = pgEnum("approval_level", APPROVAL_LEVELS);

// Salary module (migration 0062) — admin-managed rosters referenced by the
// employees FKs below. Declared first so the FK callbacks resolve cleanly.
export const designations = pgTable(
  "designations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().unique(),
    isActive: boolean("is_active").notNull().default(true),
    /**
     * 0077 — marks this designation as management for the "visible to managers"
     * audience. An explicit flag, NOT a name match: names are free text an
     * admin can rename from /admin/designations, and keying visibility off the
     * string would silently change who can see things on a rename.
     */
    isManagement: boolean("is_management").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(100),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("designations_active_name_idx").on(t.isActive, t.name)],
);

export const payingEntities = pgTable(
  "paying_entities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().unique(),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(100),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("paying_entities_active_name_idx").on(t.isActive, t.name)],
);

export const employees = pgTable("employees", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  role: employeeRoleEnum("role").notNull(),
  avatarUrl: text("avatar_url"),
  // Legacy free-text department.  Kept during the M3 soft migration:
  // every server action that sets department writes BOTH this column
  // and `department_id` so existing readers (status table, CSV, etc.)
  // keep working.  Will be dropped in a future migration once the FK
  // is verified-authoritative.
  department: text("department"),
  // M3: canonical FK into `departments`.  Source of truth for the
  // admin-managed list; nullable until an admin picks one.
  departmentId: uuid("department_id").references(() => departments.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  // M2.0 additions:
  firebaseUid: text("firebase_uid").unique(),
  isAdmin: boolean("is_admin").notNull().default(false),
  isActive: boolean("is_active").notNull().default(true),
  invitedAt: timestamp("invited_at", { withTimezone: true }),
  joinedAt: timestamp("joined_at", { withTimezone: true }),
  // Admin password-reset lockout marker (migration 0043). Set when an admin
  // resets the password (sessions revoked); cleared on next successful login.
  // Non-null => show the "changed by admin" message on a failed sign-in.
  passwordResetByAdminAt: timestamp("password_reset_by_admin_at", {
    withTimezone: true,
  }),
  // Anti-proxy attendance (migration 0056): biometric punch is mandatory,
  // enforced in app code. Admins can exempt employees whose device has no
  // fingerprint/Face-ID sensor — exempt employees fall back to GPS-only.
  attendanceBiometricExempt: boolean("attendance_biometric_exempt")
    .notNull()
    .default(false),
  // M2.3-lite: inbox last-visit marker — drives unread-badge math.
  lastInboxVisitAt: timestamp("last_inbox_visit_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  // M4 — multi-channel dispatch: per-channel opt-in flags + auxiliary
  // contact info (Slack uid cached after first email lookup, WhatsApp
  // phone in E.164 format, locale for template rendering).
  slackUserId: text("slack_user_id"),
  emailOptIn: boolean("email_opt_in").notNull().default(true),
  slackOptIn: boolean("slack_opt_in").notNull().default(true),
  whatsappPhone: text("whatsapp_phone"),
  whatsappOptedIn: boolean("whatsapp_opted_in").notNull().default(false),
  whatsappTemplateLocale: text("whatsapp_template_locale").notNull().default("en"),
  // Profile v2 (migration 0035) — identity, workflow, appearance preferences.
  // All columns NOT NULL with defaults so existing rows behave identically.
  bio: text("bio"),
  tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
  availability: text("availability")
    .notNull()
    .default("available")
    .$type<"available" | "focused" | "heads_down" | "away">(),
  availabilityAutoRevertAt: timestamp("availability_auto_revert_at", { withTimezone: true }),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  workingHoursStart: time("working_hours_start").notNull().default("10:00"),
  workingHoursEnd: time("working_hours_end").notNull().default("19:00"),
  workingDays: integer("working_days").array().notNull().default(sql`'{1,2,3,4,5,6}'::int[]`),
  quietHoursStart: time("quiet_hours_start"),
  quietHoursEnd: time("quiet_hours_end"),
  digestTime: time("digest_time").notNull().default("08:00"),
  digestFrequency: text("digest_frequency")
    .notNull()
    .default("daily")
    .$type<"off" | "daily" | "weekly">(),
  theme: text("theme")
    .notNull()
    .default("system")
    .$type<"light" | "dark" | "system">(),
  density: text("density").notNull().default("cozy").$type<"cozy" | "compact">(),
  accent: text("accent").notNull().default("#0A6CFF"),
  oooStart: date("ooo_start"),
  oooEnd: date("ooo_end"),
  oooDelegateId: uuid("ooo_delegate_id").references((): AnyPgColumn => employees.id, {
    onDelete: "set null",
  }),
  managerId: uuid("manager_id").references((): AnyPgColumn => employees.id, {
    onDelete: "set null",
  }),
  // Salary module (migration 0062) — admin-managed roster FKs.
  designationId: uuid("designation_id").references(() => designations.id, {
    onDelete: "set null",
  }),
  payingEntityId: uuid("paying_entity_id").references(() => payingEntities.id, {
    onDelete: "set null",
  }),
  // Profile v2 (migration 0038) — mention escalation override scalar.
  mentionEscalation: boolean("mention_escalation").notNull().default(true),
  // Google Calendar sync (migration 0043) — per-user OAuth. The refresh token
  // is long-lived; we exchange it for short-lived access tokens on demand.
  // Server-only: never selected into client-bound queries.
  googleRefreshToken: text("google_refresh_token"),
  googleEmail: text("google_email"),
  googleConnectedAt: timestamp("google_connected_at", { withTimezone: true }),
  // Performance criteria (Manan 2026-06) — admin-editable; shown in Profile >
  // Performance and Weekly Goals. Free text (comma-separated points).
  performanceCriteria: text("performance_criteria"),
  // Key Result Areas (Manan 2026-06) — admin-editable companion to criteria.
  kra: text("kra"),
  // Attendance Phase A (0058) — weekly off day (0=Sun..6=Sat; default Sunday)
  // and per-employee schedule overrides. Null override => use org defaults.
  weeklyOff: integer("weekly_off").notNull().default(0),
  attOfficialStart: time("att_official_start"),
  attLateAfter: time("att_late_after"),
  attOfficialEnd: time("att_official_end"),
  attEarlyBefore: time("att_early_before"),
  // Attendance Phase B (0060) — probation-end anchor for the paid-leave cycle.
  // Pulled forward from Phase C (salary): the leave allowance accrues from this
  // date and nothing accrues before it. Null => no anchor yet (0 paid leaves).
  probationEnd: date("probation_end"),
});

/**
 * Profile v2 — achievements_earned (migration 0040).
 * Per-user badge unlocks. Definitions live in `lib/achievements/definitions.ts`
 * keyed by string; no separate `achievements` table to seed.
 */
export const achievementsEarned = pgTable(
  "achievements_earned",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    achievementKey: text("achievement_key").notNull(),
    earnedAt: timestamp("earned_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    progress: jsonb("progress"),
  },
  (t) => [index("achievements_earned_employee_idx").on(t.employeeId)],
);

/**
 * Profile v2 — pinned_items (migration 0039).
 * Per-user shelf of pinned tasks/projects/documents on /profile.
 * Order via `sort_order`; uniqueness on (employee, kind, item).
 */
export const pinnedItems = pgTable(
  "pinned_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    kind: text("kind").notNull().$type<"task" | "project" | "document">(),
    itemId: uuid("item_id").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    pinnedAt: timestamp("pinned_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("pinned_items_employee_idx").on(t.employeeId, t.sortOrder)],
);

/**
 * Profile v2 — notification_preferences (migration 0038).
 * Per-recipient × per-kind × per-channel override matrix. Absence of a
 * row means "fall back to the legacy email_opt_in / slack_opt_in /
 * whatsapp_opted_in scalars on employees".
 */
export const notificationPreferences = pgTable(
  "notification_preferences",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    channel: text("channel").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("notification_preferences_employee_idx").on(t.employeeId),
  ],
);

/**
 * Profile v2 — auth_sessions (migration 0036).
 * Written by /api/auth/session on cookie mint; updated by a middleware
 * helper on each request (debounced). Powers the Identity tab's
 * "Active sessions" list + "Sign out everywhere" button.
 */
export const authSessions = pgTable(
  "auth_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    firebaseUid: text("firebase_uid").notNull(),
    sessionHash: text("session_hash").notNull().unique(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    userAgent: text("user_agent"),
    ipHash: text("ip_hash"),
    country: text("country"),
    city: text("city"),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [
    index("auth_sessions_employee_idx").on(
      t.employeeId,
      t.revokedAt,
      t.lastSeenAt,
    ),
    index("auth_sessions_firebase_uid_idx").on(t.firebaseUid),
  ],
);

/**
 * Profile v2 — audit_data_exports (migration 0037).
 * "Download my data" request log. Cron picks pending rows, writes a ZIP
 * to documents bucket, emails the user.
 */
export const auditDataExports = pgTable(
  "audit_data_exports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    requestedAt: timestamp("requested_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    filePath: text("file_path"),
    status: text("status")
      .notNull()
      .default("pending")
      .$type<"pending" | "processing" | "done" | "failed">(),
    error: text("error"),
  },
  (t) => [
    index("audit_data_exports_employee_idx").on(
      t.employeeId,
      t.requestedAt,
    ),
  ],
);

/**
 * M3 — admin-managed list of departments.  The seed migration backfills
 * one row per distinct existing `employees.department` value; from then
 * on admins maintain the list via /admin/departments.  `is_active`
 * controls whether the dept shows up in pickers; we never hard-delete
 * (employees keep their FK reference).
 */
export const departments = pgTable(
  "departments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().unique(),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(100),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("departments_active_sort_idx").on(t.isActive, t.sortOrder, t.name)],
);

/**
 * Many-to-many membership: one person can belong to several departments.
 * Source of truth for department membership.  The `is_primary` row mirrors
 * the legacy single-department columns on `employees` (department / department_id)
 * — exactly one membership per employee should carry is_primary = true, and
 * that one feeds every single-label reader (task rows, CSV, status table).
 */
export const employeeDepartments = pgTable(
  "employee_departments",
  {
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    departmentId: uuid("department_id")
      .notNull()
      .references(() => departments.id, { onDelete: "cascade" }),
    isPrimary: boolean("is_primary").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.employeeId, t.departmentId] }),
    index("employee_departments_department_idx").on(t.departmentId),
    index("employee_departments_employee_idx").on(t.employeeId),
  ],
);

/**
 * Client list — backs the "Client Name" picker on the task forms.  Mirrors
 * the `departments` pattern: an admin/seed-managed canonical list that the
 * New Task / Edit Task dropdowns read from.  Unlike departments, ANY
 * authenticated user can append a new client inline ("+ Add new client…")
 * while creating a task, so the insert RLS policy is open to all
 * authenticated users (see migration 0022).  We never hard-delete; flip
 * `is_active` to hide a client from the picker.
 */
export const clients = pgTable(
  "clients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().unique(),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(100),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("clients_active_name_idx").on(t.isActive, t.name)],
);

/**
 * Subjects — canonical list backing the "Subject" picker on the task forms.
 * Mirrors the `clients` pattern exactly: an admin/seed-managed list that the
 * New Task / Edit Task dropdowns read from, with an inline "+ Add new
 * subject…" affordance open to any authenticated user. Stored on the
 * free-text `tasks.subject` column; renames propagate to matching tasks.
 */
export const subjects = pgTable(
  "subjects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().unique(),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(100),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("subjects_active_name_idx").on(t.isActive, t.name)],
);

/**
 * Project Management (Manan #23/#24). A self-referential tree:
 * Project → Milestone → Result. Tasks link to any node via
 * `tasks.project_node_id` (the "action" connected to a project/milestone/
 * result). We never hard-delete — archive instead.
 */
export const projectNodes = pgTable(
  "project_nodes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    /**
     * 0103 — widened from five levels to six. Plain text with no check
     * constraint, deliberately: an enum needs a lock plus a follow-up
     * migration every time a level is added, and this is the second level
     * added to the table already. `lib/plan/levels.ts` (PLAN_KINDS) is the
     * zod enum every write validates against.
     */
    kind: text("kind")
      .$type<
        | "project"
        | "milestone"
        | "result"
        | "action"
        | "sub_action"
        | "sub_sub_action"
      >()
      .notNull(),
    parentId: uuid("parent_id"),
    sortOrder: integer("sort_order").notNull().default(100),
    isArchived: boolean("is_archived").notNull().default(false),
    // #13 — overhaul fields.
    description: text("description"),
    notes: text("notes"),
    targetDate: timestamp("target_date", { withTimezone: true }),
    /**
     * Who will DO this node's work — the task's Doer.
     *
     * Named "owner" from before the plan seeded tasks; `seedTask` sets the
     * task's `doerId` from it, which is what the column has always meant in
     * practice. The screens say "Doer" for that reason. The person who RAISED
     * the work is `initiatorId` below, the same split tasks use.
     */
    ownerId: uuid("owner_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdById: uuid("created_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    /**
     * 0077 — set on the ROOT project and inherited by every descendant.
     * Per-node visibility would allow a public milestone under a private
     * project and force every read to walk ancestors; reads resolve a node's
     * effective visibility from its root instead.
     */
    visibility: text("visibility")
      .$type<Visibility>()
      .notNull()
      .default("internal"),
    // ── 0103, Project Plan: plan / schedule ──────────────────────────────
    // On a row with a linked task these are mirrored ONTO that task on every
    // write (syncNodeTask), so the task stays the single execution record.
    // Project and Milestone never carry them — those two are dated by the
    // work underneath them, and a stored pair here would disagree with that
    // the moment anything below moves.
    category: text("category"),
    purpose: text("purpose"),
    /** WHOLE MINUTES ("2h 30m" → 150) — same unit as tasks.estimatedMinutes. */
    durationMinutes: integer("duration_minutes"),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    // ── 0103: status, two flows never collapsed ──────────────────────────
    /**
     * The WORKING status, and it describes CONTAINER rows only. An executable
     * row's status of record stays on its linked task; a second column here
     * would be a copy free to disagree with it.
     */
    status: text("status").$type<PlanWorkingStatus>(),
    /**
     * The RESTRICTED verdict, on either kind of row. Layered on top of the
     * working status, never overwriting it — "approved" must not erase the
     * fact that the work was at Follow Up when the verdict landed.
     */
    approvalStatus: text("approval_status").$type<PlanRestrictedStatus>(),
    /** 0-100 override. NULL means "derive it from the work underneath". */
    progressPercent: integer("progress_percent"),
    // ── 0103: intake fields ──────────────────────────────────────────────
    // A CONTAINER row has no task to carry these and the create dialog
    // collects them at every level. On an executable row the equivalents live
    // on the task and these stay null.
    clientName: text("client_name"),
    subject: text("subject"),
    priority: text("priority"),
    initiatorId: uuid("initiator_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    tags: text("tags").array(),
    /** Reference links. A column, not a marker in the notes prose — every
     *  entry is validated `^https?://` server-side before it is stored. */
    links: text("links").array(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("project_nodes_parent_idx").on(t.parentId),
    index("project_nodes_kind_idx").on(t.kind, t.isArchived),
    // 0103 — the tree always loads a whole plan and orders siblings by
    // (parent, sort_order); the Projects register filters kind + orders.
    index("project_nodes_parent_sort_idx").on(t.parentId, t.sortOrder),
    index("project_nodes_kind_sort_idx").on(t.kind, t.isArchived, t.sortOrder),
  ],
);

/**
 * 0103 — files attached to a CONTAINER plan row (project / milestone /
 * result).
 *
 * A separate table from the `documents` rows that back task attachments, on
 * purpose: those hang off `tasks.id`, and a Milestone HAS NO TASK. Pointing
 * container files at the task table would mean inventing a placeholder task
 * per milestone, which then leaks into the task list and onto people's
 * calendars as work nobody is meant to do. Same shape, same private bucket,
 * same signed-URL path — a new table, not a new storage system. Executable
 * rows keep using task attachments in the detail drawer; the two never
 * describe the same file.
 */
export const projectNodeAttachments = pgTable(
  "project_node_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    nodeId: uuid("node_id")
      .notNull()
      .references(() => projectNodes.id, { onDelete: "cascade" }),
    storagePath: text("storage_path").notNull(),
    fileName: text("file_name").notNull(),
    mime: text("mime"),
    sizeBytes: integer("size_bytes"),
    // SET NULL, not CASCADE: an employee leaving must not delete the evidence
    // they attached to a live milestone.
    uploadedById: uuid("uploaded_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("project_node_attachments_node_idx").on(t.nodeId, t.createdAt)],
);

/**
 * 0077 — who a `restricted` task is opened up to, beyond the people on it.
 * `refId` is a department id or an employee id depending on `kind`, and NULL
 * for `management` (which means "anyone holding a designation flagged
 * is_management"). No FK, since the target table varies by kind.
 */
export const taskAudience = pgTable(
  "task_audience",
  {
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    kind: text("kind").$type<AudienceKind>().notNull(),
    refId: uuid("ref_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("task_audience_lookup_idx").on(t.kind, t.refId)],
);

/** Same, for project roots. */
export const projectAudience = pgTable(
  "project_audience",
  {
    projectNodeId: uuid("project_node_id")
      .notNull()
      .references(() => projectNodes.id, { onDelete: "cascade" }),
    kind: text("kind").$type<AudienceKind>().notNull(),
    refId: uuid("ref_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("project_audience_lookup_idx").on(t.kind, t.refId)],
);

/**
 * #13 — team members involved in a project node (alongside owner_id).
 * Composite PK so a person can't be added twice to the same node.
 */
export const projectMembers = pgTable(
  "project_members",
  {
    projectNodeId: uuid("project_node_id")
      .notNull()
      .references(() => projectNodes.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.projectNodeId, t.employeeId] })],
);

/**
 * Document library (Manan #27/#28). The catalogue for files stored in the
 * private "documents" Storage bucket — title required, description optional,
 * with provenance and an optional link to a task.
 */
export const documents = pgTable(
  "documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    description: text("description"),
    /**
     * 0085 — null for a LINK row. A document is a stored file or an external
     * link, never both; the DB enforces the XOR.
     */
    storagePath: text("storage_path"),
    /** 0085 — an external URL (Drive, SharePoint, anything) instead of a file. */
    linkUrl: text("link_url"),
    mimeType: text("mime_type"),
    sizeBytes: integer("size_bytes"),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "set null" }),
    /** 0088 — a document attached to a Client KYC record instead of a task. */
    customerMasterId: uuid("customer_master_id").references(() => customerMasters.id, {
      onDelete: "cascade",
    }),
    uploadedById: uuid("uploaded_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("documents_created_idx").on(t.createdAt),
    index("documents_task_idx").on(t.taskId),
    index("documents_customer_master_idx").on(t.customerMasterId),
  ],
);

// M5.1 — admin-managed display overrides for the 9 task statuses. PK is the
// task_status enum value; updates only (RLS: insert/delete revoked at the
// table level + only `update` policy). Seeded by migration 0016 so the
// default render is identical to today's hard-coded labels/tones.
export const statusSettings = pgTable("status_settings", {
  status: taskStatusEnum("status").primaryKey(),
  label: text("label").notNull(),
  colorToken: text("color_token").notNull(),
  displayOrder: integer("display_order").notNull(),
  active: boolean("active").notNull().default(true),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedById: uuid("updated_by_id").references(() => employees.id, {
    onDelete: "set null",
  }),
});

export const tasks = pgTable(
  "tasks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    description: text("description"),
    // Nullable since migration 0075 — NULL = an unassigned task in the pool
    // (quick-dumped by Mihir Veera / Altus Corp, assigned to a doer later).
    doerId: uuid("doer_id").references(() => employees.id, { onDelete: "restrict" }),
    initiatorId: uuid("initiator_id")
      .notNull()
      .references(() => employees.id, { onDelete: "restrict" }),
    priority: taskPriorityEnum("priority").notNull().default("not_imp_not_urgent"),
    status: taskStatusEnum("status").notNull().default("not_started"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    transferredFromId: uuid("transferred_from_id").references(
      () => employees.id,
      { onDelete: "set null" },
    ),
    notes: text("notes"),
    subject: text("subject"),
    // Client this task belongs to. Free-text mirroring `subject` (the
    // `clients` table is just the picker roster). Added in migration 0042 and
    // backfilled from the old "Client/Participant:" notes / form title.
    client: text("client"),
    // Google Calendar sync (migration 0043): the event id created on the
    // synced doer's calendar, and which doer's calendar holds it (so a
    // reassign can move the event). Null when not synced.
    googleEventId: text("google_event_id"),
    googleSyncedDoerId: uuid("google_synced_doer_id"),
    archived: boolean("archived").notNull().default(false),
    /**
     * 0077 — row-level visibility. 0078 flipped the default to 'private' and
     * backfilled every existing 'internal' row: everyone except the MD and
     * admins now sees only their own work, so team-wide has to be chosen, not
     * inherited. See lib/access/visibility.ts for the rules and
     * lib/auth/task-visibility.ts for the SQL predicate every read applies.
     */
    visibility: text("visibility")
      .$type<Visibility>()
      .notNull()
      .default("private"),
    // M2.1 additions — provenance + approval (approved_* used in M2.2) + optimistic lock
    createdById: uuid("created_by_id").references(() => employees.id, {
      onDelete: "restrict",
    }),
    approvedById: uuid("approved_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvalNote: text("approval_note"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    legacyImportKey: text("legacy_import_key"),
    shortId: text("short_id"),
    // Friendly sequential task number (#1042). DB-assigned via a sequence
    // default + NOT NULL (see migration 0046); kept nullable here so inserts
    // don't have to supply it and the DB fills it in.
    taskNo: integer("task_no"),
    // Tier-3 (2026-05-20) additions:
    //   tags          — comma-of-chips, free-form (no enum). NULL = no tags.
    //   approvalStatus — admin-only verdict layered on top of `status`. NULL
    //                    = no verdict yet; when set, surfaces on the row +
    //                    the dashboard's "Task Approval Status" axis.
    //   revisedTargetDate — admin-only revised due date. Coexists with
    //                       `due_at` so the original commitment isn't lost.
    tags: text("tags").array(),
    approvalStatus: approvalStatusEnum("approval_status"),
    revisedTargetDate: timestamp("revised_target_date", { withTimezone: true }),
    // Read-receipt (migration 0045): set when any user first opens the task
    // detail. NULL = never opened. Powers the "Not Read" stat card.
    firstReadAt: timestamp("first_read_at", { withTimezone: true }),
    // Tier-4 (2026-05-20) — Google-Calendar-style internal scheduling.
    // NOT synced to any actual calendar API; these are just metadata
    // fields the team uses to plan when work happens.
    //   startsAt / endsAt — explicit time block when the task is on the
    //     calendar. Independent of due_at (which is the deadline).
    //   allDay — when true, the time portion of starts_at / ends_at is
    //     decorative; UI shows "All day" instead of clock times.
    //   recurrence — repeat pattern token ("none" | "daily" | "weekly" |
    //     "monthly" | "yearly"). Null treated as "none".
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    allDay: boolean("all_day").notNull().default(false),
    recurrence: text("recurrence"),
    // Manan #20 — RRULE-lite structured recurrence (weekdays / monthly mode /
    // end). Coexists with `recurrence` (coarse frequency). Originals carry
    // the rule; materialized child instances do not (parent_id points back).
    recurrenceRule: text("recurrence_rule"),
    // Phase 5.2 — recurrence materialization markers. NULL on originals
    // (rule-holders); set on every dated instance the cron creates.
    recurrenceParentId: uuid("recurrence_parent_id"),
    recurrenceOccurrenceDate: text("recurrence_occurrence_date"),
    // Manan #24 — optional link to a Project Management node (the "action"
    // connected to a project / milestone / result). The FK + onDelete SET
    // NULL + matching index were created by migration 0027; the
    // `.references()` declaration is mirrored here so drizzle-kit
    // generate stays consistent with the DB.
    projectNodeId: uuid("project_node_id").references(() => projectNodes.id, {
      onDelete: "set null",
    }),
    // ── 0102 — two-stage sign-off ────────────────────────────────────────
    // `approvalStatus` above is the VERDICT; this is how far that verdict has
    // travelled. The legacy approvedBy/At/Note trio is untouched and still
    // written on every decision — it records who pressed the button
    // regardless of stage. Only a founder (isSuperAdmin) can reach 'admin'.
    approvalLevel: approvalLevelEnum("approval_level").notNull().default("none"),
    managerApprovedById: uuid("manager_approved_by_id").references(
      () => employees.id,
      { onDelete: "set null" },
    ),
    managerApprovedAt: timestamp("manager_approved_at", { withTimezone: true }),
    managerApprovalNote: text("manager_approval_note"),
    adminApprovedById: uuid("admin_approved_by_id").references(
      () => employees.id,
      { onDelete: "set null" },
    ),
    adminApprovedAt: timestamp("admin_approved_at", { withTimezone: true }),
    adminApprovalNote: text("admin_approval_note"),
    // 0102 — the planned half of the Estimated-vs-Actual panel. Actual is
    // summed from taskWorkSessions via taskTimeRollup.
    estimatedMinutes: integer("estimated_minutes"),
    // 0102 — Recycle Bin. Archive stays the normal end of life; abandoning is
    // the soft alternative to DELETE, so history survives a mistake.
    abandonedAt: timestamp("abandoned_at", { withTimezone: true }),
    abandonedById: uuid("abandoned_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    // 0102 — set when a task was spawned out of a weekly goal. Deliberately
    // NOT a FK: goals get hard-deleted on re-planning and taking the task with
    // them would be wrong. A soft pointer the reader resolves, or doesn't.
    originGoalId: uuid("origin_goal_id"),
    // Search infra (migration 0061). DB-generated STORED columns — never
    // written by app code. `searchText` backs the trigram GIN (indexed ILIKE +
    // fuzzy). Declared here only so drizzle-kit generate stays consistent with
    // the live DB. The `search_tsv` tsvector column is intentionally NOT
    // declared as a Drizzle column (no first-class tsvector type); its index
    // is created by the migration directly.
    searchText: text("search_text").generatedAlwaysAs(
      sql`coalesce(title,'') || ' ' || coalesce(description,'') || ' ' || coalesce(client,'') || ' ' || coalesce(subject,'') || ' ' || coalesce(notes,'')`,
    ),
  },
  (t) => [
    index("tasks_doer_created_idx").on(t.doerId, t.createdAt),
    index("tasks_initiator_created_idx").on(t.initiatorId, t.createdAt),
    index("tasks_status_created_idx").on(t.status, t.createdAt),
    index("tasks_pending_created_idx")
      .on(t.createdAt)
      .where(
        sql`${t.status} IN ('not_started','initiated','follow_up','need_help','need_info','follow_up_1','follow_up_2','follow_up_3')`,
      ),
    index("tasks_archived_idx").on(t.archived, t.createdAt),
    index("tasks_created_by_idx").on(t.createdById),
    index("tasks_approval_status_idx").on(t.approvalStatus),
    // Added 2026-05-25 (migration 0029) to back the queries flagged by
    // the hardening audit — see the migration file for context.
    index("tasks_due_at_idx").on(t.dueAt),
    index("tasks_approved_by_idx").on(t.approvedById),
    index("tasks_transferred_from_idx").on(t.transferredFromId),
    index("tasks_project_node_idx").on(t.projectNodeId),
    // 0102 — "this person's open work": the single most-run query in the
    // module (My Day, every doer filter, every nav count).
    index("tasks_doer_status_idx").on(t.doerId, t.status),
    // 0102 — partial: "still open" is most of the table and never what a
    // completion query wants.
    index("tasks_completed_at_idx")
      .on(t.completedAt)
      .where(sql`${t.completedAt} IS NOT NULL`),
    index("tasks_approval_level_idx").on(t.approvalLevel),
    index("tasks_abandoned_at_idx")
      .on(t.abandonedAt)
      .where(sql`${t.abandonedAt} IS NOT NULL`),
    index("tasks_origin_goal_idx")
      .on(t.originGoalId)
      .where(sql`${t.originGoalId} IS NOT NULL`),
    // Search infra (migration 0061) — trigram GIN backing indexed ILIKE +
    // fuzzy over the generated `search_text` column.
    index("tasks_search_trgm_idx").using("gin", t.searchText.asc().op("gin_trgm_ops")),
  ],
);

export const taskEvents = pgTable(
  "task_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => employees.id, { onDelete: "restrict" }),
    eventType: text("event_type").notNull(),
    fromValue: jsonb("from_value"),
    toValue: jsonb("to_value"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("task_events_task_created_idx").on(t.taskId, t.createdAt),
    index("task_events_actor_created_idx").on(t.actorId, t.createdAt),
    index("task_events_created_idx").on(t.createdAt),
  ],
);

/**
 * One sub-step inside a task (migration 0102).
 *
 * Deliberately NOT a sub-task: no doer, no due date, no status lifecycle.
 * The moment a step needs its own owner it IS a task and belongs in `tasks` —
 * a checklist that grows those fields is just a second, worse task table.
 */
export const taskChecklistItems = pgTable(
  "task_checklist_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    done: boolean("done").notNull().default(false),
    // Both null while the item is open, and cleared again when it is
    // un-ticked, so the pair never describes a stale person.
    doneById: uuid("done_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    doneAt: timestamp("done_at", { withTimezone: true }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdById: uuid("created_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("task_checklist_task_order_idx").on(t.taskId, t.sortOrder)],
);

/**
 * The RAW append-only log of timer presses (migration 0102).
 *
 * Never updated, never deleted — this is the evidence. `taskWorkSessions`
 * below is the resolved view of the same facts; when the two disagree, this
 * table wins and the sessions get rebuilt from it.
 */
export const taskTimeEvents = pgTable(
  "task_time_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    /** "start" | "stop" — see TIME_EVENT_KINDS in db/enums.ts. */
    kind: text("kind").$type<TimeEventKind>().notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    /** "web" | "mobile" | "auto" — "auto" marks a reconciler-written stop. */
    source: text("source"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("task_time_events_task_emp_at_idx").on(t.taskId, t.employeeId, t.at.desc()),
    index("task_time_events_emp_at_idx").on(t.employeeId, t.at.desc()),
  ],
);

/**
 * A RESOLVED work span (migration 0102) — one start paired with its stop.
 *
 * Derived from `taskTimeEvents`, but stored, because re-pairing events into
 * spans on every read is both slow and ambiguous when a stop went missing.
 * `endedAt IS NULL` means the timer is still running; at most one such row can
 * exist per (task, employee), enforced by the partial unique index.
 */
export const taskWorkSessions = pgTable(
  "task_work_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    taskId: uuid("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    // Denormalised on close so the rollup is a plain SUM and reports never
    // re-derive a duration per row.
    durationSeconds: integer("duration_seconds"),
    // True when no stop was ever pressed and the reconciler closed it for us.
    // Surfaced in reports so an 11-hour span reads as a forgotten timer
    // rather than a heroic day.
    autoClosed: boolean("auto_closed").notNull().default(false),
    source: text("source"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("task_work_sessions_open_uq")
      .on(t.taskId, t.employeeId)
      .where(sql`${t.endedAt} IS NULL`),
    index("task_work_sessions_task_idx").on(t.taskId, t.startedAt.desc()),
    index("task_work_sessions_emp_started_idx").on(t.employeeId, t.startedAt.desc()),
    index("task_work_sessions_open_idx")
      .on(t.employeeId)
      .where(sql`${t.endedAt} IS NULL`),
  ],
);

/**
 * One cached time total PER TASK (migration 0102).
 *
 * Exists so a list of 500 rows does not aggregate raw events 500 times. It is
 * a CACHE, not a source of truth: always rebuildable from `taskWorkSessions`,
 * and lib/tasks/time.ts is the only writer.
 */
export const taskTimeRollup = pgTable("task_time_rollup", {
  taskId: uuid("task_id")
    .primaryKey()
    .references(() => tasks.id, { onDelete: "cascade" }),
  totalSeconds: integer("total_seconds").notNull().default(0),
  sessionCount: integer("session_count").notNull().default(0),
  firstStartedAt: timestamp("first_started_at", { withTimezone: true }),
  lastEndedAt: timestamp("last_ended_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});


/**
 * M2.3 — frozen contract for the `kind` column on notifications.
 *
 * Add a new kind here AND in lib/notifications/dispatch.ts.  The DB
 * column is `text` (not an enum) so the union is the canonical source
 * of truth — anything outside it is a TS error at the call site.
 */
export const NOTIFICATION_KINDS = [
  "task_assigned",
  "task_initiated",
  "status_changed",
  "approved",
  "declined",
  "reassigned",
  "transferred",
  "cancelled",
  "commented",
  "overdue_digest",
  // Attendance Phase A (0058) — text column, no DB change needed.
  "attendance_late",
  "attendance_late_waived",
  "attendance_half_day",
  "attendance_device",
  // Attendance Phase B (0059) — late-deduction alert. Inbox-only until B8 wires
  // its email template; routed to the inbox-only arm in lib/email/resend.ts.
  "attendance_late_deduction",
  // Weekly Goals (Manan 2026-06) — delivered by their own cron (email + in-app).
  "weekly_goals_assigned",
  "weekly_goals_fill_reminder",
  "weekly_goals_incomplete",
  // 0102 — a chaser sent by the initiator or an admin. The `kind` column is
  // `text`, so this needs no migration. It has no row in the per-user
  // notification matrix yet, which means it follows the same "no personal
  // override" path as overdue_digest and always reaches the inbox.
  "nudge",
] as const;

export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    taskId: uuid("task_id").references(() => tasks.id, { onDelete: "cascade" }),
    eventId: uuid("event_id").references(() => taskEvents.id, {
      onDelete: "set null",
    }),
    kind: text("kind").$type<NotificationKind>().notNull(),
    title: text("title").notNull(),
    body: text("body"),
    actorId: uuid("actor_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    readAt: timestamp("read_at", { withTimezone: true }),
    emailSentAt: timestamp("email_sent_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    // M4 — channel-by-channel audit trail of which arms actually
    // delivered for this notification.  Source-of-truth column going
    // forward; the legacy `email_sent_at` is also written in parallel
    // for M2.3-era readers but should NOT be the basis of new logic.
    deliveredChannels: text("delivered_channels")
      .array()
      .notNull()
      .default(sql`'{}'`),
  },
  (t) => [
    index("notifications_user_unread_created_idx").on(
      t.userId,
      t.readAt,
      t.createdAt,
    ),
    index("notifications_user_kind_created_idx").on(
      t.userId,
      t.kind,
      t.createdAt,
    ),
    index("notifications_created_idx").on(t.createdAt),
  ],
);

/**
 * Phase 3.5 — Document mutation audit log. Append-only rows recording every
 * document create / rename / description-change / file-replace / delete.
 * The `documentId` FK is nullable so a delete-event survives after the
 * referenced document row goes away; `documentTitle` is snapshotted at
 * write-time so the log row stays self-readable.
 */
export const documentEvents = pgTable(
  "document_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id").references(() => documents.id, {
      onDelete: "set null",
    }),
    documentTitle: text("document_title").notNull(),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => employees.id, { onDelete: "restrict" }),
    eventType: text("event_type")
      .$type<"created" | "renamed" | "description_changed" | "file_replaced" | "deleted">()
      .notNull(),
    fromValue: jsonb("from_value"),
    toValue: jsonb("to_value"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("document_events_doc_created_idx").on(t.documentId, t.createdAt),
    index("document_events_actor_created_idx").on(t.actorId, t.createdAt),
    index("document_events_created_idx").on(t.createdAt),
  ],
);

/**
 * Phase 2.1 — Per-attempt audit + retry queue for notification dispatch.
 * One row per (notification, channel) attempt. The 4-arm fan-out in
 * `lib/notifications/dispatch.ts` writes one row per attempt; the
 * `/api/cron/retry-dispatch` route picks up `failed` rows whose
 * `next_attempt_at` has elapsed and re-runs that single channel.
 *
 * `status` values:
 *   - `sent`             — delivered.
 *   - `skipped`          — channel disabled or recipient opted out.
 *   - `failed`           — transient error; retry-eligible.
 *   - `failed_terminal`  — gave up after the retry budget.
 */
export const notificationDispatchLog = pgTable(
  "notification_dispatch_log",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    notificationId: uuid("notification_id")
      .notNull()
      .references(() => notifications.id, { onDelete: "cascade" }),
    channel: text("channel")
      .$type<"email" | "slack" | "whatsapp" | "web_push">()
      .notNull(),
    status: text("status")
      .$type<"sent" | "skipped" | "failed" | "failed_terminal">()
      .notNull(),
    errorMessage: text("error_message"),
    attemptCount: integer("attempt_count").notNull().default(1),
    attemptedAt: timestamp("attempted_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("notification_dispatch_log_retry_idx")
      .on(t.nextAttemptAt, t.attemptCount)
      .where(sql`status = 'failed'`),
    index("notification_dispatch_log_notification_idx").on(
      t.notificationId,
      t.channel,
      t.attemptedAt,
    ),
  ],
);

/**
 * M4 — Web Push subscriptions.  One row per device that has registered
 * via the Service Worker.  `endpoint` is globally unique; `p256dh` and
 * `auth` are the per-subscription crypto keys returned by the browser's
 * PushManager.  We retain `user_agent` for debug-only display in
 * /profile (so users can recognise which devices are still subscribed).
 *
 * RLS — declared in migration 0014: a user reads/inserts/deletes ONLY
 * their own subscriptions; admins can read + delete anyone's.
 */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("push_subscriptions_user_idx").on(t.userId)],
);

/**
 * M3 — single-row organisation settings.  The CHECK constraint (id = 1)
 * is enforced at the DB level; in app code we always read/write the row
 * via `orgSettings` queries that hard-code `id = 1`.  Adding new
 * org-level knobs = add a column here + bump the form on /admin/settings.
 */
export const orgSettings = pgTable("org_settings", {
  id: integer("id").primaryKey().default(1),
  companyName: text("company_name").notNull().default("JMT Drive Solutions"),
  logoUrl: text("logo_url"),
  digestHourIst: integer("digest_hour_ist").notNull().default(9),
  idleTimeoutMinutes: integer("idle_timeout_minutes").notNull().default(10),
  workingDays: integer("working_days")
    .array()
    .notNull()
    .default(sql`array[1,2,3,4,5]`),
  timezone: text("timezone").notNull().default("Asia/Kolkata"),
  allowSelfRegister: boolean("allow_self_register").notNull().default(false),
  // M5.1 — per-event channel routing. Key = NotificationKind, value = channels
  // array. SQL default seeded in migration 0017; the empty TS default below is
  // only used if a fresh insert ever bypasses the migration default.
  notificationMatrix: jsonb("notification_matrix")
    .notNull()
    .$type<Record<string, string[]>>()
    .default({}),
  // sir's changes #8 — admin-defined kanban column order (ordered array of
  // column ids: TaskStatus values + the synthetic "__archived__"). null = use
  // the built-in default order. Lives here, not status_settings, because the
  // Archived column isn't a real status.
  boardColumnOrder: jsonb("board_column_order").$type<string[]>(),
  // Default earner for "PS Sold through Social Media" sheet incentive.
  incentiveSocialEarner: text("incentive_social_earner").notNull().default(""),
  // 0054 — geofenced attendance. The office anchor point + how far from it
  // a punch is accepted (metres). Null lat/lng = geofence not configured,
  // punches are accepted from anywhere (location still recorded if granted).
  officeLat: doublePrecision("office_lat"),
  officeLng: doublePrecision("office_lng"),
  attendanceRadiusM: integer("attendance_radius_m").notNull().default(100),
  /**
   * 0091 — days after `tasks.approved_at` that an approved task moves itself
   * to the Archive. 0 disables the sweep entirely, which is the default: it
   * has to be switched on deliberately, because the first run archives every
   * approved task already past the window.
   */
  autoArchiveApprovedDays: integer("auto_archive_approved_days").notNull().default(0),
  /**
   * 0092 — the on/off switch, kept separate from the day count so that
   * `days = 0` can mean "archive as soon as it is approved" rather than
   * "never". Approval is the trigger; the delay is optional.
   */
  autoArchiveApprovedEnabled: boolean("auto_archive_approved_enabled")
    .notNull()
    .default(false),
  // Attendance Phase A (0058) — org-wide schedule defaults. Per-employee
  // overrides live on `employees`; null there => fall back to these.
  attLateAfter: time("att_late_after").default("10:50"),
  attEarlyBefore: time("att_early_before").default("19:20"),
  attFullDayHours: numeric("att_full_day_hours").default("9"),
  attHalfDayHours: numeric("att_half_day_hours").default("5"),
  // Training Centre policy (0080). Admin-editable from Training → Settings —
  // these are org policy, not constants, so changing them must not need a
  // developer. Defaults match the values they replaced in db/enums.ts.
  trainingSelfLearningTargetMin: integer("training_self_learning_target_min")
    .notNull()
    .default(90),
  trainingShareMinMinutes: integer("training_share_min_minutes").notNull().default(10),
  trainingCadenceDays: integer("training_cadence_days").notNull().default(6),
  // Targets & Forecasts cadence (0084). "Monthly on the 27th, weekly before
  // Friday logout", and a period locks `lockDays` after its deadline so nobody
  // can retro-fit a forecast to the result. Policy, not constants — same
  // reasoning as the training numbers above.
  forecastMonthlyDay: integer("forecast_monthly_day").notNull().default(27),
  /** ISO day-of-week, 1 = Monday … 7 = Sunday. 5 = Friday. */
  forecastWeeklyDow: integer("forecast_weekly_dow").notNull().default(5),
  forecastLockDays: integer("forecast_lock_days").notNull().default(3),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedById: uuid("updated_by_id").references(() => employees.id, {
    onDelete: "set null",
  }),
});

/**
 * M3 close-out — append-only admin audit trails.  Two tables so the
 * future "Admin activity" feed can union them with task_events without a
 * second hop.  Pattern mirrors task_events: pin actor_id, lock immutable.
 */
export const employeeEvents = pgTable(
  "employee_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => employees.id, { onDelete: "restrict" }),
    eventType: text("event_type").notNull(),
    fromValue: jsonb("from_value"),
    toValue: jsonb("to_value"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("employee_events_employee_created_idx").on(t.employeeId, t.createdAt),
    index("employee_events_actor_created_idx").on(t.actorId, t.createdAt),
    index("employee_events_created_idx").on(t.createdAt),
  ],
);

/**
 * 0076 — per-module access control.  One row = one explicit grant of a hub
 * module (lib/nav-modules.ts `ModuleId`) to a subject.  Absence of a row means
 * "inherit from the next-broadest level"; see lib/access/modules.ts for the
 * resolution order.  `subjectId` is a department id or an employee id
 * depending on `subjectType`, and NULL for the org-wide `everyone` rows —
 * which is why there's no FK here and why the uniques are partial indexes.
 */
export const moduleAccessGrants = pgTable(
  "module_access_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    moduleId: text("module_id").notNull(),
    subjectType: text("subject_type")
      .notNull()
      .$type<"everyone" | "department" | "employee">(),
    subjectId: uuid("subject_id"),
    allowed: boolean("allowed").notNull(),
    updatedBy: uuid("updated_by").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("module_access_grants_subject_idx").on(t.subjectType, t.subjectId)],
);

export const settingsEvents = pgTable(
  "settings_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    scope: text("scope").notNull(),
    targetId: text("target_id"),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => employees.id, { onDelete: "restrict" }),
    eventType: text("event_type").notNull(),
    fromValue: jsonb("from_value"),
    toValue: jsonb("to_value"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("settings_events_scope_target_created_idx").on(
      t.scope,
      t.targetId,
      t.createdAt,
    ),
    index("settings_events_actor_created_idx").on(t.actorId, t.createdAt),
    index("settings_events_created_idx").on(t.createdAt),
  ],
);

/**
 * Attendance (migration 0053) — one row per punch. Ported from the Ecosystem
 * "Employee Attendance Form" (Date + In/Out + Notes). `log_date` is the
 * calendar day in the employee's own timezone, computed server-side at punch
 * time; UNIQUE (employee, day, kind) means one check-in + one check-out per
 * day — a second punch of the same kind is a friendly error, not an update,
 * so the log stays honest.
 */
export const attendanceLogs = pgTable(
  "attendance_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    logDate: date("log_date").notNull(),
    kind: text("kind").$type<"in" | "out">().notNull(),
    loggedAt: timestamp("logged_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    note: text("note"),
    // 0054 — where the punch happened and how the person was verified.
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    accuracyM: real("accuracy_m"),
    distanceM: real("distance_m"),
    verifyMethod: text("verify_method")
      .$type<"biometric" | "gps_only" | "none">()
      .notNull()
      .default("none"),
    credentialId: text("credential_id"),
    // Mobile (device-binding, 0063) — the registered phone a native self-punch
    // came from. NULL for web/WebAuthn or admin punches. FK enforced in SQL.
    mobileDeviceId: uuid("mobile_device_id"),
    // Attendance Phase A (0058) — who recorded the punch and why. `admin`
    // punches carry a `recordedById`; `reason` is one of PUNCH_REASONS.
    source: text("source").$type<"self" | "admin">().notNull().default("self"),
    reason: text("reason"),
    recordedById: uuid("recorded_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
  },
  (t) => [
    uniqueIndex("attendance_logs_employee_day_kind_uq").on(
      t.employeeId,
      t.logDate,
      t.kind,
    ),
    index("attendance_logs_date_idx").on(t.logDate),
    index("attendance_logs_employee_date_idx").on(t.employeeId, t.logDate),
  ],
);

/**
 * 0126 — attendance waivers (HR → Attendance Correction). One row per waiver
 * episode; reversing sets the reversed_* columns and never deletes. At most one
 * ACTIVE waiver per employee and date (partial unique index). An active waiver
 * grades the working day "WV" (1 payable day, no late/early mark); punches are
 * never touched. See db/migrations/0126_attendance_waivers.sql.
 */
export const attendanceWaivers = pgTable(
  "attendance_waivers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    logDate: date("log_date").notNull(),
    reason: text("reason").notNull(),
    waivedById: uuid("waived_by_id").references(() => employees.id, { onDelete: "set null" }),
    waivedAt: timestamp("waived_at", { withTimezone: true }).notNull().defaultNow(),
    reversedById: uuid("reversed_by_id").references(() => employees.id, { onDelete: "set null" }),
    reversedAt: timestamp("reversed_at", { withTimezone: true }),
    reverseReason: text("reverse_reason"),
  },
  (t) => [
    uniqueIndex("attendance_waivers_one_active_uq").on(t.employeeId, t.logDate).where(sql`${t.reversedAt} IS NULL`),
    index("attendance_waivers_employee_date_idx").on(t.employeeId, t.logDate),
    check("attendance_waivers_reason_check", sql`length(btrim(${t.reason})) >= 3`),
    check(
      "attendance_waivers_reversal_check",
      sql`(${t.reversedAt} IS NULL AND ${t.reverseReason} IS NULL AND ${t.reversedById} IS NULL) OR (${t.reversedAt} IS NOT NULL AND ${t.reversedAt} >= ${t.waivedAt} AND length(btrim(coalesce(${t.reverseReason}, ''))) >= 3)`,
    ),
  ],
);
export type AttendanceWaiver = typeof attendanceWaivers.$inferSelect;

/**
 * Mobile attendance devices (0063) — device-binding anti-proxy for the native
 * app. Each physical phone generates an opaque `deviceId` (kept in the OS
 * keystore) and enrolls it to ONE employee; `deviceId` is globally unique so a
 * phone can't be shared across people. The native app gates each punch with the
 * device's own fingerprint/Face ID (`expo-local-authentication`) before calling
 * the punch API, and the punch is stamped with this device (attendance_logs.
 * mobile_device_id). Admins are alerted whenever a new device enrolls.
 */
export const mobileDevices = pgTable(
  "mobile_devices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    deviceId: text("device_id").notNull(),
    label: text("label"),
    platform: text("platform"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("mobile_devices_device_id_uq").on(t.deviceId),
    index("mobile_devices_employee_idx").on(t.employeeId),
  ],
);

/**
 * Incentive requests (migration 0053) — ported from the Ecosystem "Incentive
 * Request" form. `type` picks one of the four request shapes; the per-type
 * fields live in `details` (validated against lib/incentive-fields.ts at the
 * action layer, same generic field-config the form renders from). Admins
 * approve/reject via the decided_* columns.
 */
export const incentiveRequests = pgTable(
  "incentive_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    type: text("type")
      .$type<
        "bss_conversion" | "sales_pitch" | "client_happiness" | "group_intro" | "project" | "sheet" | "weekly_goal"
      >()
      .notNull(),
    status: text("status")
      .$type<"pending" | "approved" | "rejected">()
      .notNull()
      .default("pending"),
    details: jsonb("details")
      .notNull()
      .$type<Record<string, string>>()
      .default({}),
    // Ledger fields (migration 0057). amount is admin-overridable; unpaid is
    // derived (amount − paidAmt, only once approved) so it isn't stored.
    amount: integer("amount").notNull().default(0),
    paid: boolean("paid").notNull().default(false),
    paidAmt: integer("paid_amt").notNull().default(0),
    paidDate: date("paid_date"),
    conditions: jsonb("conditions").$type<Record<string, string>>(),
    label: text("label"),
    source: text("source").notNull().default("form"),
    sourceRef: text("source_ref"),
    archived: boolean("archived").notNull().default(false),
    decidedById: uuid("decided_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("incentive_requests_employee_created_idx").on(
      t.employeeId,
      t.createdAt,
    ),
    index("incentive_requests_status_created_idx").on(t.status, t.createdAt),
  ],
);

/**
 * Outstanding tracker (migration 0053) — receivables ledger. The Ecosystem
 * version lived in a Google Apps Script app (tracker / collection /
 * dashboard); this is the native rebuild. Entries are admin-managed; any
 * authenticated user can log a collection follow-up (note + optional payment
 * received), which rolls up into amount_received and auto-advances status
 * (open → partial → paid). `written_off` is an explicit admin verdict.
 */
export const outstandingEntries = pgTable(
  "outstanding_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    client: text("client").notNull(),
    // Invoice no / particulars — free text, optional.
    particulars: text("particulars"),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    amountReceived: numeric("amount_received", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    dueDate: date("due_date"),
    status: text("status")
      .$type<"open" | "partial" | "paid" | "written_off">()
      .notNull()
      .default("open"),
    // Who chases this receivable. Optional.
    ownerId: uuid("owner_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdById: uuid("created_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("outstanding_entries_status_due_idx").on(t.status, t.dueDate),
    index("outstanding_entries_client_idx").on(t.client),
  ],
);

/** Collection follow-up log — append-only, one row per touch. */
export const outstandingFollowups = pgTable(
  "outstanding_followups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    entryId: uuid("entry_id")
      .notNull()
      .references(() => outstandingEntries.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id")
      .notNull()
      .references(() => employees.id, { onDelete: "restrict" }),
    note: text("note").notNull(),
    // Client promised to pay by this date (optional).
    promisedDate: date("promised_date"),
    // Payment recorded with this follow-up (optional) — rolled up into the
    // parent entry's amount_received by the action.
    amountReceived: numeric("amount_received", { precision: 14, scale: 2 }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("outstanding_followups_entry_created_idx").on(
      t.entryId,
      t.createdAt,
    ),
  ],
);

export type Employee = typeof employees.$inferSelect;
export type NewEmployee = typeof employees.$inferInsert;
export type Task = typeof tasks.$inferSelect;
export type NewTask = typeof tasks.$inferInsert;
export type TaskEvent = typeof taskEvents.$inferSelect;
export type NewTaskEvent = typeof taskEvents.$inferInsert;
export type Notification = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;
export type OrgSettings = typeof orgSettings.$inferSelect;
export type NewOrgSettings = typeof orgSettings.$inferInsert;
export type Department = typeof departments.$inferSelect;
export type NewDepartment = typeof departments.$inferInsert;
export type EmployeeDepartment = typeof employeeDepartments.$inferSelect;
export type NewEmployeeDepartment = typeof employeeDepartments.$inferInsert;
export type Client = typeof clients.$inferSelect;
export type NewClient = typeof clients.$inferInsert;
export type Subject = typeof subjects.$inferSelect;
export type NewSubject = typeof subjects.$inferInsert;
export type ProjectNode = typeof projectNodes.$inferSelect;
export type NewProjectNode = typeof projectNodes.$inferInsert;
export type ProjectMember = typeof projectMembers.$inferSelect;
export type NewProjectMember = typeof projectMembers.$inferInsert;
export type ProjectNodeAttachment = typeof projectNodeAttachments.$inferSelect;
export type NewProjectNodeAttachment = typeof projectNodeAttachments.$inferInsert;
export type Document = typeof documents.$inferSelect;
export type NewDocument = typeof documents.$inferInsert;
export type PushSubscription = typeof pushSubscriptions.$inferSelect;
export type NewPushSubscription = typeof pushSubscriptions.$inferInsert;
export type NotificationDispatchLog = typeof notificationDispatchLog.$inferSelect;
export type NewNotificationDispatchLog = typeof notificationDispatchLog.$inferInsert;
export type EmployeeEvent = typeof employeeEvents.$inferSelect;
export type NewEmployeeEvent = typeof employeeEvents.$inferInsert;
export type SettingsEvent = typeof settingsEvents.$inferSelect;
export type NewSettingsEvent = typeof settingsEvents.$inferInsert;
export type ModuleAccessGrant = typeof moduleAccessGrants.$inferSelect;
export type NewModuleAccessGrant = typeof moduleAccessGrants.$inferInsert;
export type TaskAudience = typeof taskAudience.$inferSelect;
export type NewTaskAudience = typeof taskAudience.$inferInsert;
export type ProjectAudience = typeof projectAudience.$inferSelect;
export type NewProjectAudience = typeof projectAudience.$inferInsert;
export type AuthSession = typeof authSessions.$inferSelect;
export type NewAuthSession = typeof authSessions.$inferInsert;
export type AuditDataExport = typeof auditDataExports.$inferSelect;
export type NewAuditDataExport = typeof auditDataExports.$inferInsert;
export type NotificationPreference = typeof notificationPreferences.$inferSelect;
export type NewNotificationPreference = typeof notificationPreferences.$inferInsert;
export type PinnedItem = typeof pinnedItems.$inferSelect;
export type NewPinnedItem = typeof pinnedItems.$inferInsert;
export type AchievementEarned = typeof achievementsEarned.$inferSelect;
export type NewAchievementEarned = typeof achievementsEarned.$inferInsert;
export type AttendanceLog = typeof attendanceLogs.$inferSelect;
export type NewAttendanceLog = typeof attendanceLogs.$inferInsert;

/**
 * WebAuthn device passkeys (migration 0054) — one row per registered
 * platform authenticator (phone fingerprint / Face ID). Punching attendance
 * requires a fresh user-verified assertion against one of these, which is
 * what makes the punch "biometric" rather than just "logged in".
 */
export const webauthnCredentials = pgTable(
  "webauthn_credentials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    credentialId: text("credential_id").notNull().unique(),
    publicKey: text("public_key").notNull(),
    counter: bigint("counter", { mode: "number" }).notNull().default(0),
    transports: text("transports"),
    deviceLabel: text("device_label"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }),
  },
  (t) => [index("webauthn_credentials_employee_idx").on(t.employeeId)],
);

export type WebauthnCredential = typeof webauthnCredentials.$inferSelect;
export type IncentiveRequest = typeof incentiveRequests.$inferSelect;
export type NewIncentiveRequest = typeof incentiveRequests.$inferInsert;

// ── Attendance Phase B (migration 0059) ────────────────────────────────────
// Holiday calendar, paid/unpaid leave requests, and comp-off credits. All
// columns are `text` enums (canonical unions live in db/enums.ts).

export const holidays = pgTable(
  "holidays",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    holidayDate: date("holiday_date").notNull().unique(),
    label: text("label").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    /**
     * An OPTIONAL holiday (0107): each employee may take any ONE of these, or a
     * comp-off, and works a full day on the rest. It is listed and badged, but
     * is NOT a day off for everyone — attendance grading ignores it (see
     * `listHolidayDateSet`). False is the old behaviour: a day off for all.
     */
    isOptional: boolean("is_optional").notNull().default(false),
    createdById: uuid("created_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("holidays_date_idx").on(t.holidayDate)],
);

export type Holiday = typeof holidays.$inferSelect;
export type NewHoliday = typeof holidays.$inferInsert;

export const leaveRequests = pgTable(
  "leave_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    /**
     * Paid/unpaid is a PAY decision for the leave policy, so it is null on a
     * request filed from the Apply-for-Leave form (0108). Only 'paid' counts
     * against the allowance; null counts against nothing.
     */
    kind: text("kind").$type<"paid" | "unpaid">(),
    /** Emergency | Planned — what the employee said it is (0108). */
    leaveType: text("leave_type").$type<"emergency" | "planned">(),
    /** Who the request was routed to when it was filed (0108). */
    approverId: uuid("approver_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    days: numeric("days", { precision: 5, scale: 1 }).notNull(),
    reason: text("reason"),
    status: text("status")
      .$type<"pending" | "approved" | "rejected" | "cancelled">()
      .notNull()
      .default("pending"),
    decidedById: uuid("decided_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    decisionNote: text("decision_note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("leave_requests_employee_start_idx").on(t.employeeId, t.startDate),
    index("leave_requests_status_idx").on(t.status),
  ],
);

/**
 * Who may decide leave requests, and which one is the default a new request is
 * routed to (0108). Admins are also allowed to decide, as they always were.
 */
export const leaveApprovers = pgTable("leave_approvers", {
  employeeId: uuid("employee_id")
    .primaryKey()
    .references(() => employees.id, { onDelete: "cascade" }),
  isDefault: boolean("is_default").notNull().default(false),
  createdById: uuid("created_by_id").references(() => employees.id, {
    onDelete: "set null",
  }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Append-only history of attendance-policy changes (0109). The current value of a
 * setting on a date is resolved in lib/attendance/policy.ts; nothing here is
 * ever updated or deleted by the app.
 */
export const attendancePolicyChanges = pgTable(
  "attendance_policy_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    policyKey: text("policy_key").notNull(),
    value: jsonb("value").$type<unknown>().notNull(),
    previousValue: jsonb("previous_value").$type<unknown>(),
    effectiveFrom: date("effective_from").notNull(),
    reason: text("reason").notNull(),
    changedById: uuid("changed_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("attendance_policy_changes_key_idx").on(t.policyKey, t.effectiveFrom, t.createdAt)],
);

/**
 * Collection follow-ups (0110): an append-only history, one row per saved
 * follow-up, keyed by the party name as the accounting source gives it. It holds
 * no financial figures — those stay with their source.
 */
export const collectionFollowups = pgTable(
  "collection_followups",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    partyName: text("party_name").notNull(),
    nextFollowupDate: date("next_followup_date"),
    note: text("note"),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("collection_followups_party_idx").on(t.partyName, t.createdAt)],
);

export type CollectionFollowup = typeof collectionFollowups.$inferSelect;

/**
 * Biometric employee map (migration 0111) — which JMT employee a biometric
 * machine's Employee Code belongs to. Written ONLY when an admin confirms a match
 * on the Attendance Bulk Upload page (never seeded, never guessed). A code maps to
 * one person and a person has one code. See db/migrations/0111_biometric_employee_map.sql.
 */
export const biometricEmployeeMap = pgTable(
  "biometric_employee_map",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    biometricCode: text("biometric_code").notNull(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    /** The name the report showed when HR confirmed the match. */
    nameInFile: text("name_in_file").notNull().default(""),
    confirmedById: uuid("confirmed_by_id").references(() => employees.id, { onDelete: "set null" }),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("biometric_employee_map_code_uq").on(t.biometricCode),
    uniqueIndex("biometric_employee_map_employee_uq").on(t.employeeId),
  ],
);

export type BiometricEmployeeMap = typeof biometricEmployeeMap.$inferSelect;

/**
 * Collection Master (migration 0112) — company reference list for the Collection
 * screens: name, Sales Coordinator LABEL as the master file has it, payment terms
 * as written. No amounts, invoices or due dates. Separate from the Client Master;
 * linked to it only on an exact, unique name match. See
 * db/migrations/0112_collection_master.sql.
 */
export const collectionMasterImports = pgTable(
  "collection_master_imports",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fileName: text("file_name"),
    sheetName: text("sheet_name"),
    columnMapping: jsonb("column_mapping").notNull().default({}),
    ignoredColumns: jsonb("ignored_columns").notNull().default([]),
    totals: jsonb("totals").notNull().default({}),
    changes: jsonb("changes").notNull().default([]),
    importedById: uuid("imported_by_id").references(() => employees.id, { onDelete: "set null" }),
    importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("collection_master_imports_at_idx").on(t.importedAt)],
);

export const collectionMasterCompanies = pgTable(
  "collection_master_companies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyName: text("company_name").notNull(),
    /** Lower-case letters and digits only; unique — the company identity. */
    nameKey: text("name_key").notNull(),
    /** NULL = Unassigned. A label, never an employee id. */
    coordinatorLabel: text("coordinator_label"),
    /** NULL = the file had none. */
    paymentTerms: text("payment_terms"),
    customerMasterId: uuid("customer_master_id").references(() => customerMasters.id, { onDelete: "set null" }),
    clientMatch: text("client_match").$type<"none" | "linked" | "ambiguous">().notNull().default("none"),
    createdImportId: uuid("created_import_id").references(() => collectionMasterImports.id, { onDelete: "set null" }),
    lastImportId: uuid("last_import_id").references(() => collectionMasterImports.id, { onDelete: "set null" }),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    updatedById: uuid("updated_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("collection_master_companies_name_key_uq").on(t.nameKey),
    index("collection_master_companies_customer_idx").on(t.customerMasterId),
  ],
);

export type CollectionMasterCompany = typeof collectionMasterCompanies.$inferSelect;

/**
 * Collection balance snapshots (migration 0117) — one row per applied Tally
 * customer-summary upload, and its Debit / Credit per Collection Master company.
 * Append-only: the Tracker shows only the LATEST snapshot (never a sum of
 * several), older ones stay for audit. Customer-level figures only — no
 * invoices, due dates or statuses. See db/migrations/0117_collection_balances.sql.
 */
export const collectionBalanceSnapshots = pgTable(
  "collection_balance_snapshots",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fileName: text("file_name"),
    sheetName: text("sheet_name"),
    /** SHA-256 of the sheet's cell contents, computed by the server — to warn about re-uploading the same sheet. */
    fileHash: text("file_hash"),
    reportTitle: text("report_title"),
    /** The reporting period printed in the file, when it has one. */
    periodFrom: date("period_from"),
    periodTo: date("period_to"),
    sourceTotalDebit: numeric("source_total_debit", { precision: 16, scale: 2 }),
    sourceTotalCredit: numeric("source_total_credit", { precision: 16, scale: 2 }),
    importedTotalDebit: numeric("imported_total_debit", { precision: 16, scale: 2 }).notNull(),
    importedTotalCredit: numeric("imported_total_credit", { precision: 16, scale: 2 }).notNull(),
    totals: jsonb("totals").notNull().default({}),
    uploadedById: uuid("uploaded_by_id").references(() => employees.id, { onDelete: "set null" }),
    uploadedAt: timestamp("uploaded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // NULLS FIRST is what plain DESC means in Postgres (and what ORDER BY … DESC wants); drizzle would otherwise emit NULLS LAST.
    index("collection_balance_snapshots_at_idx").on(t.uploadedAt.desc().nullsFirst()),
    check("collection_balance_snapshots_period_check", sql`${t.periodFrom} IS NULL OR ${t.periodTo} IS NULL OR ${t.periodFrom} <= ${t.periodTo}`),
  ],
);

export const collectionBalanceLines = pgTable(
  "collection_balance_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    snapshotId: uuid("snapshot_id")
      .notNull()
      .references(() => collectionBalanceSnapshots.id, { onDelete: "restrict" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => collectionMasterCompanies.id, { onDelete: "restrict" }),
    /** The name exactly as the file wrote it ("Particulars"). */
    sourceName: text("source_name").notNull(),
    sourceRow: integer("source_row").notNull(),
    /** NULL = the file left the cell blank. Negative values are kept as written. */
    debit: numeric("debit", { precision: 14, scale: 2 }),
    credit: numeric("credit", { precision: 14, scale: 2 }),
  },
  (t) => [
    uniqueIndex("collection_balance_lines_snapshot_company_uq").on(t.snapshotId, t.companyId),
    index("collection_balance_lines_company_idx").on(t.companyId),
    check("collection_balance_lines_value_check", sql`${t.debit} IS NOT NULL OR ${t.credit} IS NOT NULL`),
  ],
);

export type CollectionBalanceSnapshot = typeof collectionBalanceSnapshots.$inferSelect;

/**
 * Collection commitments (migration 0114) — committed amount + committed date
 * per Collection Master company, append-only (the newest row is current). Read
 * and written only with collection.commitments.view / .edit; see lib/auth/capability.ts.
 */
export const collectionCommitments = pgTable(
  "collection_commitments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => collectionMasterCompanies.id, { onDelete: "restrict" }),
    committedAmount: numeric("committed_amount", { precision: 14, scale: 2 }).notNull(),
    committedDate: date("committed_date").notNull(),
    recordedById: uuid("recorded_by_id").references(() => employees.id, { onDelete: "set null" }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("collection_commitments_company_idx").on(t.companyId, t.recordedAt)],
);

export type CollectionCommitment = typeof collectionCommitments.$inferSelect;

/**
 * Money received against a commitment (migration 0148, prepared for review) — one append-only row per receipt. The
 * commitment's amount is never changed: total received and remaining are summed from these rows. `source` /
 * `sourceRef` let a later Tally Receipt Entry import write here without a new table.
 */
export const collectionCommitmentPayments = pgTable(
  "collection_commitment_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    commitmentId: uuid("commitment_id")
      .notNull()
      .references(() => collectionCommitments.id, { onDelete: "restrict" }),
    companyId: uuid("company_id")
      .notNull()
      .references(() => collectionMasterCompanies.id, { onDelete: "restrict" }),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    /** The company's collection person (Collection Master) when the payment was recorded. */
    collectionPerson: text("collection_person"),
    source: text("source").$type<"manual" | "tally_receipt">().notNull().default("manual"),
    sourceRef: text("source_ref"),
    requestToken: uuid("request_token").notNull().defaultRandom(),
    recordedById: uuid("recorded_by_id").references(() => employees.id, { onDelete: "set null" }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("collection_commitment_payments_commitment_idx").on(t.commitmentId, t.recordedAt),
    index("collection_commitment_payments_company_idx").on(t.companyId, t.recordedAt),
    uniqueIndex("collection_commitment_payments_token_uq").on(t.requestToken),
    uniqueIndex("collection_commitment_payments_source_ref_uq").on(t.source, t.sourceRef).where(sql`${t.sourceRef} IS NOT NULL`),
    check("collection_commitment_payments_amount_check", sql`${t.amount} > 0`),
    check("collection_commitment_payments_source_check", sql`${t.source} IN ('manual', 'tally_receipt')`),
  ],
);

/**
 * Collection Amount Confirmation (migration 0115) — append-only "is the
 * outstanding amount from the approved transaction source correct?" per
 * Collection Master company. Newest row = current answer; no row = "Not set".
 */
export const collectionAmountConfirmations = pgTable(
  "collection_amount_confirmations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => collectionMasterCompanies.id, { onDelete: "restrict" }),
    value: text("value").$type<"yes" | "no">().notNull(),
    recordedById: uuid("recorded_by_id").references(() => employees.id, { onDelete: "set null" }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("collection_amount_confirmations_company_idx").on(t.companyId, t.recordedAt),
    check("collection_amount_confirmations_value_check", sql`${t.value} IN ('yes', 'no')`),
  ],
);

/**
 * The confirmed AMOUNT a Tracker user enters for a company (migration 0123,
 * prepared for review) — append-only history, newest row current, no row = not
 * entered. Rupees exact to the paise (numeric(14,2), as commitments). A separate
 * value from the Yes/No answer above: entering an amount verifies nothing and
 * never touches collection_amount_confirmations.
 */
export const collectionConfirmedAmounts = pgTable(
  "collection_confirmed_amounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => collectionMasterCompanies.id, { onDelete: "restrict" }),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    recordedById: uuid("recorded_by_id").references(() => employees.id, { onDelete: "set null" }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("collection_confirmed_amounts_company_idx").on(t.companyId, t.recordedAt),
    check("collection_confirmed_amounts_amount_check", sql`${t.amount} > 0`),
  ],
);

/**
 * Escalations for review (migration 0115). At most one OPEN
 * escalation per company; closing records who/when and leaves the escalation
 * fields untouched; a later escalation is a new row. Not a commitment.
 */
export const collectionEscalations = pgTable(
  "collection_escalations",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => collectionMasterCompanies.id, { onDelete: "restrict" }),
    status: text("status").$type<"open" | "closed">().notNull().default("open"),
    /** The confirmation in force when escalated; null = not set. */
    confirmationAtEscalation: text("confirmation_at_escalation").$type<"yes" | "no">(),
    /**
     * The confirmed amount in force when escalated (migration 0123, prepared for
     * review); null = none entered, or raised before amounts existed (never
     * backfilled). Kept beside, never instead of, the Yes/No snapshot above.
     */
    confirmedAmountAtEscalation: numeric("confirmed_amount_at_escalation", { precision: 14, scale: 2 }),
    escalatedById: uuid("escalated_by_id").references(() => employees.id, { onDelete: "set null" }),
    escalatedAt: timestamp("escalated_at", { withTimezone: true }).notNull().defaultNow(),
    closedById: uuid("closed_by_id").references(() => employees.id, { onDelete: "set null" }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    /**
     * Reason for Escalation (migration 0118, prepared for review). Required by the
     * app for every NEW escalation (trimmed, 1–1,000 characters, validated on the
     * server); NULL for escalations raised before it existed — never backfilled.
     */
    reason: text("reason"),
  },
  (t) => [
    uniqueIndex("collection_escalations_one_open_uq").on(t.companyId).where(sql`${t.status} = 'open'`),
    check(
      "collection_escalations_reason_check",
      sql`${t.reason} IS NULL OR (char_length(${t.reason}) <= 1000 AND ${t.reason} ~ '[^[:space:]]')`,
    ),
    index("collection_escalations_company_idx").on(t.companyId, t.escalatedAt),
    check("collection_escalations_status_check", sql`${t.status} IN ('open', 'closed')`),
    check(
      "collection_escalations_confirmation_check",
      sql`${t.confirmationAtEscalation} IS NULL OR ${t.confirmationAtEscalation} IN ('yes', 'no')`,
    ),
    check("collection_escalations_confirmed_amount_check", sql`${t.confirmedAmountAtEscalation} IS NULL OR ${t.confirmedAmountAtEscalation} > 0`),
    check(
      "collection_escalations_closed_check",
      sql`(${t.status} = 'open' AND ${t.closedAt} IS NULL AND ${t.closedById} IS NULL) OR (${t.status} = 'closed' AND ${t.closedAt} IS NOT NULL)`,
    ),
  ],
);

export type CollectionAmountConfirmation = typeof collectionAmountConfirmations.$inferSelect;
export type CollectionEscalation = typeof collectionEscalations.$inferSelect;

/**
 * Collection coordinator links (migration 0120, prepared for review) — which WMS
 * login IS which Sales Coordinator label, kept by a super-admin in the Admin Panel.
 * One row per employee at most; `coordinatorLabel` NULL = explicitly not a Sales
 * Coordinator; no row = not configured. A label belongs to at most one login.
 * Never guessed from names, initials or emails.
 */
export const collectionCoordinatorLinks = pgTable(
  "collection_coordinator_links",
  {
    employeeId: uuid("employee_id")
      .primaryKey()
      .references(() => employees.id, { onDelete: "cascade" }),
    coordinatorLabel: text("coordinator_label"),
    setById: uuid("set_by_id").references(() => employees.id, { onDelete: "set null" }),
    setAt: timestamp("set_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("collection_coordinator_links_label_uq").on(t.coordinatorLabel).where(sql`${t.coordinatorLabel} IS NOT NULL`),
    check("collection_coordinator_links_label_not_blank_check", sql`${t.coordinatorLabel} IS NULL OR btrim(${t.coordinatorLabel}) <> ''`),
  ],
);

export type CollectionCoordinatorLink = typeof collectionCoordinatorLinks.$inferSelect;

/**
 * Collection Tracker weekly Bulk Upload (migration 0121, prepared for review).
 *
 * The Tally customer summary must be uploaded every week. One row of settings
 * (id = 1) names the responsible employee and the due weekday — chosen by an
 * administrator in Admin & Master Setup, never by code — and one row per
 * reporting week (keyed by its Monday, IST) points at the ordinary `tasks` row
 * that is that week's compulsory task. The week row also holds which balance
 * snapshot completed it and when each reminder went out, so a retried
 * scheduler run can neither create a second task nor send a reminder twice.
 * See lib/collections/weekly-upload/.
 */
export const collectionWeeklyUploadSettings = pgTable(
  "collection_weekly_upload_settings",
  {
    id: integer("id").primaryKey().default(1),
    assigneeId: uuid("assignee_id").references(() => employees.id, { onDelete: "set null" }),
    /** ISO weekday the upload is due, 1 = Monday … 7 = Sunday. */
    dueDow: integer("due_dow").notNull().default(5),
    setById: uuid("set_by_id").references(() => employees.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    check("collection_weekly_upload_settings_single_row", sql`${t.id} = 1`),
    check("collection_weekly_upload_settings_due_dow_check", sql`${t.dueDow} BETWEEN 1 AND 7`),
  ],
);

export const collectionWeeklyUploadTasks = pgTable(
  "collection_weekly_upload_tasks",
  {
    /** The reporting week's Monday (IST), yyyy-mm-dd. The stable week id. */
    weekStart: date("week_start").primaryKey(),
    taskId: uuid("task_id")
      .notNull()
      .unique()
      .references(() => tasks.id, { onDelete: "restrict" }),
    assigneeId: uuid("assignee_id").references(() => employees.id, { onDelete: "set null" }),
    dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    completedSnapshotId: uuid("completed_snapshot_id").references(() => collectionBalanceSnapshots.id, { onDelete: "set null" }),
    completedById: uuid("completed_by_id").references(() => employees.id, { onDelete: "set null" }),
    notifiedAssignedAt: timestamp("notified_assigned_at", { withTimezone: true }),
    notifiedDueTodayAt: timestamp("notified_due_today_at", { withTimezone: true }),
    notifiedOverdueAt: timestamp("notified_overdue_at", { withTimezone: true }),
    notifiedCompletedAt: timestamp("notified_completed_at", { withTimezone: true }),
  },
  (t) => [index("collection_weekly_upload_tasks_open_idx").on(t.dueAt).where(sql`${t.completedAt} IS NULL`)],
);

export type CollectionWeeklyUploadTask = typeof collectionWeeklyUploadTasks.$inferSelect;

/**
 * Tally Data Import (migration 0122, prepared for review). One batch per import,
 * one row of audit per file row, and the ledger the vouchers land in. Deliberately
 * separate from sales_orders / invoices / receipts, which are the Incentive
 * Tracker's calculation inputs. See lib/tally/ and lib/queries/tally-import.ts.
 */
export const tallyImportBatches = pgTable(
  "tally_import_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    category: text("category").notNull(),
    fileName: text("file_name").notNull(),
    fileHash: text("file_hash").notNull(),
    sheetName: text("sheet_name"),
    headers: jsonb("headers").notNull().$type<string[]>().default([]),
    mapping: jsonb("mapping").notNull().$type<Record<string, number>>().default({}),
    asOfDate: date("as_of_date"),
    direction: text("direction").$type<"receivable" | "payable">(),
    includeAttention: boolean("include_attention").notNull().default(false),
    periodFrom: date("period_from"),
    periodTo: date("period_to"),
    financialYears: text("financial_years").array().notNull().default(sql`'{}'`),
    isHistorical: boolean("is_historical").notNull().default(false),
    status: text("status").$type<"running" | "completed" | "partial" | "failed">().notNull().default("running"),
    totalRows: integer("total_rows").notNull().default(0),
    importedRows: integer("imported_rows").notNull().default(0),
    skippedRows: integer("skipped_rows").notNull().default(0),
    rejectedRows: integer("rejected_rows").notNull().default(0),
    failedRows: integer("failed_rows").notNull().default(0),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (t) => [
    index("tally_import_batches_created_idx").on(t.createdAt.desc().nullsFirst()),
    index("tally_import_batches_resume_idx").on(t.category, t.fileHash),
    check("tally_import_batches_status_check", sql`${t.status} IN ('running', 'completed', 'partial', 'failed')`),
    check("tally_import_batches_direction_check", sql`${t.direction} IS NULL OR ${t.direction} IN ('receivable', 'payable')`),
  ],
);

export const tallyImportRows = pgTable(
  "tally_import_rows",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id").notNull().references(() => tallyImportBatches.id, { onDelete: "restrict" }),
    rowNo: integer("row_no").notNull(),
    status: text("status").$type<"imported" | "skipped" | "rejected" | "failed">().notNull(),
    reason: text("reason"),
    targetTable: text("target_table"),
    targetId: uuid("target_id"),
    cells: jsonb("cells").notNull().$type<string[]>().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("tally_import_rows_batch_row_uq").on(t.batchId, t.rowNo),
    index("tally_import_rows_status_idx").on(t.batchId, t.status),
    check("tally_import_rows_status_check", sql`${t.status} IN ('imported', 'skipped', 'rejected', 'failed')`),
  ],
);

/** The last confirmed mapping per category, as { fieldKey: Tally heading }. */
/**
 * 0128 — Sales Order field settings (Admin & Master Setup → Sales Order Fields). One row per field with a setting
 * or per custom field; a field with no row keeps the Tally matrix's rule (lib/tally/sales-order-catalogue). Never
 * deleted (trigger): retired instead. The effective configuration is lib/tally/sales-order-config.
 *
 * tally_import_batches.field_config_version (also 0128) is deliberately NOT declared on tallyImportBatches: it is
 * read and written only through guarded SQL (lib/queries/sales-order-fields), so every Tally import keeps working on
 * a database where 0128 isn't applied yet.
 */
export const salesOrderFieldSettings = pgTable("sales_order_field_settings", {
  fieldKey: text("field_key").primaryKey(),
  isCustom: boolean("is_custom").notNull().default(false),
  scope: text("scope").notNull(),
  label: text("label"),
  section: text("section"),
  displayOrder: integer("display_order"),
  requirement: text("requirement"),
  condition: jsonb("condition"),
  fieldType: text("field_type"),
  options: text("options").array(),
  inForm: boolean("in_form").notNull().default(true),
  inImport: boolean("in_import").notNull().default(true),
  onOrderPage: boolean("on_order_page").notNull().default(true),
  status: text("status").notNull().default("active"),
  rowVersion: integer("row_version").notNull().default(1),
  createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedById: uuid("updated_by_id").references(() => employees.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  // 0130 adds "help_text" (text, nullable). It is deliberately NOT declared here: Drizzle names every declared column
  // in an INSERT, which would break saving any setting on a database that doesn't have 0130 yet. It is read and
  // written with plain SQL in lib/queries/sales-order-fields.ts, only when the column exists.
});

/** 0128 — every change to a Sales Order field setting (append-only). `version` is the configuration version. */
export const salesOrderFieldHistory = pgTable(
  "sales_order_field_history",
  {
    version: bigint("version", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    fieldKey: text("field_key").notNull().references(() => salesOrderFieldSettings.fieldKey, { onDelete: "restrict" }),
    action: text("action").notNull(),
    before: jsonb("before"),
    after: jsonb("after").notNull(),
    changedById: uuid("changed_by_id").references(() => employees.id, { onDelete: "set null" }),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sales_order_field_history_field_idx").on(t.fieldKey, t.version)],
);

export const tallyColumnMappings = pgTable("tally_column_mappings", {
  category: text("category").primaryKey(),
  mapping: jsonb("mapping").notNull().$type<Record<string, string>>().default({}),
  updatedById: uuid("updated_by_id").references(() => employees.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const vendorMasters = pgTable(
  "vendor_masters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    nameKey: text("name_key").notNull(),
    code: text("code"),
    gstin: text("gstin"),
    panNo: text("pan_no"),
    tallyGroup: text("tally_group"),
    phone: text("phone"),
    email: text("email"),
    address: text("address"),
    state: text("state"),
    creditPeriodDays: integer("credit_period_days"),
    isActive: boolean("is_active").notNull().default(true),
    importBatchId: uuid("import_batch_id").references(() => tallyImportBatches.id, { onDelete: "restrict" }),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("vendor_masters_name_key_uq").on(t.nameKey), index("vendor_masters_gstin_idx").on(t.gstin).where(sql`${t.gstin} IS NOT NULL`)],
);
// 0146 adds more vendor columns (tally_guid, other_gstin, gst_registration_type, tin_no, mailing_name, alias, notes,
// website, msme_no, payment_terms, tally_data, as_imported, updated_by_id, vendor_import_batch_id). They are NOT
// declared above: Drizzle names every declared column in each INSERT and SELECT, so declaring them would break Tally
// Data Import and the Vendor Master page on a database that does not have 0146 yet. The 0146-aware code reaches them
// through `vendorMasterFull` (lib/vendors/vendor-0146-probe.ts), only once the probe says 0146 is in.

/**
 * 0146 — one Vendor Master bulk import (Admin & Master Setup → Vendor Master → Bulk Import). Kept apart from
 * `tally_import_batches`, so Tally Data Import's own history is untouched. `mode`: 'skip' (a vendor already saved is
 * left alone) or 'fill' (its blank fields are filled; nothing saved is overwritten).
 */
export const vendorImportBatches = pgTable("vendor_import_batches", {
  id: uuid("id").primaryKey().defaultRandom(),
  fileName: text("file_name").notNull(),
  mode: text("mode").$type<"skip" | "fill">().notNull().default("skip"),
  totalRows: integer("total_rows").notNull().default(0),
  createdRows: integer("created_rows").notNull().default(0),
  filledRows: integer("filled_rows").notNull().default(0),
  skippedRows: integer("skipped_rows").notNull().default(0),
  createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
});

/** 0146 — a vendor's contact people. The primary one (marked primary, else the first) is the one the list shows. */
export const vendorContacts = pgTable(
  "vendor_contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vendorMasterId: uuid("vendor_master_id").notNull().references(() => vendorMasters.id, { onDelete: "cascade" }),
    name: text("name"),
    mobile: text("mobile"),
    phone: text("phone"),
    fax: text("fax"),
    email: text("email"),
    emailCc: text("email_cc"),
    designation: text("designation"),
    isPrimary: boolean("is_primary").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("vendor_contacts_vendor_idx").on(t.vendorMasterId)],
);

/** 0146 — a vendor's addresses. State is the vendor's own field, not an address's. */
export const vendorAddresses = pgTable(
  "vendor_addresses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vendorMasterId: uuid("vendor_master_id").notNull().references(() => vendorMasters.id, { onDelete: "cascade" }),
    label: text("label"),
    line1: text("line1"),
    line2: text("line2"),
    line3: text("line3"),
    line4: text("line4"),
    line5: text("line5"),
    city: text("city"),
    pinCode: text("pin_code"),
    country: text("country"),
    isPrimary: boolean("is_primary").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("vendor_addresses_vendor_idx").on(t.vendorMasterId)],
);

/** 0146 — a vendor's bank accounts. Every change is written to `vendor_bank_account_events`. */
export const vendorBankAccounts = pgTable(
  "vendor_bank_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vendorMasterId: uuid("vendor_master_id").notNull().references(() => vendorMasters.id, { onDelete: "cascade" }),
    accountName: text("account_name"),
    bankName: text("bank_name"),
    accountNo: text("account_no"),
    ifsc: text("ifsc"),
    branch: text("branch"),
    isPrimary: boolean("is_primary").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("vendor_bank_accounts_vendor_idx").on(t.vendorMasterId)],
);

/**
 * 0146 — every change to a vendor's bank accounts: who, when, the old value and the new one. Append-only. The vendor's
 * name is copied in so the history still reads after a vendor is deleted (`vendor_master_id` then becomes null).
 */
export const vendorBankAccountEvents = pgTable(
  "vendor_bank_account_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vendorMasterId: uuid("vendor_master_id").references(() => vendorMasters.id, { onDelete: "set null" }),
    vendorName: text("vendor_name").notNull(),
    bankAccountId: uuid("bank_account_id"),
    action: text("action").$type<"added" | "changed" | "removed">().notNull(),
    oldValue: jsonb("old_value").$type<Record<string, string | boolean | null> | null>(),
    newValue: jsonb("new_value").$type<Record<string, string | boolean | null> | null>(),
    source: text("source").$type<"edit" | "import" | "tally">().notNull().default("edit"),
    changedById: uuid("changed_by_id").references(() => employees.id, { onDelete: "set null" }),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("vendor_bank_account_events_vendor_idx").on(t.vendorMasterId, t.changedAt)],
);

/** 0146 — "Not a duplicate" marks on a group of vendors, as `customer_duplicate_reviews` is for customers. */
export const vendorDuplicateReviews = pgTable(
  "vendor_duplicate_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").$type<"gstin" | "name">().notNull(),
    groupKey: text("group_key").notNull(),
    memberIds: uuid("member_ids").array().notNull(),
    markedById: uuid("marked_by_id").references(() => employees.id, { onDelete: "set null" }),
    markedAt: timestamp("marked_at", { withTimezone: true }).notNull().defaultNow(),
    undoneById: uuid("undone_by_id").references(() => employees.id, { onDelete: "set null" }),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
  },
  (t) => [
    index("vendor_duplicate_reviews_open_idx")
      .on(t.kind, t.groupKey)
      .where(sql`${t.undoneAt} IS NULL`),
  ],
);

export const tallyDocuments = pgTable(
  "tally_documents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Type + financial year + document number (+ vendor on the purchase side). Unique: the duplicate guard. */
    identity: text("identity").notNull(),
    documentType: text("document_type").notNull(),
    documentNo: text("document_no").notNull(),
    documentNoKey: text("document_no_key").notNull(),
    documentDate: date("document_date").notNull(),
    financialYear: text("financial_year").notNull(),
    isHistorical: boolean("is_historical").notNull().default(false),
    partyName: text("party_name").notNull(),
    partyKey: text("party_key").notNull(),
    partyGstin: text("party_gstin"),
    customerMasterId: uuid("customer_master_id").references(() => customerMasters.id, { onDelete: "set null" }),
    vendorMasterId: uuid("vendor_master_id").references(() => vendorMasters.id, { onDelete: "set null" }),
    totalPaise: bigint("total_paise", { mode: "number" }).notNull(),
    taxablePaise: bigint("taxable_paise", { mode: "number" }),
    taxPaise: bigint("tax_paise", { mode: "number" }),
    refDocumentNo: text("ref_document_no"),
    refDocumentId: uuid("ref_document_id").references((): AnyPgColumn => tallyDocuments.id, { onDelete: "set null" }),
    paymentMode: text("payment_mode"),
    referenceNo: text("reference_no"),
    adjustmentType: text("adjustment_type"),
    dueDate: date("due_date"),
    narration: text("narration"),
    /** Item lines. The optional fields are written by the Sales Orders import (product match, unit, description, due date, source row). */
    lines: jsonb("lines")
      .notNull()
      .$type<{ item: string | null; quantity: number | null; ratePaise: number | null; amountPaise: number | null; uom?: string | null; description?: string | null; dueDate?: string | null; rowNo?: number; productId?: string | null; skuId?: string | null; productLabel?: string | null; discPct?: number | null; discountPaise?: number | null; mrpPaise?: number | null; allocations?: SoAllocation[]; gst?: SoGst; hsn?: SoHsn }[]>()
      .default([]),
    /** 0127 — Sales Orders: the order-level fields of Tally's Sales Order matrix (lib/tally/sales-order-catalogue). '{}' for other document types. */
    details: jsonb("details").notNull().$type<SalesOrderDetails | Record<string, never>>().default({}),
    importBatchId: uuid("import_batch_id").notNull().references(() => tallyImportBatches.id, { onDelete: "restrict" }),
    sourceRow: integer("source_row").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("tally_documents_identity_uq").on(t.identity),
    index("tally_documents_type_no_idx").on(t.documentType, t.documentNoKey),
    index("tally_documents_type_date_idx").on(t.documentType, t.documentDate),
    index("tally_documents_customer_idx").on(t.customerMasterId),
    index("tally_documents_vendor_idx").on(t.vendorMasterId),
    index("tally_documents_batch_idx").on(t.importBatchId),
    check("tally_documents_total_check", sql`${t.totalPaise} > 0`),
  ],
);

/**
 * 0129 — Sales Order pre-closures: the matrix's "Update" fields (Item Allocations - Pre-Close Quantity, Reason for
 * Pre-Close, Pre-Close Date), one row per pre-closure of one delivery of a stored order. Append-only and checked
 * against the stored order by triggers (see the migration); the order itself is never changed.
 */
export const salesOrderPreclosures = pgTable(
  "sales_order_preclosures",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id").notNull().references(() => tallyDocuments.id, { onDelete: "restrict" }),
    /** Counted from 1, as the order page shows them. */
    lineNo: integer("line_no").notNull(),
    allocationNo: integer("allocation_no").notNull(),
    item: text("item").notNull(),
    dueDate: date("due_date"),
    orderedQuantity: numeric("ordered_quantity", { precision: 20, scale: 6 }).notNull(),
    quantity: numeric("quantity", { precision: 20, scale: 6 }).notNull(),
    reason: text("reason"),
    precloseDate: date("preclose_date").notNull(),
    requestId: uuid("request_id").notNull(),
    recordedById: uuid("recorded_by_id").references(() => employees.id, { onDelete: "set null" }),
    recordedByName: text("recorded_by_name").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("sales_order_preclosures_request_uq").on(t.requestId), index("sales_order_preclosures_delivery_idx").on(t.documentId, t.lineNo, t.allocationNo, t.recordedAt)],
);

/** Balances at a date. Never a transaction, and never added to tally_documents totals. */
export const tallyOutstandingLines = pgTable(
  "tally_outstanding_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id").notNull().references(() => tallyImportBatches.id, { onDelete: "restrict" }),
    lineKey: text("line_key").notNull(),
    direction: text("direction").$type<"receivable" | "payable">().notNull(),
    asOfDate: date("as_of_date").notNull(),
    partyName: text("party_name").notNull(),
    partyKey: text("party_key").notNull(),
    customerMasterId: uuid("customer_master_id").references(() => customerMasters.id, { onDelete: "set null" }),
    vendorMasterId: uuid("vendor_master_id").references(() => vendorMasters.id, { onDelete: "set null" }),
    collectionCompanyId: uuid("collection_company_id").references(() => collectionMasterCompanies.id, { onDelete: "set null" }),
    billRef: text("bill_ref"),
    billDate: date("bill_date"),
    dueDate: date("due_date"),
    originalPaise: bigint("original_paise", { mode: "number" }),
    pendingPaise: bigint("pending_paise", { mode: "number" }).notNull(),
    narration: text("narration"),
    sourceRow: integer("source_row").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("tally_outstanding_lines_batch_key_uq").on(t.batchId, t.lineKey),
    index("tally_outstanding_lines_company_idx").on(t.collectionCompanyId),
    check("tally_outstanding_lines_direction_check", sql`${t.direction} IN ('receivable', 'payable')`),
  ],
);

/**
 * Collection closure episodes — the history behind Collection Logs (migration
 * 0119, prepared for review). One row per episode: closed when the approved
 * source confirmed the outstanding balance was exactly zero; reopened (never
 * deleted) when a later approved figure was positive again. At most one OPEN
 * episode per company. Nothing writes here yet: no outstanding-balance source
 * is approved, so Collection Logs only reads this table.
 */
export const collectionClosures = pgTable(
  "collection_closures",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => collectionMasterCompanies.id, { onDelete: "restrict" }),
    closedAt: timestamp("closed_at", { withTimezone: true }).notNull().defaultNow(),
    // 'collection_done' (Collection Done / Payment Done) arrives with migration 0144.
    closeReason: text("close_reason").$type<"outstanding_zero" | "collection_done">().notNull(),
    closeSourceKey: text("close_source_key").notNull(),
    closeSourceRef: text("close_source_ref"),
    // NULL only for a 'collection_done' closure (0144): outstanding is never worked out from Debit and Credit.
    finalOutstanding: numeric("final_outstanding", { precision: 16, scale: 2 }),
    finalDebit: numeric("final_debit", { precision: 16, scale: 2 }),
    finalCredit: numeric("final_credit", { precision: 16, scale: 2 }),
    asOfDate: date("as_of_date"),
    closedById: uuid("closed_by_id").references(() => employees.id, { onDelete: "set null" }),
    reopenedAt: timestamp("reopened_at", { withTimezone: true }),
    // 0144 also allows 'listed_in_upload'; the app writes only 'outstanding_positive' (a non-zero Debit or Credit).
    reopenReason: text("reopen_reason").$type<"outstanding_positive" | "listed_in_upload">(),
    reopenSourceRef: text("reopen_source_ref"),
    reopenedById: uuid("reopened_by_id").references(() => employees.id, { onDelete: "set null" }),
  },
  (t) => [
    uniqueIndex("collection_closures_one_open_uq").on(t.companyId).where(sql`${t.reopenedAt} IS NULL`),
    index("collection_closures_company_idx").on(t.companyId, t.closedAt.desc().nullsFirst()),
    index("collection_closures_closed_at_idx").on(t.closedAt.desc().nullsFirst()),
    // As 0119 + 0144 leave them.
    check("collection_closures_close_reason_check", sql`${t.closeReason} IN ('outstanding_zero', 'collection_done')`),
    check("collection_closures_source_key_check", sql`btrim(${t.closeSourceKey}) <> ''`),
    check(
      "collection_closures_zero_check",
      sql`(${t.closeReason} = 'outstanding_zero' AND ${t.finalOutstanding} IS NOT NULL AND ${t.finalOutstanding} = 0) OR (${t.closeReason} = 'collection_done' AND ${t.finalOutstanding} IS NULL)`,
    ),
    check("collection_closures_reopen_reason_check", sql`${t.reopenReason} IS NULL OR ${t.reopenReason} IN ('outstanding_positive', 'listed_in_upload')`),
    check(
      "collection_closures_reopen_check",
      sql`(${t.reopenedAt} IS NULL AND ${t.reopenReason} IS NULL AND ${t.reopenSourceRef} IS NULL AND ${t.reopenedById} IS NULL) OR (${t.reopenedAt} IS NOT NULL AND ${t.reopenReason} IS NOT NULL AND ${t.reopenedAt} >= ${t.closedAt})`,
    ),
  ],
);

export type CollectionClosure = typeof collectionClosures.$inferSelect;

export type LeaveRequest = typeof leaveRequests.$inferSelect;
export type NewLeaveRequest = typeof leaveRequests.$inferInsert;

export const compOffCredits = pgTable(
  "comp_off_credits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    earnedDate: date("earned_date").notNull(),
    redeemedDate: date("redeemed_date"),
    status: text("status")
      .$type<"open" | "redeemed">()
      .notNull()
      .default("open"),
    note: text("note"),
    createdById: uuid("created_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [index("comp_off_credits_employee_status_idx").on(t.employeeId, t.status)],
);

export type CompOffCredit = typeof compOffCredits.$inferSelect;
export type NewCompOffCredit = typeof compOffCredits.$inferInsert;
export type OutstandingEntry = typeof outstandingEntries.$inferSelect;
export type NewOutstandingEntry = typeof outstandingEntries.$inferInsert;
export type OutstandingFollowup = typeof outstandingFollowups.$inferSelect;
export type NewOutstandingFollowup = typeof outstandingFollowups.$inferInsert;

/**
 * Outstanding tracker v2 (native rebuild). Admin-managed rosters
 * (products / entities / payment modes) mirror the `clients` pattern; a
 * `contract` defines a payment schedule that is materialized into editable
 * `installment` rows; `collections` net oldest-first against balances.
 * `installments.contract_id` is intentionally nullable to allow ad-hoc
 * one-off receivables not tied to a contract.
 */
// ── Outstanding tracker v2 (native rebuild, migration 0055) ────────────────
export const outstandingProducts = pgTable(
  "outstanding_products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().unique(),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(100),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("outstanding_products_active_name_idx").on(t.isActive, t.name)],
);

export const outstandingEntitiesTbl = pgTable(
  "outstanding_entities",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().unique(),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(100),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("outstanding_entities_active_name_idx").on(t.isActive, t.name)],
);

export const outstandingPaymentModes = pgTable(
  "outstanding_payment_modes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().unique(),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(100),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("outstanding_payment_modes_active_name_idx").on(t.isActive, t.name)],
);

// iter-2: responsibles became their own roster (was a direct employees FK).
// The actual DB FK swap happens in a later SQL migration; this model points the
// Drizzle references at the new target.
export const outstandingResponsibles = pgTable(
  "outstanding_responsibles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull().unique(),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(100),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("outstanding_responsibles_active_name_idx").on(t.isActive, t.name)],
);

export const outstandingContracts = pgTable(
  "outstanding_contracts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientName: text("client_name").notNull(),
    contactPhone: text("contact_phone"),
    productId: uuid("product_id").references(() => outstandingProducts.id, { onDelete: "set null" }),
    entityId: uuid("entity_id").references(() => outstandingEntitiesTbl.id, { onDelete: "set null" }),
    responsibleId: uuid("responsible_id").references(() => outstandingResponsibles.id, { onDelete: "set null" }),
    expectedModeId: uuid("expected_mode_id").references(() => outstandingPaymentModes.id, { onDelete: "set null" }),
    cycle: text("cycle").$type<"subscription" | "monthly_bill" | "full_payment" | "partial_payment" | "slabs">().notNull(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    baseAmount: numeric("base_amount", { precision: 14, scale: 2 }).notNull(),
    gstRate: integer("gst_rate").notNull().default(0),
    startDate: date("start_date").notNull(),
    retainerStart: date("retainer_start"),
    retainerEnd: date("retainer_end"),
    billDate: integer("bill_date"),
    emiCount: integer("emi_count"),
    frequency: text("frequency"),
    periods: integer("periods"),
    endDate: date("end_date"),
    pdcReceived: boolean("pdc_received").notNull().default(false),
    comments: text("comments"),
    importBatchId: uuid("import_batch_id"),
    status: text("status")
      .$type<"active" | "closed" | "written_off">()
      .notNull()
      .default("active"),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("outstanding_contracts_client_idx").on(t.clientName),
    index("outstanding_contracts_status_idx").on(t.status),
  ],
);

export const outstandingInstallments = pgTable(
  "outstanding_installments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    contractId: uuid("contract_id").references(() => outstandingContracts.id, { onDelete: "cascade" }),
    periodIndex: integer("period_index"),
    dueDate: date("due_date").notNull(),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    isOverride: boolean("is_override").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("outstanding_installments_due_idx").on(t.dueDate),
    index("outstanding_installments_contract_idx").on(t.contractId, t.periodIndex),
  ],
);

export const outstandingCollections = pgTable(
  "outstanding_collections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clientName: text("client_name").notNull(),
    contractId: uuid("contract_id").references(() => outstandingContracts.id, { onDelete: "set null" }),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    paymentModeId: uuid("payment_mode_id").references(() => outstandingPaymentModes.id, { onDelete: "set null" }),
    responsibleId: uuid("responsible_id").references(() => outstandingResponsibles.id, { onDelete: "set null" }),
    collectedAt: date("collected_at").notNull(),
    comments: text("comments"),
    importBatchId: uuid("import_batch_id"),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("outstanding_collections_client_idx").on(t.clientName),
    index("outstanding_collections_date_idx").on(t.collectedAt),
  ],
);

export const outstandingAttachments = pgTable(
  "outstanding_attachments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerType: text("owner_type").$type<"contract" | "collection">().notNull(),
    ownerId: uuid("owner_id").notNull(),
    storagePath: text("storage_path").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type"),
    sizeBytes: integer("size_bytes"),
    uploadedById: uuid("uploaded_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("outstanding_attachments_owner_idx").on(t.ownerType, t.ownerId)],
);

export type OutstandingResponsible = typeof outstandingResponsibles.$inferSelect;
export type NewOutstandingResponsible = typeof outstandingResponsibles.$inferInsert;
export type OutstandingContract = typeof outstandingContracts.$inferSelect;
export type NewOutstandingContract = typeof outstandingContracts.$inferInsert;
export type OutstandingInstallment = typeof outstandingInstallments.$inferSelect;
export type NewOutstandingInstallment = typeof outstandingInstallments.$inferInsert;
export type OutstandingCollection = typeof outstandingCollections.$inferSelect;
export type NewOutstandingCollection = typeof outstandingCollections.$inferInsert;
export type OutstandingAttachment = typeof outstandingAttachments.$inferSelect;
export type NewOutstandingAttachment = typeof outstandingAttachments.$inferInsert;

// ── Salary module (migration 0062) ─────────────────────────────────────────
// Per-employee salary profiles, monthly salary runs, advances, policy and
// policy-consent records. Money is numeric(14,2) rupees (house style), read as
// strings. The designations/paying_entities rosters are declared above (near
// employees) so the employees FKs resolve.

export const salaryProfiles = pgTable("salary_profiles", {
  id: uuid("id").primaryKey().defaultRandom(),
  employeeId: uuid("employee_id")
    .notNull()
    .unique()
    .references(() => employees.id, { onDelete: "cascade" }),
  annualCtc: numeric("annual_ctc", { precision: 14, scale: 2 }).notNull().default("0"),
  tdsMonthly: numeric("tds_monthly", { precision: 14, scale: 2 }).notNull().default("0"),
  ptExempt: boolean("pt_exempt").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const salaryAdvances = pgTable(
  "salary_advances",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    advanceDate: date("advance_date").notNull(),
    fy: text("fy").notNull(),
    month: text("month").notNull(),
    amount: numeric("amount", { precision: 14, scale: 2 }).notNull(),
    note: text("note"),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("salary_advances_emp_month_idx").on(t.employeeId, t.month)],
);

export const salaryRuns = pgTable(
  "salary_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    fy: text("fy").notNull(),
    month: text("month").notNull(),
    annualCtc: numeric("annual_ctc", { precision: 14, scale: 2 }).notNull(),
    daysInMonth: integer("days_in_month").notNull(),
    payableDays: numeric("payable_days", { precision: 6, scale: 2 }).notNull(),
    lateMarks: integer("late_marks").notNull().default(0),
    lateDeductionDays: numeric("late_deduction_days", { precision: 6, scale: 2 })
      .notNull()
      .default("0"),
    gross: numeric("gross", { precision: 14, scale: 2 }).notNull(),
    pt: numeric("pt", { precision: 14, scale: 2 }).notNull().default("0"),
    tds: numeric("tds", { precision: 14, scale: 2 }).notNull().default("0"),
    advances: numeric("advances", { precision: 14, scale: 2 }).notNull().default("0"),
    pendingBalanceIn: numeric("pending_balance_in", { precision: 14, scale: 2 })
      .notNull()
      .default("0"),
    netPayable: numeric("net_payable", { precision: 14, scale: 2 }).notNull(),
    disbursed: boolean("disbursed").notNull().default(false),
    disbursedAmount: numeric("disbursed_amount", { precision: 14, scale: 2 }),
    approvedById: uuid("approved_by_id").references(() => employees.id, { onDelete: "set null" }),
    generatedById: uuid("generated_by_id").references(() => employees.id, { onDelete: "set null" }),
    source: text("source").notNull().default("generated"),
    importBatchId: uuid("import_batch_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("salary_runs_emp_month_uq").on(t.employeeId, t.month),
    index("salary_runs_month_idx").on(t.month),
    index("salary_runs_import_batch_idx").on(t.importBatchId),
  ],
);

/**
 * Salary slip template versions (migration 0143): how View slip and Download PDF lay a slip out
 * (lib/salary/slip-template.ts). Each save is a new numbered version; versions are never edited or deleted. A slip uses
 * the newest version in force when its run was generated, unless a later one was saved `applies_to_earlier`. Never a
 * figure: salary values always come from salary_runs.
 */
export const salarySlipTemplates = pgTable("salary_slip_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  versionNo: integer("version_no").notNull().unique(),
  settings: jsonb("settings").notNull(),
  appliesToEarlier: boolean("applies_to_earlier").notNull().default(false),
  createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
  createdByName: text("created_by_name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const salaryPolicies = pgTable("salary_policies", {
  id: uuid("id").primaryKey().defaultRandom(),
  version: text("version").notNull(),
  storagePath: text("storage_path").notNull(),
  uploadedById: uuid("uploaded_by_id").references(() => employees.id, { onDelete: "set null" }),
  isCurrent: boolean("is_current").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const salaryPolicyConsents = pgTable(
  "salary_policy_consents",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    policyVersion: text("policy_version").notNull(),
    signedAt: timestamp("signed_at", { withTimezone: true }).notNull().defaultNow(),
    signatureKind: text("signature_kind").notNull(),
    signaturePath: text("signature_path").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("salary_policy_consents_emp_version_uq").on(t.employeeId, t.policyVersion),
  ],
);

export type Designation = typeof designations.$inferSelect;
export type NewDesignation = typeof designations.$inferInsert;
export type PayingEntity = typeof payingEntities.$inferSelect;
export type NewPayingEntity = typeof payingEntities.$inferInsert;
export type SalaryProfile = typeof salaryProfiles.$inferSelect;
export type NewSalaryProfile = typeof salaryProfiles.$inferInsert;
export type SalaryAdvance = typeof salaryAdvances.$inferSelect;
export type NewSalaryAdvance = typeof salaryAdvances.$inferInsert;
export type SalaryRun = typeof salaryRuns.$inferSelect;
export type NewSalaryRun = typeof salaryRuns.$inferInsert;
export type SalaryPolicy = typeof salaryPolicies.$inferSelect;
export type NewSalaryPolicy = typeof salaryPolicies.$inferInsert;
export type SalaryPolicyConsent = typeof salaryPolicyConsents.$inferSelect;
export type NewSalaryPolicyConsent = typeof salaryPolicyConsents.$inferInsert;



/* ================================================================== */
/* Weekly Goals (Manan 2026-06) — per-week priority planner.           */
/* ================================================================== */

export const weeklyGoals = pgTable(
  "weekly_goals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    weekStart: date("week_start").notNull(),
    position: integer("position").notNull().default(1),
    client: text("client"),
    subject: text("subject"),
    priority: taskPriorityEnum("priority").notNull().default("imp_not_urgent"),
    incentive: boolean("incentive").notNull().default(false),
    incentiveAmount: integer("incentive_amount").notNull().default(0),
    kpi: boolean("kpi").notNull().default(false),
    targetDone: text("target_done"),
    pctDone: integer("pct_done").notNull().default(0),
    pctUpdatedById: uuid("pct_updated_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    pctUpdatedAt: timestamp("pct_updated_at", { withTimezone: true }),
    explanation: text("explanation"),
    linkUrl: text("link_url"),
    carriedFromId: uuid("carried_from_id"),
    createdById: uuid("created_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    updatedById: uuid("updated_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("weekly_goals_employee_week_idx").on(t.employeeId, t.weekStart),
    index("weekly_goals_week_idx").on(t.weekStart),
    index("weekly_goals_carried_from_idx").on(t.carriedFromId),
  ],
);

/* ================================================================== */
/* Index hub (Manan 2026-06) — the editable Ecosystem Index.           */
/* ================================================================== */

export const indexSections = pgTable(
  "index_sections",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    sortOrder: integer("sort_order").notNull().default(100),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("index_sections_order_idx").on(t.sortOrder)],
);

export const indexLinks = pgTable(
  "index_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    sectionId: uuid("section_id")
      .notNull()
      .references(() => indexSections.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    url: text("url").notNull(),
    sortOrder: integer("sort_order").notNull().default(100),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("index_links_section_idx").on(t.sectionId, t.sortOrder)],
);

export type WeeklyGoal = typeof weeklyGoals.$inferSelect;
export type NewWeeklyGoal = typeof weeklyGoals.$inferInsert;
export type IndexSection = typeof indexSections.$inferSelect;
export type NewIndexSection = typeof indexSections.$inferInsert;
export type IndexLink = typeof indexLinks.$inferSelect;
export type NewIndexLink = typeof indexLinks.$inferInsert;

/* ================================================================== */
/* Dynamic form modules (Manan 2026-06) — Reimbursements, Leave        */
/* Approval, Record Reference, Participant Breakthrough.               */
/* ================================================================== */

/**
 * One submission to any of the four modules. `fields` holds the employee's
 * answers; `adminFields` holds the manual fields an admin fills while
 * processing. `status` is the decision (pending → approved/rejected/granted).
 */
export const moduleSubmissions = pgTable(
  "module_submissions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    module: text("module").notNull(), // reimbursement | leave | reference | breakthrough
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    fields: jsonb("fields").notNull().$type<Record<string, string>>().default({}),
    adminFields: jsonb("admin_fields").notNull().$type<Record<string, string>>().default({}),
    status: text("status").notNull().default("pending"), // pending | approved | rejected
    decidedById: uuid("decided_by_id").references(() => employees.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    archived: boolean("archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("module_submissions_module_created_idx").on(t.module, t.createdAt),
    index("module_submissions_employee_idx").on(t.employeeId),
  ],
);

/**
 * Admin-saved overrides for a form's field list. `form_key` is e.g.
 * "module:reimbursement", "module:reimbursement:admin", or
 * "incentive:bss_conversion". When a row exists its `fields` replace the code
 * default; deleting the row restores the default.
 */
export const formConfigs = pgTable("form_configs", {
  formKey: text("form_key").primaryKey(),
  fields: jsonb("fields").notNull().$type<FormFieldDef[]>().default([]),
  updatedById: uuid("updated_by_id").references(() => employees.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Global, admin-extensible Product Name list shared by every product field. */
export const productOptions = pgTable(
  "product_options",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    label: text("label").notNull(),
    sortOrder: integer("sort_order").notNull().default(100),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("product_options_label_idx").on(t.label)],
);

export type ModuleSubmission = typeof moduleSubmissions.$inferSelect;
export type NewModuleSubmission = typeof moduleSubmissions.$inferInsert;
export type FormConfig = typeof formConfigs.$inferSelect;
export type NewFormConfig = typeof formConfigs.$inferInsert;
export type ProductOption = typeof productOptions.$inferSelect;
export type NewProductOption = typeof productOptions.$inferInsert;

// ════════════════════════════════════════════════════════════════════════════
// INCENTIVE TRACKER (Sales-BH rebuild) — commercial spine, activity, rule spine
// and append-only ledger. See docs/incentive-tracker/PLAN.md and lib/incentives/.
// Money is integer **paise** (bigint) to match the pure rule engine exactly;
// rates live in the rule_versions JSONB config. Authorization is app-layer
// (this repo has no RLS), mirroring the existing modules.
// ════════════════════════════════════════════════════════════════════════════

/** Commercial spine — customers. */
export const customers = pgTable(
  "customers",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    code: text("code"),
    acquisitionEmployeeId: uuid("acquisition_employee_id").references(() => employees.id, { onDelete: "set null" }),
    firstTransactionAt: timestamp("first_transaction_at", { withTimezone: true }),
    fyTurnoverPaise: bigint("fy_turnover_paise", { mode: "number" }).notNull().default(0),
    isNewCustomer: boolean("is_new_customer").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("customers_code_idx").on(t.code),
    index("customers_name_idx").on(t.name),
  ],
);

/** Commercial spine — sales orders, tagged with a rule-routing category code. */
export const salesOrders = pgTable(
  "sales_orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "cascade" }).notNull(),
    ownerId: uuid("owner_id").references(() => employees.id, { onDelete: "set null" }),
    orderValuePaise: bigint("order_value_paise", { mode: "number" }).notNull(),
    categoryCode: text("category_code").$type<"A" | "B" | "C" | "N" | "I" | "R" | "V">().notNull(),
    productRef: text("product_ref"),
    brandRef: text("brand_ref"),
    bookedAt: timestamp("booked_at", { withTimezone: true }).notNull(),
    confirmed: boolean("confirmed").notNull().default(true),
    confirmedById: uuid("confirmed_by_id").references(() => employees.id, { onDelete: "set null" }),
    confirmedAt: timestamp("confirmed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("sales_orders_customer_idx").on(t.customerId),
    index("sales_orders_owner_idx").on(t.ownerId),
    index("sales_orders_booked_idx").on(t.bookedAt),
    index("sales_orders_confirmed_idx").on(t.confirmed),
  ],
);

/** Commercial spine — invoices (drive slab collection + decay). */
export const invoices = pgTable(
  "invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderId: uuid("order_id").references(() => salesOrders.id, { onDelete: "cascade" }).notNull(),
    invoiceNo: text("invoice_no"),
    invoiceValuePaise: bigint("invoice_value_paise", { mode: "number" }).notNull(),
    invoiceDate: date("invoice_date").notNull(),
    agreedTermsDays: integer("agreed_terms_days").notNull().default(0),
    dueDate: date("due_date"),
    isFirstInvoiceForCustomer: boolean("is_first_invoice_for_customer").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("invoices_order_idx").on(t.orderId),
    index("invoices_date_idx").on(t.invoiceDate),
  ],
);

/** Commercial spine — receipts (collection events). */
export const receipts = pgTable(
  "receipts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceId: uuid("invoice_id").references(() => invoices.id, { onDelete: "cascade" }).notNull(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    receivedAt: date("received_at").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("receipts_invoice_idx").on(t.invoiceId)],
);

/** Activity spine — profiled lead batches (D.1). */
export const leadBatches = pgTable(
  "lead_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
    periodMonth: text("period_month").notNull(), // YYYY-MM
    leadCount: integer("lead_count").notNull().default(0),
    profiled: boolean("profiled").notNull().default(false),
    evidenceUrl: text("evidence_url"),
    reviewStatus: text("review_status").$type<"pending" | "approved" | "rejected">().notNull().default("pending"),
    reviewedById: uuid("reviewed_by_id").references(() => employees.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("lead_batches_emp_period_idx").on(t.employeeId, t.periodMonth)],
);

/** Activity spine — lead→enquiry conversions (D.2). */
export const leadConversions = pgTable(
  "lead_conversions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
    leadBatchId: uuid("lead_batch_id").references(() => leadBatches.id, { onDelete: "set null" }),
    periodMonth: text("period_month").notNull(),
    convertedCount: integer("converted_count").notNull().default(0),
    reviewStatus: text("review_status").$type<"pending" | "approved" | "rejected">().notNull().default("pending"),
    reviewedById: uuid("reviewed_by_id").references(() => employees.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("lead_conversions_emp_period_idx").on(t.employeeId, t.periodMonth)],
);

/** Activity spine — high-value client meetings (E.1, discretionary). */
export const clientMeetings = pgTable(
  "client_meetings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    periodMonth: text("period_month").notNull(),
    potentialBand: text("potential_band").$type<"low" | "medium" | "high">(),
    awardedPaise: bigint("awarded_paise", { mode: "number" }).notNull().default(0),
    justification: text("justification"),
    reviewStatus: text("review_status").$type<"pending" | "approved" | "rejected">().notNull().default("pending"),
    reviewedById: uuid("reviewed_by_id").references(() => employees.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("client_meetings_emp_period_idx").on(t.employeeId, t.periodMonth)],
);

/** Activity spine — reviews / testimonials (F.1–F.4). */
export const testimonials = pgTable(
  "testimonials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // 0137: kept (SET NULL) when the employee is deleted, with who it was (employee_name, filled on insert).
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    employeeName: text("employee_name"),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    periodMonth: text("period_month").notNull(),
    kind: text("kind").$type<"google_review" | "email" | "letterhead">().notNull(),
    wordCount: integer("word_count").notNull().default(0),
    starRating: integer("star_rating"),
    namesTeamMember: boolean("names_team_member").notNull().default(false),
    mentionedEmployeeIds: jsonb("mentioned_employee_ids").$type<string[]>().notNull().default([]),
    evidenceUrl: text("evidence_url"),
    reviewStatus: text("review_status").$type<"pending" | "approved" | "rejected">().notNull().default("pending"),
    reviewedById: uuid("reviewed_by_id").references(() => employees.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("testimonials_emp_period_idx").on(t.employeeId, t.periodMonth)],
);

/** Rule spine — schemes. */
export const incentiveSchemes = pgTable(
  "incentive_schemes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    scopeRole: text("scope_role"),
    effectiveFrom: date("effective_from"),
    effectiveTo: date("effective_to"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

/** Rule spine — immutable published rule versions (JSONB SchemeConfig snapshot). */
export const ruleVersions = pgTable(
  "rule_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    schemeId: uuid("scheme_id").references(() => incentiveSchemes.id, { onDelete: "cascade" }).notNull(),
    version: integer("version").notNull(),
    config: jsonb("config").notNull(),
    effectiveFrom: date("effective_from"),
    effectiveTo: date("effective_to"),
    publishedById: uuid("published_by_id").references(() => employees.id, { onDelete: "set null" }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("rule_versions_scheme_version_idx").on(t.schemeId, t.version)],
);

/** Rule spine — employee ↔ scheme assignments. */
export const schemeAssignments = pgTable(
  "scheme_assignments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
    schemeId: uuid("scheme_id").references(() => incentiveSchemes.id, { onDelete: "cascade" }).notNull(),
    effectiveFrom: date("effective_from"),
    effectiveTo: date("effective_to"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("scheme_assignments_employee_idx").on(t.employeeId)],
);

/** Ledger spine — periods (open → computing → review → locked → paid). */
export const incentivePeriods = pgTable(
  "incentive_periods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    month: text("month").notNull(), // YYYY-MM
    status: text("status").$type<"open" | "computing" | "review" | "locked" | "paid">().notNull().default("open"),
    lockedById: uuid("locked_by_id").references(() => employees.id, { onDelete: "set null" }),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("incentive_periods_month_idx").on(t.month)],
);

/** Ledger spine — append-only entries. Balance = SUM(amount_paise). */
export const incentiveLedger = pgTable(
  "incentive_ledger",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
    periodId: uuid("period_id").references(() => incentivePeriods.id, { onDelete: "cascade" }).notNull(),
    ruleLineCode: text("rule_line_code").notNull(),
    category: text("category").notNull(),
    ruleVersionId: uuid("rule_version_id").references(() => ruleVersions.id, { onDelete: "set null" }),
    entryType: text("entry_type")
      .$type<"accrual" | "decay" | "clawback" | "discretionary" | "reversal" | "adjustment">()
      .notNull(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    sourceEventType: text("source_event_type"),
    sourceEventId: text("source_event_id"),
    sourceRef: text("source_ref"),
    explanation: text("explanation"),
    computedAt: timestamp("computed_at", { withTimezone: true }),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("incentive_ledger_emp_period_idx").on(t.employeeId, t.periodId),
    index("incentive_ledger_period_idx").on(t.periodId),
    uniqueIndex("incentive_ledger_idem_idx").on(t.periodId, t.employeeId, t.ruleLineCode, t.sourceRef, t.entryType),
  ],
);

/** Ledger spine — payout runs (period → payroll handoff). */
export const payoutRuns = pgTable(
  "payout_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    periodId: uuid("period_id").references(() => incentivePeriods.id, { onDelete: "cascade" }).notNull(),
    totalPaise: bigint("total_paise", { mode: "number" }).notNull().default(0),
    exportRef: text("export_ref"),
    pushedToPayrollAt: timestamp("pushed_to_payroll_at", { withTimezone: true }),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("payout_runs_period_idx").on(t.periodId)],
);

/** Ledger spine — disputes / queries against a ledger row. */
export const incentiveDisputes = pgTable(
  "incentive_disputes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ledgerId: uuid("ledger_id").references(() => incentiveLedger.id, { onDelete: "cascade" }).notNull(),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }).notNull(),
    message: text("message").notNull(),
    status: text("status").$type<"open" | "resolved">().notNull().default("open"),
    resolution: text("resolution"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("incentive_disputes_ledger_idx").on(t.ledgerId)],
);

export type Customer = typeof customers.$inferSelect;
export type NewCustomer = typeof customers.$inferInsert;
export type SalesOrder = typeof salesOrders.$inferSelect;
export type NewSalesOrder = typeof salesOrders.$inferInsert;
export type Invoice = typeof invoices.$inferSelect;
export type NewInvoice = typeof invoices.$inferInsert;
export type Receipt = typeof receipts.$inferSelect;
export type NewReceipt = typeof receipts.$inferInsert;
export type LeadBatch = typeof leadBatches.$inferSelect;
export type NewLeadBatch = typeof leadBatches.$inferInsert;
export type LeadConversion = typeof leadConversions.$inferSelect;
export type NewLeadConversion = typeof leadConversions.$inferInsert;
export type ClientMeeting = typeof clientMeetings.$inferSelect;
export type NewClientMeeting = typeof clientMeetings.$inferInsert;
export type Testimonial = typeof testimonials.$inferSelect;
export type NewTestimonial = typeof testimonials.$inferInsert;
export type IncentiveScheme = typeof incentiveSchemes.$inferSelect;
export type NewIncentiveScheme = typeof incentiveSchemes.$inferInsert;
export type RuleVersion = typeof ruleVersions.$inferSelect;
export type NewRuleVersion = typeof ruleVersions.$inferInsert;
export type SchemeAssignment = typeof schemeAssignments.$inferSelect;
export type NewSchemeAssignment = typeof schemeAssignments.$inferInsert;
export type IncentivePeriod = typeof incentivePeriods.$inferSelect;
export type NewIncentivePeriod = typeof incentivePeriods.$inferInsert;
export type IncentiveLedgerRow = typeof incentiveLedger.$inferSelect;
export type NewIncentiveLedgerRow = typeof incentiveLedger.$inferInsert;
export type PayoutRun = typeof payoutRuns.$inferSelect;
export type NewPayoutRun = typeof payoutRuns.$inferInsert;
export type IncentiveDispute = typeof incentiveDisputes.$inferSelect;
export type NewIncentiveDispute = typeof incentiveDisputes.$inferInsert;

/** Append-only audit of every incentive action (who did what, when). */
export const incentiveAudit = pgTable(
  "incentive_audit",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    actorId: uuid("actor_id").references(() => employees.id, { onDelete: "set null" }),
    action: text("action").notNull(),        // logged_sale · edited_sale · deleted_sale · recorded_payment · approved · rejected · locked · paid · published_scheme · recomputed
    entityType: text("entity_type").notNull(), // invoice · order · receipt · submission · period · scheme
    entityId: text("entity_id"),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }), // affected/owning employee
    detail: jsonb("detail").$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("incentive_audit_entity_idx").on(t.entityType, t.entityId),
    index("incentive_audit_employee_idx").on(t.employeeId, t.createdAt),
  ],
);

export type IncentiveAudit = typeof incentiveAudit.$inferSelect;
export type NewIncentiveAudit = typeof incentiveAudit.$inferInsert;

/* ── 0131 — Incentive Rules configuration (Admin & Master Setup → Incentive Rules) ───────────────────────────────
 * Separate from the live tracker's incentive_schemes / rule_versions on purpose (see the migration): nothing that
 * exists reads these tables. The database enforces the workflow's invariants (status transitions, immutability of
 * published versions, maker-checker, no overlapping published dates, append-only history) with triggers. */

export const incentivePrograms = pgTable(
  "incentive_programs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    isActive: boolean("is_active").notNull().default(true),
    rowVersion: integer("row_version").notNull().default(1),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedById: uuid("updated_by_id").references(() => employees.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("incentive_programs_code_uq").on(t.code)],
);

export const incentiveConfigVersions = pgTable(
  "incentive_config_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programId: uuid("program_id").notNull().references(() => incentivePrograms.id, { onDelete: "restrict" }),
    categoryCode: text("category_code").notNull(),
    versionNo: integer("version_no").notNull(),
    status: text("status").notNull().default("draft").$type<"draft" | "submitted" | "approved" | "rejected" | "published" | "discarded">(),
    effectiveFrom: date("effective_from"),
    effectiveTo: date("effective_to"),
    changeNote: text("change_note"),
    rejectionReason: text("rejection_reason"),
    rowVersion: integer("row_version").notNull().default(1),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedById: uuid("updated_by_id").references(() => employees.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    submittedById: uuid("submitted_by_id").references(() => employees.id, { onDelete: "set null" }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    approvedById: uuid("approved_by_id").references(() => employees.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    rejectedById: uuid("rejected_by_id").references(() => employees.id, { onDelete: "set null" }),
    rejectedAt: timestamp("rejected_at", { withTimezone: true }),
    publishedById: uuid("published_by_id").references(() => employees.id, { onDelete: "set null" }),
    publishedAt: timestamp("published_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("incentive_config_versions_no_uq").on(t.programId, t.categoryCode, t.versionNo),
    index("incentive_config_versions_effective_idx").on(t.programId, t.categoryCode, t.status, t.effectiveFrom),
  ],
);

export const incentiveConfigSettings = pgTable(
  "incentive_config_settings",
  {
    versionId: uuid("version_id").notNull().references(() => incentiveConfigVersions.id, { onDelete: "restrict" }),
    settingKey: text("setting_key").notNull(),
    value: jsonb("value").notNull().$type<string | number | string[]>(),
  },
  (t) => [primaryKey({ columns: [t.versionId, t.settingKey] })],
);

export const incentiveConfigSlabs = pgTable(
  "incentive_config_slabs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    versionId: uuid("version_id").notNull().references(() => incentiveConfigVersions.id, { onDelete: "restrict" }),
    position: integer("position").notNull(),
    lineCode: text("line_code").notNull(),
    label: text("label").notNull(),
    fromPaise: bigint("from_paise", { mode: "number" }).notNull(),
    toPaise: bigint("to_paise", { mode: "number" }).notNull(),
    valueType: text("value_type").notNull().$type<"percent" | "fixed">(),
    ratePpm: integer("rate_ppm"),
    fixedPaise: bigint("fixed_paise", { mode: "number" }),
    capPaise: bigint("cap_paise", { mode: "number" }),
  },
  (t) => [uniqueIndex("incentive_config_slabs_position_uq").on(t.versionId, t.position)],
);

export const incentiveConfigDelaySteps = pgTable(
  "incentive_config_delay_steps",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    versionId: uuid("version_id").notNull().references(() => incentiveConfigVersions.id, { onDelete: "restrict" }),
    position: integer("position").notNull(),
    fromDays: integer("from_days").notNull(),
    toDays: integer("to_days"),
    multiplierPpm: integer("multiplier_ppm").notNull(),
  },
  (t) => [uniqueIndex("incentive_config_delay_steps_position_uq").on(t.versionId, t.position)],
);

export const incentiveConfigEligibility = pgTable(
  "incentive_config_eligibility",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    versionId: uuid("version_id").notNull().references(() => incentiveConfigVersions.id, { onDelete: "restrict" }),
    position: integer("position").notNull(),
    subjectType: text("subject_type").notNull().$type<"employee" | "department" | "role">(),
    /** No foreign key on purpose: a published version never changes (see migration 0131). */
    subjectId: uuid("subject_id"),
    role: text("role"),
    subjectLabel: text("subject_label").notNull(),
    mode: text("mode").notNull().$type<"include" | "exclude">(),
    effectiveFrom: date("effective_from").notNull(),
    effectiveTo: date("effective_to"),
  },
  (t) => [uniqueIndex("incentive_config_eligibility_position_uq").on(t.versionId, t.position)],
);

export const incentiveConfigHistory = pgTable(
  "incentive_config_history",
  {
    eventNo: bigint("event_no", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    programId: uuid("program_id").notNull().references(() => incentivePrograms.id, { onDelete: "restrict" }),
    versionId: uuid("version_id").references(() => incentiveConfigVersions.id, { onDelete: "restrict" }),
    action: text("action").notNull(),
    before: jsonb("before"),
    after: jsonb("after"),
    note: text("note"),
    actorId: uuid("actor_id").references(() => employees.id, { onDelete: "set null" }),
    actorName: text("actor_name"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("incentive_config_history_version_idx").on(t.versionId, t.eventNo),
    index("incentive_config_history_program_idx").on(t.programId, t.eventNo),
  ],
);

/* ── 0132 — Incentive calculation, Category A (Stage 4) ───────────────────────────────────────────────────────────
 * Calculated from Forms (tally_documents) and the published 0131 configuration; separate from the live tracker's
 * incentive_periods / incentive_ledger / payout_runs, which nothing here reads or writes. Runs, results, credits and
 * adjustments are append-only; a period's status and adopted run are guarded by a trigger (see the migration). */

export const incentiveCalcRuns = pgTable(
  "incentive_calc_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programId: uuid("program_id").notNull().references(() => incentivePrograms.id, { onDelete: "restrict" }),
    categoryCode: text("category_code").notNull(),
    month: date("month").notNull(),
    asOf: date("as_of").notNull(),
    configVersionId: uuid("config_version_id").references(() => incentiveConfigVersions.id, { onDelete: "restrict" }),
    configVersionNo: integer("config_version_no"),
    engineVersion: text("engine_version").notNull(),
    status: text("status").notNull().$type<"computed" | "blocked">(),
    adopted: boolean("adopted").notNull(),
    outcome: text("outcome").notNull(),
    inputsHash: text("inputs_hash").notNull(),
    resultHash: text("result_hash").notNull(),
    inputs: jsonb("inputs").notNull(),
    result: jsonb("result").notNull(),
    computedById: uuid("computed_by_id").references(() => employees.id, { onDelete: "set null" }),
    computedByName: text("computed_by_name").notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("incentive_calc_runs_period_idx").on(t.programId, t.categoryCode, t.month, t.computedAt)],
);

export const incentiveCalcPeriods = pgTable(
  "incentive_calc_periods",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programId: uuid("program_id").notNull().references(() => incentivePrograms.id, { onDelete: "restrict" }),
    categoryCode: text("category_code").notNull(),
    month: date("month").notNull(),
    status: text("status").notNull().default("open").$type<"open" | "locked" | "submitted" | "approved" | "paid">(),
    currentRunId: uuid("current_run_id").references(() => incentiveCalcRuns.id, { onDelete: "restrict" }),
    /** 0133 — submission for approval, release and payout reference. */
    submissionNo: integer("submission_no").notNull().default(0),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    submittedById: uuid("submitted_by_id").references(() => employees.id, { onDelete: "set null" }),
    approvalsRequired: integer("approvals_required"),
    releaseOn: date("release_on"),
    payoutReference: text("payout_reference"),
    rowVersion: integer("row_version").notNull().default(1),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    lockedById: uuid("locked_by_id").references(() => employees.id, { onDelete: "set null" }),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    approvedById: uuid("approved_by_id").references(() => employees.id, { onDelete: "set null" }),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    paidById: uuid("paid_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("incentive_calc_periods_month_uq").on(t.programId, t.categoryCode, t.month)],
);

export const incentiveCalcResults = pgTable(
  "incentive_calc_results",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id").notNull().references(() => incentiveCalcRuns.id, { onDelete: "restrict" }),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    employeeName: text("employee_name").notNull(),
    salesPaise: bigint("sales_paise", { mode: "number" }).notNull(),
    qualified: boolean("qualified").notNull(),
    poolExact: text("pool_exact").notNull(),
    earnedExact: text("earned_exact").notNull(),
    payableExact: text("payable_exact").notNull(),
    earnedPaise: bigint("earned_paise", { mode: "number" }).notNull(),
    payablePaise: bigint("payable_paise", { mode: "number" }).notNull(),
    pendingPaise: bigint("pending_paise", { mode: "number" }).notNull(),
    projectedPaise: bigint("projected_paise", { mode: "number" }).notNull(),
    explanation: jsonb("explanation").notNull().$type<string[]>(),
  },
  (t) => [uniqueIndex("incentive_calc_results_employee_uq").on(t.runId, t.employeeId)],
);

export const incentiveCalcOrderCredits = pgTable(
  "incentive_calc_order_credits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id").notNull().references(() => incentiveCalcRuns.id, { onDelete: "restrict" }),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    documentId: uuid("document_id").references(() => tallyDocuments.id, { onDelete: "set null" }),
    documentType: text("document_type").notNull(),
    documentNo: text("document_no").notNull(),
    sharePpm: integer("share_ppm").notNull(),
    valuePaise: bigint("value_paise", { mode: "number" }).notNull(),
    collectiblePaise: bigint("collectible_paise", { mode: "number" }).notNull(),
    collectedPaise: bigint("collected_paise", { mode: "number" }).notNull(),
    fullyCollected: boolean("fully_collected").notNull(),
    takesShare: boolean("takes_share").notNull(),
    allocatedExact: text("allocated_exact").notNull(),
    earnedExact: text("earned_exact").notNull(),
    payableExact: text("payable_exact").notNull(),
    explanation: jsonb("explanation").notNull().$type<string[]>(),
  },
  (t) => [uniqueIndex("incentive_calc_order_credits_uq").on(t.runId, t.employeeId, t.documentId)],
);

export const incentiveCalcReceiptCredits = pgTable(
  "incentive_calc_receipt_credits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id").notNull().references(() => incentiveCalcRuns.id, { onDelete: "restrict" }),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    receiptDocumentId: uuid("receipt_document_id").references(() => tallyDocuments.id, { onDelete: "set null" }),
    invoiceDocumentId: uuid("invoice_document_id").references(() => tallyDocuments.id, { onDelete: "set null" }),
    unitDocumentId: uuid("unit_document_id").references(() => tallyDocuments.id, { onDelete: "set null" }),
    receiptNo: text("receipt_no").notNull(),
    receiptDate: date("receipt_date").notNull(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    referenceDate: date("reference_date"),
    delayDays: integer("delay_days"),
    multiplierPpm: integer("multiplier_ppm"),
    earnedExact: text("earned_exact").notNull(),
    status: text("status").notNull(),
    note: text("note").notNull(),
  },
  // The migration's unique index (one credited part per receipt, invoice and salesperson per run) is partial and
  // NULLS NOT DISTINCT; only the plain index is declared here.
  (t) => [index("incentive_calc_receipt_credits_run_idx").on(t.runId, t.employeeId)],
);

export const incentiveCalcAdjustments = pgTable(
  "incentive_calc_adjustments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programId: uuid("program_id").notNull().references(() => incentivePrograms.id, { onDelete: "restrict" }),
    categoryCode: text("category_code").notNull(),
    fromMonth: date("from_month").notNull(),
    toMonth: date("to_month"),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    employeeName: text("employee_name").notNull(),
    kind: text("kind").notNull().$type<"recalc-difference" | "negative-carry" | "write-off" | "salary-recovery" | "recovery-write-off">(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    monthsLeft: integer("months_left"),
    sourceRunId: uuid("source_run_id").notNull().references(() => incentiveCalcRuns.id, { onDelete: "restrict" }),
    note: text("note").notNull(),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("incentive_calc_adjustments_to_idx").on(t.programId, t.categoryCode, t.toMonth)],
);

export const incentiveCalcAttributions = pgTable(
  "incentive_calc_attributions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id").notNull().references(() => tallyDocuments.id, { onDelete: "restrict" }),
    employeeId: uuid("employee_id").notNull().references(() => employees.id, { onDelete: "restrict" }),
    sharePpm: integer("share_ppm").notNull(),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    /** 0133 — a row is never edited: a correction retires it (who, when, why) and records a new one. */
    note: text("note"),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    retiredById: uuid("retired_by_id").references(() => employees.id, { onDelete: "set null" }),
    retiredReason: text("retired_reason"),
  },
  // 0133: one ACTIVE row per order and salesperson (a partial unique index in the migration).
  (t) => [index("incentive_calc_attributions_document_idx").on(t.documentId)],
);

export const incentiveCalcRepHistory = pgTable(
  "incentive_calc_rep_history",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerMasterId: uuid("customer_master_id").notNull().references(() => customerMasters.id, { onDelete: "restrict" }),
    employeeId: uuid("employee_id").notNull().references(() => employees.id, { onDelete: "restrict" }),
    effectiveFrom: date("effective_from").notNull(),
    effectiveTo: date("effective_to"),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    note: text("note"),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    retiredById: uuid("retired_by_id").references(() => employees.id, { onDelete: "set null" }),
    retiredReason: text("retired_reason"),
  },
  (t) => [index("incentive_calc_rep_history_customer_idx").on(t.customerMasterId, t.effectiveFrom)],
);

export const incentiveCalcReceiptEvents = pgTable(
  "incentive_calc_receipt_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id").notNull().references(() => tallyDocuments.id, { onDelete: "restrict" }),
    kind: text("kind").notNull().$type<"refund" | "bounced" | "reversed" | "allocation" | "salesReturn" | "hold">(),
    invoiceDocumentId: uuid("invoice_document_id").references(() => tallyDocuments.id, { onDelete: "restrict" }),
    amountPaise: bigint("amount_paise", { mode: "number" }),
    eventDate: date("event_date").notNull(),
    note: text("note"),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    retiredById: uuid("retired_by_id").references(() => employees.id, { onDelete: "set null" }),
    retiredReason: text("retired_reason"),
  },
  (t) => [index("incentive_calc_receipt_events_document_idx").on(t.documentId)],
);

/* ── 0133 — input history, approvals and payout records (Category A) ── */

export const incentiveCalcInputHistory = pgTable(
  "incentive_calc_input_history",
  {
    eventNo: bigint("event_no", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
    entity: text("entity").notNull().$type<"attribution" | "rep-history" | "receipt-event" | "b-override" | "c-review" | "f-decision" | "f-writeoff">(),
    entityId: uuid("entity_id").notNull(),
    action: text("action").notNull().$type<"record" | "retire">(),
    before: jsonb("before"),
    after: jsonb("after"),
    note: text("note"),
    actorId: uuid("actor_id").references(() => employees.id, { onDelete: "set null" }),
    actorName: text("actor_name").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("incentive_calc_input_history_entity_idx").on(t.entity, t.entityId, t.eventNo)],
);

export const incentiveCalcApprovals = pgTable(
  "incentive_calc_approvals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    periodId: uuid("period_id").notNull().references(() => incentiveCalcPeriods.id, { onDelete: "restrict" }),
    runId: uuid("run_id").notNull().references(() => incentiveCalcRuns.id, { onDelete: "restrict" }),
    submissionNo: integer("submission_no").notNull(),
    stepNo: integer("step_no").notNull(),
    decision: text("decision").notNull().$type<"approve" | "reject">(),
    reason: text("reason"),
    actorId: uuid("actor_id").references(() => employees.id, { onDelete: "set null" }),
    actorName: text("actor_name").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("incentive_calc_approvals_step_uq").on(t.periodId, t.submissionNo, t.stepNo)],
);

export const incentiveCalcPayouts = pgTable(
  "incentive_calc_payouts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    periodId: uuid("period_id").notNull().references(() => incentiveCalcPeriods.id, { onDelete: "restrict" }),
    runId: uuid("run_id").notNull().references(() => incentiveCalcRuns.id, { onDelete: "restrict" }),
    reference: text("reference").notNull(),
    releaseOn: date("release_on").notNull(),
    paidOn: date("paid_on").notNull(),
    totalPaise: bigint("total_paise", { mode: "number" }).notNull(),
    note: text("note"),
    recordedById: uuid("recorded_by_id").references(() => employees.id, { onDelete: "set null" }),
    recordedByName: text("recorded_by_name").notNull(),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("incentive_calc_payouts_period_uq").on(t.periodId)],
);

export const incentiveCalcPayoutLines = pgTable(
  "incentive_calc_payout_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    payoutId: uuid("payout_id").notNull().references(() => incentiveCalcPayouts.id, { onDelete: "restrict" }),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    employeeName: text("employee_name").notNull(),
    payablePaise: bigint("payable_paise", { mode: "number" }).notNull(),
    adjustmentsPaise: bigint("adjustments_paise", { mode: "number" }).notNull(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
  },
  (t) => [uniqueIndex("incentive_calc_payout_lines_uq").on(t.payoutId, t.employeeId)],
);

/* ── 0135 — Categories C–G: each credited item, per run ── */

export const incentiveCalcItems = pgTable(
  "incentive_calc_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id").notNull().references(() => incentiveCalcRuns.id, { onDelete: "restrict" }),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    lineCode: text("line_code").notNull(),
    sourceType: text("source_type").notNull(),
    sourceId: text("source_id").notNull(),
    label: text("label").notNull(),
    sharePpm: integer("share_ppm").notNull(),
    baseExact: text("base_exact").notNull(),
    earnedExact: text("earned_exact").notNull(),
    payableExact: text("payable_exact").notNull(),
    multiplierPpm: integer("multiplier_ppm"),
    status: text("status").notNull().$type<"credited" | "pending">(),
    explanation: jsonb("explanation").notNull().$type<string[]>(),
  },
  (t) => [index("incentive_calc_items_run_idx").on(t.runId, t.employeeId)],
);

/* ── 0134 — Category B: manual qualification decisions and per-run qualification evidence ── */

export const incentiveCalcBOverrides = pgTable(
  "incentive_calc_b_overrides",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    orderDocumentId: uuid("order_document_id").notNull().references(() => tallyDocuments.id, { onDelete: "restrict" }),
    decision: text("decision").notNull().$type<"qualify" | "exclude">(),
    reason: text("reason").notNull(),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    retiredById: uuid("retired_by_id").references(() => employees.id, { onDelete: "set null" }),
    retiredReason: text("retired_reason"),
  },
  (t) => [index("incentive_calc_b_overrides_order_idx").on(t.orderDocumentId, t.createdAt)],
);

/* ── 0140 (NOT APPLIED) — Category B: a review decision on an invoice with no Sales Order ── */

export const incentiveCalcBInvoiceReviews = pgTable(
  "incentive_calc_b_invoice_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    invoiceDocumentId: uuid("invoice_document_id").notNull().references(() => tallyDocuments.id, { onDelete: "restrict" }),
    decision: text("decision").notNull().$type<"not-category-b">(),
    reason: text("reason").notNull(),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    retiredById: uuid("retired_by_id").references(() => employees.id, { onDelete: "set null" }),
    retiredReason: text("retired_reason"),
  },
  (t) => [index("incentive_calc_b_invoice_reviews_invoice_idx").on(t.invoiceDocumentId, t.createdAt)],
);

/* ── 0136 — Category C: decisions on unmatched records (link or exclude; never qualify) ── */

export const incentiveCalcCReviews = pgTable(
  "incentive_calc_c_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id").notNull().references(() => tallyDocuments.id, { onDelete: "restrict" }),
    caseKind: text("case_kind").notNull().$type<"order-customer" | "invoice-order" | "credit-note-invoice" | "return-credit-note" | "receipt-customer">(),
    decision: text("decision").notNull().$type<"link" | "exclude">(),
    targetId: uuid("target_id"),
    reason: text("reason").notNull(),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    retiredById: uuid("retired_by_id").references(() => employees.id, { onDelete: "set null" }),
    retiredReason: text("retired_reason"),
  },
  (t) => [index("incentive_calc_c_reviews_document_idx").on(t.documentId, t.createdAt)],
);

/* ── 0136 — below-minimum carry-forward ledger (append-only) ── */

export const incentiveCalcCarry = pgTable(
  "incentive_calc_carry",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    programId: uuid("program_id").notNull().references(() => incentivePrograms.id, { onDelete: "restrict" }),
    categoryCode: text("category_code").notNull(),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    employeeName: text("employee_name").notNull(),
    month: date("month").notNull(),
    kind: text("kind").notNull().$type<"held" | "released" | "offset" | "expired" | "written-off">(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    lotId: uuid("lot_id"),
    periodId: uuid("period_id").references(() => incentiveCalcPeriods.id, { onDelete: "restrict" }),
    runId: uuid("run_id").references(() => incentiveCalcRuns.id, { onDelete: "restrict" }),
    reason: text("reason"),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("incentive_calc_carry_employee_idx").on(t.programId, t.categoryCode, t.employeeId, t.month)],
);

/* ── 0141 (NOT APPLIED) — a two-person write-off of a carried-forward balance (append-only) ── */

export const incentiveCalcCarryWriteoffs = pgTable(
  "incentive_calc_carry_writeoffs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").notNull().$type<"request" | "approve" | "refuse">(),
    requestId: uuid("request_id"),
    lotId: uuid("lot_id").notNull().references(() => incentiveCalcCarry.id, { onDelete: "restrict" }),
    resultCarryId: uuid("result_carry_id").references(() => incentiveCalcCarry.id, { onDelete: "restrict" }),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    employeeName: text("employee_name").notNull(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    reason: text("reason").notNull(),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("incentive_calc_carry_writeoffs_lot_idx").on(t.lotId, t.createdAt)],
);

/**
 * Category A (migration 0142): an authorised person's acknowledgment, with its reason, of something the calculation HELD
 * (a receipt, an order credited to nobody, a credit note with no invoice link or no amount, a pre-closure that can't be
 * valued, links not fully followed). It never changes a calculation: it records that the item was reviewed and stays as
 * calculated, so the month can be submitted, approved and paid. Retire-only; one active acknowledgment per document and
 * kind of hold. Whoever recorded or retired one on a month's held item never approves that month (0142).
 */
export const incentiveCalcAReviews = pgTable(
  "incentive_calc_a_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    documentId: uuid("document_id").notNull().references(() => tallyDocuments.id, { onDelete: "restrict" }),
    holdCode: text("hold_code").notNull().$type<"receipt" | "unassigned" | "credit-note-unlinked" | "credit-note-no-amount" | "preclosure-incomplete" | "reference-chain">(),
    decision: text("decision").notNull().$type<"acknowledged">(),
    reason: text("reason").notNull(),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    retiredAt: timestamp("retired_at", { withTimezone: true }),
    retiredById: uuid("retired_by_id").references(() => employees.id, { onDelete: "set null" }),
    retiredReason: text("retired_reason"),
  },
  (t) => [index("incentive_calc_a_reviews_document_idx").on(t.documentId, t.createdAt)],
);

/**
 * Category A (migration 0142): a two-person decision on a negative balance the configuration writes off or recovers
 * from salary when the month is locked — requested (the amount, the run and the reason) and then approved or refused by
 * a SECOND person. The lock records the write-off or salary recovery only with an approval for exactly that run,
 * salesperson, outcome and amount (the database refuses it otherwise). Append-only.
 */
export const incentiveCalcNegativeDecisions = pgTable(
  "incentive_calc_negative_decisions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").notNull().$type<"request" | "approve" | "refuse">(),
    requestId: uuid("request_id"),
    periodId: uuid("period_id").notNull().references(() => incentiveCalcPeriods.id, { onDelete: "restrict" }),
    runId: uuid("run_id").notNull().references(() => incentiveCalcRuns.id, { onDelete: "restrict" }),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    employeeName: text("employee_name").notNull(),
    outcome: text("outcome").notNull().$type<"write-off" | "salary-recovery">(),
    amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
    reason: text("reason").notNull(),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("incentive_calc_negative_decisions_period_idx").on(t.periodId, t.createdAt)],
);

/* ── 0136 — a voided (abandoned, unpaid) month (append-only) ── */

/* ── 0137 — Category F: Google reviews (registry, submissions, decisions, write-offs) ── */

export const incentiveFReviews = pgTable("incentive_f_reviews", {
  id: uuid("id").primaryKey().defaultRandom(),
  googleReviewId: text("google_review_id"),
  urlKey: text("url_key"),
  firstUrl: text("first_url").notNull(),
  placeId: text("place_id"),
  source: text("source").notNull().$type<"manual" | "api">().default("manual"),
  createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
  createdByName: text("created_by_name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const incentiveFSubmissions = pgTable("incentive_f_submissions", {
  id: uuid("id").primaryKey().defaultRandom(),
  testimonialId: uuid("testimonial_id").references(() => testimonials.id, { onDelete: "set null" }),
  reviewId: uuid("review_id").references(() => incentiveFReviews.id, { onDelete: "restrict" }),
  linkState: text("link_state").notNull().$type<"new" | "duplicate" | "unresolved">(),
  submittedById: uuid("submitted_by_id").references(() => employees.id, { onDelete: "set null" }),
  submittedByName: text("submitted_by_name").notNull(),
  submittedUrl: text("submitted_url").notNull(),
  urlKey: text("url_key"),
  googleReviewId: text("google_review_id"),
  screenshotUrl: text("screenshot_url"),
  /** 0138: the claimed testimonial type; the rating only for a Google review. */
  claimedKind: text("claimed_kind").notNull().$type<FTestimonialKind>().default("google_review"),
  claimedRating: smallint("claimed_rating"),
  claimedPublishedOn: date("claimed_published_on").notNull(),
  claimedText: text("claimed_text"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Category F's testimonial types (0138): F.1 Google review, F.2 testimonial on email, F.3 on the customer's letterhead. */
export type FTestimonialKind = "google_review" | "email" | "letterhead";

export type FDecisionKind = "verify" | "reject" | "needs-review" | "link" | "attribute" | "invalidate-request" | "invalidate-approve" | "invalidate-refuse";
export const incentiveFDecisions = pgTable("incentive_f_decisions", {
  id: uuid("id").primaryKey().defaultRandom(),
  reviewId: uuid("review_id").notNull().references(() => incentiveFReviews.id, { onDelete: "restrict" }),
  submissionId: uuid("submission_id").references(() => incentiveFSubmissions.id, { onDelete: "restrict" }),
  kind: text("kind").notNull().$type<FDecisionKind>(),
  requestId: uuid("request_id"),
  rating: smallint("rating"),
  publishedOn: date("published_on"),
  reviewMonth: date("review_month"),
  reviewText: text("review_text"),
  googleReviewId: text("google_review_id"),
  namedEmployeeIds: uuid("named_employee_ids").array().notNull().default(sql`'{}'`),
  namedEmployeeNames: text("named_employee_names").array().notNull().default(sql`'{}'`),
  /** 0138: the verified testimonial type; F.4 — who it appreciates by name; an email / letterhead's identity and the verifier's findings. */
  testimonialKind: text("testimonial_kind").$type<FTestimonialKind>(),
  appreciatedEmployeeIds: uuid("appreciated_employee_ids").array().notNull().default(sql`'{}'`),
  appreciatedEmployeeNames: text("appreciated_employee_names").array().notNull().default(sql`'{}'`),
  evidenceKey: text("evidence_key"),
  /** 0139: an email's normalised Message-ID and an email's / letter's deterministic fingerprint (each unique among active verifications). */
  evidenceMessageId: text("evidence_message_id"),
  evidenceFingerprint: text("evidence_fingerprint"),
  confirmedFromCustomer: boolean("confirmed_from_customer").notNull().default(false),
  confirmedType: boolean("confirmed_type").notNull().default(false),
  confirmedGenuine: boolean("confirmed_genuine").notNull().default(false),
  customerMasterId: uuid("customer_master_id").references(() => customerMasters.id, { onDelete: "set null" }),
  creditedEmployeeId: uuid("credited_employee_id").references(() => employees.id, { onDelete: "set null" }),
  creditedEmployeeName: text("credited_employee_name"),
  basis: text("basis").$type<"named" | "assigned" | "claim">(),
  reason: text("reason").notNull(),
  evidenceUrl: text("evidence_url"),
  createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
  createdByName: text("created_by_name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  retiredAt: timestamp("retired_at", { withTimezone: true }),
  retiredById: uuid("retired_by_id").references(() => employees.id, { onDelete: "set null" }),
  retiredReason: text("retired_reason"),
});

export const incentiveFWriteoffs = pgTable("incentive_f_writeoffs", {
  id: uuid("id").primaryKey().defaultRandom(),
  kind: text("kind").notNull().$type<"request" | "approve" | "refuse">(),
  requestId: uuid("request_id"),
  adjustmentId: uuid("adjustment_id").notNull().references(() => incentiveCalcAdjustments.id, { onDelete: "restrict" }),
  resultAdjustmentId: uuid("result_adjustment_id").references(() => incentiveCalcAdjustments.id, { onDelete: "restrict" }),
  employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
  employeeName: text("employee_name").notNull(),
  amountPaise: bigint("amount_paise", { mode: "number" }).notNull(),
  reason: text("reason").notNull(),
  evidenceUrl: text("evidence_url"),
  createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
  createdByName: text("created_by_name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const incentiveCalcPeriodVoids = pgTable(
  "incentive_calc_period_voids",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    periodId: uuid("period_id").notNull().references(() => incentiveCalcPeriods.id, { onDelete: "restrict" }),
    runId: uuid("run_id").references(() => incentiveCalcRuns.id, { onDelete: "restrict" }),
    carriedToMonth: date("carried_to_month"),
    summary: jsonb("summary").notNull().$type<Record<string, unknown>>(),
    reason: text("reason").notNull(),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdByName: text("created_by_name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("incentive_calc_period_voids_period_uq").on(t.periodId)],
);

export const incentiveCalcBQualifications = pgTable(
  "incentive_calc_b_qualifications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    runId: uuid("run_id").notNull().references(() => incentiveCalcRuns.id, { onDelete: "restrict" }),
    orderDocumentId: uuid("order_document_id").references(() => tallyDocuments.id, { onDelete: "set null" }),
    orderNo: text("order_no").notNull(),
    orderDate: date("order_date").notNull(),
    customerMasterId: uuid("customer_master_id").references(() => customerMasters.id, { onDelete: "set null" }),
    customerName: text("customer_name"),
    outcome: text("outcome").notNull().$type<"qualified" | "not-qualified" | "needs-review">(),
    automaticOutcome: text("automatic_outcome").notNull().$type<"qualified" | "not-qualified" | "needs-review">(),
    overrideId: uuid("override_id").references(() => incentiveCalcBOverrides.id, { onDelete: "restrict" }),
    overrideDecision: text("override_decision").$type<"qualify" | "exclude">(),
    overrideById: uuid("override_by_id").references(() => employees.id, { onDelete: "set null" }),
    invoiceDocumentId: uuid("invoice_document_id").references(() => tallyDocuments.id, { onDelete: "set null" }),
    invoiceNo: text("invoice_no"),
    invoiceDate: date("invoice_date"),
    invoiceMonth: date("invoice_month"),
    taxablePaise: bigint("taxable_paise", { mode: "number" }),
    netTaxablePaise: bigint("net_taxable_paise", { mode: "number" }),
    baseExact: text("base_exact"),
    inMonth: boolean("in_month").notNull(),
    pinned: boolean("pinned").notNull().default(false),
    reasons: jsonb("reasons").notNull().$type<string[]>(),
    evidence: jsonb("evidence").notNull().$type<Record<string, unknown>>(),
  },
  (t) => [index("incentive_calc_b_qualifications_order_idx").on(t.orderDocumentId)],
);

// ════════════════════════════════════════════════════════════════════════════
// TRAINING CENTRE (migration 0079)
//
// Write access splits two ways and the actions enforce it:
//   • Admin / MD only — materials, sessions, attendance. The library is
//     curated; staff consume it.
//   • Anyone, own row only — watches, self-learning entries, the weekly share,
//     ratings of a colleague's share, feedback on a session. Wherever a person
//     contributes their own words, they own and may edit that row.
//
// Obligations and the Dashboard are DERIVED from these tables, never stored,
// so there is no second copy of the truth to drift.
// ════════════════════════════════════════════════════════════════════════════

export const trainingMaterials = pgTable(
  "training_materials",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    subject: text("subject"),
    kind: text("kind").$type<TrainingMaterialKind>().notNull().default("video_link"),
    url: text("url"),
    notes: text("notes"),
    /** Induction material is what every new hire must complete. */
    isInduction: boolean("is_induction").notNull().default(false),
    archived: boolean("archived").notNull().default(false),
    createdById: uuid("created_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("training_materials_created_idx").on(t.archived, t.createdAt),
    index("training_materials_subject_idx").on(t.subject),
  ],
);

/** One row per (person, material) — "watched" is a fact, not a counter. */
export const trainingWatches = pgTable(
  "training_watches",
  {
    materialId: uuid("material_id")
      .notNull()
      .references(() => trainingMaterials.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    watchedAt: timestamp("watched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.materialId, t.employeeId] }),
    index("training_watches_employee_idx").on(t.employeeId),
  ],
);

export const trainingSessions = pgTable(
  "training_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    title: text("title").notNull(),
    scheduledAt: timestamp("scheduled_at", { withTimezone: true }).notNull(),
    durationMin: integer("duration_min").notNull().default(60),
    trainerId: uuid("trainer_id").references(() => employees.id, { onDelete: "set null" }),
    location: text("location"),
    notes: text("notes"),
    cancelled: boolean("cancelled").notNull().default(false),
    createdById: uuid("created_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("training_sessions_when_idx").on(t.scheduledAt)],
);

export const trainingSessionAttendance = pgTable(
  "training_session_attendance",
  {
    sessionId: uuid("session_id")
      .notNull()
      .references(() => trainingSessions.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    present: boolean("present").notNull().default(true),
    markedById: uuid("marked_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.employeeId] })],
);

/** Feedback ABOUT a session, by the people who attended it. One per person. */
export const trainingSessionFeedback = pgTable(
  "training_session_feedback",
  {
    sessionId: uuid("session_id")
      .notNull()
      .references(() => trainingSessions.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(),
    comment: text("comment"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.sessionId, t.employeeId] })],
);

export const selfLearningEntries = pgTable(
  "self_learning_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    kind: text("kind").$type<SelfLearningKind>().notNull().default("book"),
    source: text("source").notNull(),
    entryDate: date("entry_date").notNull(),
    minutes: integer("minutes").notNull().default(0),
    sourceLink: text("source_link"),
    evidenceLink: text("evidence_link"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("self_learning_emp_date_idx").on(t.employeeId, t.entryDate)],
);

/** `weekStart` is the Monday, matching weekly_goals so both bucket alike. */
export const weeklyShares = pgTable(
  "weekly_shares",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    weekStart: date("week_start").notNull(),
    topic: text("topic").notNull(),
    minutes: integer("minutes").notNull().default(10),
    videoLink: text("video_link"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("weekly_shares_emp_week_uq").on(t.employeeId, t.weekStart),
    index("weekly_shares_week_idx").on(t.weekStart),
  ],
);

export const shareRatings = pgTable(
  "share_ratings",
  {
    shareId: uuid("share_id")
      .notNull()
      .references(() => weeklyShares.id, { onDelete: "cascade" }),
    raterId: uuid("rater_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    rating: integer("rating").notNull(),
    comment: text("comment"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.shareId, t.raterId] })],
);

// ════════════════════════════════════════════════════════════════════════════
// PHASE 1 — ADMIN & MASTER DATA (migration 0081)
//
// Product hierarchy · customer masters · editable libraries · field-level
// permissions · data ingestion. See the migration for the design rationale;
// the short version is that every classification column is nullable on purpose
// so legacy Tally/Sheets rows import without tripping validation.
// ════════════════════════════════════════════════════════════════════════════

/** 0149 — Tally Stock Categories: a second classification beside the Stock Group tree. */
export const tallyStockCategories = pgTable("tally_stock_categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  parentId: uuid("parent_id").references((): AnyPgColumn => tallyStockCategories.id, { onDelete: "set null" }),
  tallyGuid: text("tally_guid").notNull().unique("tally_stock_categories_guid_uq"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const productCategories = pgTable(
  "product_categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    code: text("code"),
    /** Self-referential: "Three-Phase Motor" → "5 HP". */
    parentId: uuid("parent_id").references((): AnyPgColumn => productCategories.id, {
      onDelete: "set null",
    }),
    description: text("description"),
    sortOrder: integer("sort_order").notNull().default(100),
    isActive: boolean("is_active").notNull().default(true),
    tallyGuid: text("tally_guid"),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("product_categories_parent_idx").on(t.parentId),
    index("product_categories_active_idx").on(t.isActive, t.sortOrder, t.name),
  ],
);

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    categoryId: uuid("category_id").references(() => productCategories.id, {
      onDelete: "set null",
    }),
    name: text("name").notNull(),
    code: text("code"),
    brand: text("brand"),
    description: text("description"),
    /**
     * 0083 — the technical spec string the Masters screen records, kept apart
     * from `description` (the catalogue blurb) so the two surfaces that both
     * edit this row can't overwrite each other's field.
     */
    specification: text("specification"),
    hp: numeric("hp", { precision: 10, scale: 2 }),
    powerRating: text("power_rating"),
    flangeType: text("flange_type").$type<FlangeType>(),
    kvh: text("kvh"),
    /** Escape hatch for attributes we haven't given a column. */
    attributes: jsonb("attributes").notNull().$type<Record<string, string>>().default({}),
    tallyName: text("tally_name"),
    /** 0149 — set on rows that came from the Tally Stock Item Master. */
    tallyGuid: text("tally_guid"),
    stockCategoryId: uuid("stock_category_id").references(() => tallyStockCategories.id, { onDelete: "set null" }),
    alias: text("alias"),
    mailingName: text("mailing_name"),
    hsnCode: text("hsn_code"),
    hsnDescription: text("hsn_description"),
    gstApplicable: boolean("gst_applicable"),
    gstSupplyType: text("gst_supply_type"),
    isActive: boolean("is_active").notNull().default(true),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("products_category_idx").on(t.categoryId),
    index("products_active_name_idx").on(t.isActive, t.name),
    index("products_code_idx").on(t.code),
  ],
);

export const productSkus = pgTable(
  "product_skus",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    skuCode: text("sku_code").notNull(),
    variantLabel: text("variant_label"),
    uom: text("uom").notNull().default("Nos"),
    listRate: numeric("list_rate", { precision: 14, scale: 2 }),
    tallyItemName: text("tally_item_name"),
    tallyGuid: text("tally_guid"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("product_skus_product_idx").on(t.productId)],
);

export const customerMasters = pgTable(
  "customer_masters",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    code: text("code"),
    /** Required by the form, nullable in the DB — see the migration comment. */
    salesRepId: uuid("sales_rep_id").references(() => employees.id, { onDelete: "set null" }),
    /**
     * What kind of business this is — OEM (L), Dealer, Panel Builder, etc.
     * Free text backed by the `customer_category` lookup list (0082) rather
     * than an enum, so admins can extend it without a migration.
     */
    customerCategory: text("customer_category"),
    volumeClass: text("volume_class").$type<VolumeClass>(),
    purchasePattern: text("purchase_pattern").$type<PurchasePattern>(),
    sensitivity: text("sensitivity").$type<CustomerSensitivity>(),
    /**
     * 0086 — Customer Master additions (Credit Limit / Credit Period / Focused
     * View). All three are nullable/default-safe so pre-existing rows keep
     * working untouched, same rule as every other Phase-1 classification
     * column on this table.
     */
    creditLimit: numeric("credit_limit", { precision: 14, scale: 2 }),
    creditPeriodDays: integer("credit_period_days"),
    focusedView: boolean("focused_view").notNull().default(false),
    contactPerson: text("contact_person"),
    phone: text("phone"),
    email: text("email"),
    city: text("city"),
    state: text("state"),
    gstin: text("gstin"),
    tallyGroup: text("tally_group"),
    notes: text("notes"),
    /**
     * 0087 — Customer Information Form fields (Basic Details / Account
     * Details), added for the multi-sheet bulk-upload workbook. All
     * nullable/default-safe, same rule as every other classification column
     * on this table — populated only via that bulk upload for now, the
     * manual create/edit form doesn't render them.
     */
    billingAddress: text("billing_address"),
    deliveryAddress: text("delivery_address"),
    invoiceMailingAddress: text("invoice_mailing_address"),
    purchaseDeptContact: text("purchase_dept_contact"),
    accountsDeptContact: text("accounts_dept_contact"),
    otherContact: text("other_contact"),
    referenceBy: text("reference_by"),
    panNo: text("pan_no"),
    tinNumber: text("tin_number"),
    iecNumber: text("iec_number"),
    website: text("website"),
    paymentTerms: text("payment_terms"),
    salesCoordinator: text("sales_coordinator"),
    accountsContactName: text("accounts_contact_name"),
    accountsContactPhone: text("accounts_contact_phone"),
    accountsContactEmail: text("accounts_contact_email"),
    tcsApplicable: boolean("tcs_applicable").notNull().default(false),
    /**
     * 0095 — the Registration & Tax row's "Test Certificate Needed" Yes/No.
     * Boolean rather than nullable text so it matches `tcsApplicable` above,
     * the field it renders beside and shares a shape with.
     */
    testCertificateNeeded: boolean("test_certificate_needed").notNull().default(false),
    /**
     * 0088 — Create New Client KYC form fields. All nullable/default-safe,
     * same rule as every other classification column on this table —
     * populated by the /forms/client-kyc/new onboarding form; the
     * manual create/edit form and bulk upload don't render them.
     */
    customerTypes: text("customer_types").array().notNull().default([]),
    industryTypes: text("industry_types").array().notNull().default([]),
    tags: text("tags").array().notNull().default([]),
    gstRegistrationType: text("gst_registration_type"),
    currency: text("currency"),
    country: text("country"),
    otherReferences: text("other_references"),
    msmeUdyamNo: text("msme_udyam_no"),
    freightCharges: text("freight_charges"),
    transporter: text("transporter"),
    quantityDeviation: text("quantity_deviation"),
    /**
     * 0089 — the Identity row's Export Yes/No. Text, not boolean, so a third
     * state (SEZ, deemed export) doesn't need another migration.
     */
    exportClient: text("export_client"),
    /**
     * 0084 — the join to the sales spine, so a Tally actual can find its
     * forecast row. Nullable on purpose: a master that has never traded has no
     * `customers` row, and forcing one would invent turnover that never happened.
     */
    /**
     * 0096 — where this record sits in the KYC lifecycle:
     * `draft` (missing something lib/masters/kyc-completeness.ts requires),
     * `complete` (a real client, shown in the Client Master), or
     * `recycled` (a draft nobody finished within 7 days).
     *
     * Defaults to `complete` so every pre-0096 row is grandfathered — see
     * the migration comment for why they are not re-judged.
     */
    kycStage: text("kyc_stage").$type<KycStage>().notNull().default("complete"),
    /**
     * Set while this draft is open in the KYC form (0098). Non-null hides it
     * from the Draft list — it is checked out, not missing — and the sweep
     * clears anything stale so an abandoned checkout always comes back.
     */
    editingSince: timestamp("editing_since", { withTimezone: true }),
    /** When the 7-day draft clock started. Null unless `kycStage` is draft. */
    draftSince: timestamp("draft_since", { withTimezone: true }),
    /** When the sweep (or a person) moved this to the Recycle Bin. */
    recycledAt: timestamp("recycled_at", { withTimezone: true }),
    /**
     * 0101 — when this customer was parked as dormant. NULL means it is not.
     *
     * A timestamp rather than a boolean, matching `recycledAt` above: "since
     * when" is the question anyone asks about a dormant account, and a
     * boolean cannot answer it.
     *
     * Deliberately NOT a third value of `isActive`. Inactive is a switch on a
     * customer you still work with — it stays in the list and reads as
     * Inactive. Dormant is a customer you have stopped trading with: it drops
     * out of the Client Master, the Customer Master and the three
     * directories, and only the Status filter's Dormant option brings it
     * back. Two different facts, so two columns; collapsing them would make
     * every existing Inactive customer vanish from the lists on deploy.
     *
     * Also not a fourth `kycStage`: dormancy says nothing about whether the
     * KYC is finished, and a dormant client reactivated a year later is still
     * `complete`.
     */
    dormantAt: timestamp("dormant_at", { withTimezone: true }),
    linkedCustomerId: uuid("linked_customer_id").references((): AnyPgColumn => customers.id, {
      onDelete: "set null",
    }),
    isActive: boolean("is_active").notNull().default(true),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    // 0145 adds `updated_by_id` (uuid → employees, ON DELETE SET NULL): who
    // last edited this customer from the Client Master or the bulk import;
    // `updatedAt` says when. It is deliberately NOT declared here. Drizzle
    // names every declared column in each INSERT and in each `select()` without
    // fields, so declaring it would break every customer insert and read on a
    // database 0145 has not reached yet. It is read and written only through
    // lib/masters/customer-0145.ts, which first checks that the column exists.
  },
  (t) => [
    index("customer_masters_rep_idx").on(t.salesRepId),
    index("customer_masters_active_name_idx").on(t.isActive, t.name),
    index("customer_masters_class_idx").on(t.volumeClass),
    index("customer_masters_focused_view_idx").on(t.focusedView),
    index("customer_masters_kyc_stage_idx").on(t.kycStage, t.draftSince),
    // Every list on top of this table now asks "and not dormant", so the
    // stage index alone stops covering the common read.
    index("customer_masters_dormant_idx").on(t.dormantAt),
    // 0145 — an ORDINARY index on the cleaned-up GSTIN, for the "already
    // belongs to" warning. Never unique: two customers may share a GSTIN.
    index("customer_masters_gstin_norm_idx")
      .on(sql`upper(regexp_replace(${t.gstin}, '\\s+', '', 'g'))`)
      .where(sql`${t.gstin} IS NOT NULL AND btrim(${t.gstin}) <> ''`),
  ],
);

/**
 * 0145 — "Not a duplicate" marks on a group of Customer Master records.
 *
 * `kind` says which flag was dismissed: `gstin` (two or more customers share a
 * GSTIN) or `name` (a possible duplicate by name). `groupKey` is the cleaned-up
 * GSTIN or name they share, and `memberIds` the customers in the group when it
 * was marked. The mark holds only while every current member is one of those —
 * a customer who joins the group later flags it again
 * (lib/masters/customer-duplicates.ts).
 *
 * Undo stamps `undoneAt` / `undoneById` rather than deleting, so who decided
 * what, and when, stays on record.
 */
export const customerDuplicateReviews = pgTable(
  "customer_duplicate_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").$type<"gstin" | "name">().notNull(),
    groupKey: text("group_key").notNull(),
    memberIds: uuid("member_ids").array().notNull(),
    markedById: uuid("marked_by_id").references(() => employees.id, { onDelete: "set null" }),
    markedAt: timestamp("marked_at", { withTimezone: true }).notNull().defaultNow(),
    undoneById: uuid("undone_by_id").references(() => employees.id, { onDelete: "set null" }),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
  },
  (t) => [
    index("customer_duplicate_reviews_open_idx")
      .on(t.kind, t.groupKey)
      .where(sql`${t.undoneAt} IS NULL`),
  ],
);

/**
 * 0087 — the Sales sheet of the Customer Master bulk-upload workbook: a
 * customer's PO / material lines. Deliberately its OWN table, not a reuse of
 * `sales_orders`/`invoices` — those are single-value-per-row aggregates that
 * feed the incentive/KPI engine, not a qty/rate/GST line-item log, and
 * repurposing them would corrupt incentive calculations. One Customer Code
 * (via `customerMasterId`) can have many rows — a customer typically has
 * several material lines per PO, and several POs over time.
 */
export const customerSalesLines = pgTable(
  "customer_sales_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerMasterId: uuid("customer_master_id")
      .notNull()
      .references(() => customerMasters.id, { onDelete: "cascade" }),
    customerPoNo: text("customer_po_no"),
    customerPoEmailDate: date("customer_po_email_date"),
    materialDescription: text("material_description"),
    qty: numeric("qty", { precision: 14, scale: 2 }),
    rate: numeric("rate", { precision: 14, scale: 2 }),
    /** Qty × Rate, computed at import time and stored for query convenience. */
    total: numeric("total", { precision: 14, scale: 2 }),
    gstPercent: numeric("gst_percent", { precision: 5, scale: 2 }),
    /** Total × gstPercent/100. */
    gstAmount: numeric("gst_amount", { precision: 14, scale: 2 }),
    /** Total + gstAmount. */
    lineTotal: numeric("line_total", { precision: 14, scale: 2 }),
    freightCharges: numeric("freight_charges", { precision: 14, scale: 2 }),
    installationCharges: numeric("installation_charges", { precision: 14, scale: 2 }),
    /** lineTotal + freightCharges + installationCharges. */
    salesTotal: numeric("sales_total", { precision: 14, scale: 2 }),
    tcRequired: boolean("tc_required").notNull().default(false),
    specialInstruction: text("special_instruction"),
    remarks: text("remarks"),
    filledBy: text("filled_by"),
    filledByName: text("filled_by_name"),
    /** Plain text (signer's name/initials) — not an e-signature capture. */
    filledBySign: text("filled_by_sign"),
    instructedBy: text("instructed_by"),
    enteredVerifiedBy: text("entered_verified_by"),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("customer_sales_lines_customer_idx").on(t.customerMasterId)],
);

/**
 * 0088 — one row per Contact Person block on the Create New Client KYC form.
 * A customer can have several; the first one saved is the primary contact.
 */
export const customerContacts = pgTable(
  "customer_contacts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerMasterId: uuid("customer_master_id")
      .notNull()
      .references(() => customerMasters.id, { onDelete: "cascade" }),
    firstName: text("first_name"),
    lastName: text("last_name"),
    contactNo: text("contact_no"),
    email: text("email"),
    designationId: uuid("designation_id").references(() => designations.id, {
      onDelete: "set null",
    }),
    departmentId: uuid("department_id").references(() => departments.id, {
      onDelete: "set null",
    }),
    notes: text("notes"),
    /**
     * 0093 — which of the three Contact Person groups this row belongs to:
     * `purchase` | `accounts` | `other` (db/enums.ts CLIENT_CONTACT_TYPES).
     * Rows written before 0093 carry 'other', the type meaning "unrecorded".
     */
    contactType: text("contact_type").notNull().default("other"),
    isPrimary: boolean("is_primary").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("customer_contacts_customer_idx").on(t.customerMasterId),
    index("customer_contacts_customer_type_idx").on(
      t.customerMasterId,
      t.contactType,
      t.sortOrder,
    ),
  ],
);

/**
 * 0088 — one row per Address block on the Create New Client KYC form
 * (billing, delivery or invoice-mailing); a customer can have several of each.
 */
export const customerAddresses = pgTable(
  "customer_addresses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerMasterId: uuid("customer_master_id")
      .notNull()
      .references(() => customerMasters.id, { onDelete: "cascade" }),
    addressType: text("address_type").$type<ClientAddressType>().notNull(),
    line1: text("line1"),
    line2: text("line2"),
    line3: text("line3"),
    line4: text("line4"),
    city: text("city"),
    state: text("state"),
    country: text("country"),
    pinCode: text("pin_code"),
    /**
     * 0094 — where an invoice is emailed. Present on every row, but only the
     * Invoice Mailing block on the KYC form collects it.
     */
    email: text("email"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("customer_addresses_customer_idx").on(t.customerMasterId)],
);

/**
 * 0088 — one row per Bank Account block on the Create New Client KYC form.
 * At most one row per customer should carry `isPrimary = true`, enforced in
 * the app layer (uncheck-the-others-on-check), same as `is_primary` on
 * `employee_departments`.
 */
export const customerBankAccounts = pgTable(
  "customer_bank_accounts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerMasterId: uuid("customer_master_id")
      .notNull()
      .references(() => customerMasters.id, { onDelete: "cascade" }),
    accountName: text("account_name"),
    bankName: text("bank_name"),
    accountNo: text("account_no"),
    ifscSwift: text("ifsc_swift"),
    branch: text("branch"),
    accountType: text("account_type"),
    isPrimary: boolean("is_primary").notNull().default(false),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("customer_bank_accounts_customer_idx").on(t.customerMasterId)],
);

/** Customer → Category → Product → SKU, every level below customer optional. */
export const customerProductMap = pgTable(
  "customer_product_map",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customerMasters.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").references(() => productCategories.id, {
      onDelete: "set null",
    }),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    skuId: uuid("sku_id").references(() => productSkus.id, { onDelete: "set null" }),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("customer_product_map_customer_idx").on(t.customerId)],
);

/**
 * 0105 — every change to a client's credit limit, one row each.
 *
 * `customer_masters.credit_limit` is the current figure; this is how it got
 * there. Written by the actions that change the column rather than by a
 * trigger, because the app knows who made the change and a trigger does not.
 */
export const customerCreditLimitEvents = pgTable(
  "customer_credit_limit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id")
      .notNull()
      .references(() => customerMasters.id, { onDelete: "cascade" }),
    /** Null when the limit is being set for the first time. */
    previousLimit: numeric("previous_limit", { precision: 14, scale: 2 }),
    /** Null when the limit is being cleared. */
    newLimit: numeric("new_limit", { precision: 14, scale: 2 }),
    changedById: uuid("changed_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("customer_credit_limit_events_created_idx").on(t.createdAt),
    index("customer_credit_limit_events_customer_idx").on(t.customerId, t.createdAt),
  ],
);

/** One table for every editable dropdown, keyed by `listKey`. */
export const lookupItems = pgTable(
  "lookup_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    listKey: text("list_key").notNull(),
    label: text("label").notNull(),
    value: text("value"),
    sortOrder: integer("sort_order").notNull().default(100),
    isActive: boolean("is_active").notNull().default(true),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("lookup_items_key_idx").on(t.listKey, t.isActive, t.sortOrder)],
);

export const incentiveSlabs = pgTable(
  "incentive_slabs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    label: text("label"),
    overdueFromDays: integer("overdue_from_days").notNull().default(0),
    /** NULL = open-ended top slab ("60+ days"). */
    overdueToDays: integer("overdue_to_days"),
    graceDays: integer("grace_days").notNull().default(0),
    payoutPct: numeric("payout_pct", { precision: 6, scale: 3 }).notNull().default("0"),
    sortOrder: integer("sort_order").notNull().default(100),
    isActive: boolean("is_active").notNull().default(true),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("incentive_slabs_order_idx").on(t.isActive, t.sortOrder)],
);

/**
 * The FIELD layer beneath module_access_grants (0076) — same subject shape and
 * same resolution order, so there is one mental model for permissions, not two.
 */
export const fieldPermissionGrants = pgTable(
  "field_permission_grants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fieldKey: text("field_key").notNull(),
    subjectType: text("subject_type").notNull().$type<"everyone" | "department" | "employee">(),
    subjectId: uuid("subject_id"),
    allowed: boolean("allowed").notNull(),
    updatedBy: uuid("updated_by").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("field_permission_subject_idx").on(t.subjectType, t.subjectId)],
);

export const importBatches = pgTable(
  "import_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    source: text("source").$type<ImportSource>().notNull().default("csv"),
    target: text("target").$type<ImportTarget>().notNull(),
    fileName: text("file_name"),
    rowCount: integer("row_count").notNull().default(0),
    importedCount: integer("imported_count").notNull().default(0),
    skippedCount: integer("skipped_count").notNull().default(0),
    status: text("status").$type<"draft" | "applied" | "failed">().notNull().default("draft"),
    mapping: jsonb("mapping").notNull().$type<Record<string, string>>().default({}),
    error: text("error"),
    /** 0149 — the detailed result of a run. */
    summary: jsonb("summary").$type<Record<string, unknown>>(),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("import_batches_created_idx").on(t.createdAt)],
);

/** 0149 — each imported stock item's source row and the values the import last wrote. Server-only. */
export const productTallyRecords = pgTable(
  "product_tally_records",
  {
    tallyGuid: text("tally_guid").primaryKey(),
    productId: uuid("product_id").references(() => products.id, { onDelete: "set null" }),
    raw: jsonb("raw").notNull().$type<Record<string, unknown>>().default({}),
    applied: jsonb("applied").notNull().$type<Record<string, unknown>>().default({}),
    batchId: uuid("batch_id").references(() => importBatches.id, { onDelete: "set null" }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("product_tally_records_product_idx").on(t.productId)],
);

export const tallyGroupMappings = pgTable("tally_group_mappings", {
  id: uuid("id").primaryKey().defaultRandom(),
  tallyGroup: text("tally_group").notNull(),
  mapsTo: text("maps_to").$type<TallyMapsTo>().notNull(),
  targetCategoryId: uuid("target_category_id").references(() => productCategories.id, {
    onDelete: "set null",
  }),
  note: text("note"),
  isActive: boolean("is_active").notNull().default(true),
  createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/* ── Targets & Forecasts (0084) ─────────────────────────────────────────────
 *
 * period_kind ∈ annual | quarter | month | week
 * period_key  ∈ 'FY2026' | '2026-Q1' | '2026-04' | '2026-04-06' (Monday)
 * fyStartYear is the April year: FY 2026-27 → 2026.
 *
 * Money is integer paise, matching lib/incentives/types.ts. Quantity is the
 * only decimal. See lib/targets/period.ts for the cascade arithmetic.
 */

/** Top-down allocation. `employeeId` NULL = the company-level row. */
export const forecastTargets = pgTable(
  "forecast_targets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fyStartYear: integer("fy_start_year").notNull(),
    periodKind: text("period_kind").$type<ForecastPeriodKind>().notNull(),
    periodKey: text("period_key").notNull(),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }),
    targetPaise: bigint("target_paise", { mode: "number" }).notNull().default(0),
    /** Still the value the cascade seeded — nobody has typed over it. */
    isDerived: boolean("is_derived").notNull().default(true),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    updatedById: uuid("updated_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("forecast_targets_lookup_idx").on(t.fyStartYear, t.periodKind, t.employeeId)],
);

/**
 * The 30 / 70 growth split. `employeeId` NULL = the org default for that FY.
 * Only `existingPct` is stored — the new-customer share is 100 minus it, so
 * the two halves can never disagree.
 */
export const forecastGrowthSplits = pgTable("forecast_growth_splits", {
  id: uuid("id").primaryKey().defaultRandom(),
  fyStartYear: integer("fy_start_year").notNull(),
  employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }),
  existingPct: numeric("existing_pct", { precision: 5, scale: 2 }).notNull().default("30"),
  updatedById: uuid("updated_by_id").references(() => employees.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One customer, one period: Forecasted / Estimated, with Actual joined on read. */
export const forecastLines = pgTable(
  "forecast_lines",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fyStartYear: integer("fy_start_year").notNull(),
    periodKind: text("period_kind").$type<ForecastPeriodKind>().notNull(),
    periodKey: text("period_key").notNull(),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    /** NULL only for the pinned "New business" row, which has no named customer. */
    customerMasterId: uuid("customer_master_id").references(() => customerMasters.id, {
      onDelete: "cascade",
    }),
    isNewBusiness: boolean("is_new_business").notNull().default(false),

    quantity: numeric("quantity", { precision: 14, scale: 2 }),
    avgRatePaise: bigint("avg_rate_paise", { mode: "number" }),
    /** quantity × avgRate when both are set, otherwise typed directly. */
    forecastPaise: bigint("forecast_paise", { mode: "number" }).notNull().default(0),

    estimatedPaise: bigint("estimated_paise", { mode: "number" }),
    estimatedNotes: text("estimated_notes"),
    estimatedAt: timestamp("estimated_at", { withTimezone: true }),
    estimatedById: uuid("estimated_by_id").references(() => employees.id, { onDelete: "set null" }),

    notes: text("notes"),
    seededFromId: uuid("seeded_from_id").references((): AnyPgColumn => forecastLines.id, {
      onDelete: "set null",
    }),
    isDerived: boolean("is_derived").notNull().default(false),

    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    updatedById: uuid("updated_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("forecast_lines_period_idx").on(t.fyStartYear, t.periodKind, t.periodKey),
    index("forecast_lines_owner_idx").on(t.employeeId, t.fyStartYear),
  ],
);

/**
 * Imported actuals — deliberately NOT `sales_orders`.
 *
 * `sales_orders` is the incentive engine's input; dumping a Tally export into
 * it would double-count against rep-logged sales and change real payouts. This
 * table is reporting-only, so an import here can never move anybody's money.
 */
export const forecastActuals = pgTable(
  "forecast_actuals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    customerId: uuid("customer_id").references(() => customers.id, { onDelete: "set null" }),
    customerMasterId: uuid("customer_master_id").references(() => customerMasters.id, {
      onDelete: "set null",
    }),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "set null" }),
    /** Kept verbatim so an unmatched row can be reported, never guessed. */
    customerNameRaw: text("customer_name_raw"),
    valuePaise: bigint("value_paise", { mode: "number" }).notNull(),
    bookedAt: date("booked_at").notNull(),
    voucherNo: text("voucher_no"),
    productRef: text("product_ref"),
    source: text("source").notNull().default("tally"),
    importBatchId: uuid("import_batch_id").references(() => importBatches.id, {
      onDelete: "set null",
    }),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("forecast_actuals_period_idx").on(t.bookedAt),
    index("forecast_actuals_customer_idx").on(t.customerMasterId, t.bookedAt),
    index("forecast_actuals_owner_idx").on(t.employeeId, t.bookedAt),
  ],
);

/** Append-only audit, same shape as task_events / settings_events. */
export const forecastEvents = pgTable(
  "forecast_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    lineId: uuid("line_id").references(() => forecastLines.id, { onDelete: "cascade" }),
    targetId: uuid("target_id").references(() => forecastTargets.id, { onDelete: "cascade" }),
    actorId: uuid("actor_id").references(() => employees.id, { onDelete: "set null" }),
    action: text("action").notNull(),
    field: text("field"),
    fromValue: text("from_value"),
    toValue: text("to_value"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("forecast_events_line_idx").on(t.lineId, t.createdAt),
    index("forecast_events_actor_idx").on(t.actorId, t.createdAt),
  ],
);

export type ForecastTarget = typeof forecastTargets.$inferSelect;
export type ForecastGrowthSplit = typeof forecastGrowthSplits.$inferSelect;
export type ForecastLine = typeof forecastLines.$inferSelect;
export type ForecastActual = typeof forecastActuals.$inferSelect;
export type ForecastEvent = typeof forecastEvents.$inferSelect;

export type ProductCategory = typeof productCategories.$inferSelect;
export type Product = typeof products.$inferSelect;
export type ProductSku = typeof productSkus.$inferSelect;
export type CustomerMaster = typeof customerMasters.$inferSelect;
export type CustomerSalesLine = typeof customerSalesLines.$inferSelect;
export type NewCustomerSalesLine = typeof customerSalesLines.$inferInsert;
export type LookupItem = typeof lookupItems.$inferSelect;
export type IncentiveSlab = typeof incentiveSlabs.$inferSelect;
export type FieldPermissionGrant = typeof fieldPermissionGrants.$inferSelect;
export type ImportBatch = typeof importBatches.$inferSelect;
export type TallyGroupMapping = typeof tallyGroupMappings.$inferSelect;

export type TrainingMaterial = typeof trainingMaterials.$inferSelect;
export type NewTrainingMaterial = typeof trainingMaterials.$inferInsert;
export type TrainingSession = typeof trainingSessions.$inferSelect;
export type NewTrainingSession = typeof trainingSessions.$inferInsert;
export type SelfLearningEntry = typeof selfLearningEntries.$inferSelect;
export type NewSelfLearningEntry = typeof selfLearningEntries.$inferInsert;
export type WeeklyShare = typeof weeklyShares.$inferSelect;
export type NewWeeklyShare = typeof weeklyShares.$inferInsert;

/* ══════════════════════════════════════════════════════════════════════
   DCC — Daily Compliance Checklist (migration 0099)

   Per-employee daily KPI checklist. The load-bearing rule is in
   `scheduleKind`: only 'scheduled' + non-participant items are ever "due"
   today. Everything else lives in a tray and never inflates the daily
   count, breaks a streak or blocks a gate. See lib/dcc/util.ts.
   ══════════════════════════════════════════════════════════════════════ */

/**
 * A "client" is an INSTANCE of a section, letting the same section repeat per
 * client (Section B for "Client X", again for "Client Y") without duplicating
 * item definitions in the UI.
 */
export const dccClients = pgTable(
  "dcc_clients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerEmployeeId: uuid("owner_employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    section: text("section").notNull(),
    name: text("name").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    archived: boolean("archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("dcc_clients_owner_idx").on(t.ownerEmployeeId, t.sortOrder)],
);

/**
 * Participant roster — external people (NOT employees) tracked by a
 * participant-list KPI. Deduped per owner by lower(name) via a unique
 * expression index declared in the migration.
 */
export const dccSubjects = pgTable(
  "dcc_subjects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerEmployeeId: uuid("owner_employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Optional tag: "mentee", "vendor" … */
    kind: text("kind"),
    sortOrder: integer("sort_order").notNull().default(0),
    archived: boolean("archived").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("dcc_subjects_owner_idx").on(t.ownerEmployeeId, t.sortOrder)],
);

/**
 * One checklist line owned by one employee. `frequency` keeps the raw human
 * string; `weekdays` + `scheduleKind` + `needsReview` are derived from it by
 * parseFrequency() on every create and update.
 */
export const dccKpiItems = pgTable(
  "dcc_kpi_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerEmployeeId: uuid("owner_employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    /** Heading that groups items on the board: "A", "Weekly KPI", "Client work"… */
    section: text("section"),
    /** Short code like "A1".."B8". */
    code: text("code"),
    title: text("title").notNull(),
    /** Raw human string: "Daily", "Wed & Sat", "Every Sat", "Monthly", "Adhoc". */
    frequency: text("frequency"),
    /** Bitmask, bit0=Mon … bit6=Sun. NULL/0 = always due. */
    weekdays: smallint("weekdays"),
    /** 'scheduled' | 'weekly' | 'monthly' | 'adhoc' | 'event'. */
    scheduleKind: text("schedule_kind").notNull().default("scheduled"),
    isParticipantList: boolean("is_participant_list").notNull().default(false),
    clientId: uuid("client_id").references(() => dccClients.id, { onDelete: "cascade" }),
    templateCode: text("template_code"),
    /** The frequency string was unparseable; a human should classify it. */
    needsReview: boolean("needs_review").notNull().default(false),
    targetNumber: numeric("target_number", { precision: 14, scale: 2 }),
    unit: text("unit"),
    /**
     * 0124 — how the KPI is answered in the checklist grid: 'number' (a figure
     * the week sums), 'yesno' (Done / Not done / NA — the status itself) or
     * 'text'. Default 'yesno': every KPI before 0124 was a Done / Not done line.
     */
    inputType: text("input_type").$type<"number" | "yesno" | "text">().notNull().default("yesno"),
    /** 0124 — what `targetNumber` is per: 'day' | 'week' | 'month'. */
    targetPeriod: text("target_period").$type<"day" | "week" | "month">().notNull().default("day"),
    sortOrder: integer("sort_order"),
    archived: boolean("archived").notNull().default(false),
    createdById: uuid("created_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("dcc_kpi_items_owner_idx").on(t.ownerEmployeeId, t.sortOrder),
    index("dcc_kpi_items_client_idx").on(t.clientId),
    check("dcc_kpi_items_input_type_check", sql`${t.inputType} IN ('number', 'yesno', 'text')`),
    check("dcc_kpi_items_target_period_check", sql`${t.targetPeriod} IN ('day', 'week', 'month')`),
  ],
);

/** Which subjects a participant-list KPI tracks (+ optional schedule override). */
export const dccItemSubjects = pgTable(
  "dcc_item_subjects",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => dccKpiItems.id, { onDelete: "cascade" }),
    subjectId: uuid("subject_id")
      .notNull()
      .references(() => dccSubjects.id, { onDelete: "cascade" }),
    scheduleKind: text("schedule_kind"),
    weekdays: smallint("weekdays"),
    sortOrder: integer("sort_order").notNull().default(0),
    archived: boolean("archived").notNull().default(false),
  },
  (t) => [uniqueIndex("dcc_item_subjects_item_subject_uq").on(t.itemId, t.subjectId)],
);

/**
 * One fill of one item for one date. `subjectId` NULL = a simple KPI's own row.
 *
 * NOTE: the real uniqueness is a COALESCE expression index declared in
 * migration 0099 — `(item_id, entry_date, COALESCE(subject_id, <zero-uuid>))`.
 * Drizzle cannot express that, so the upsert is written as raw SQL in
 * lib/dcc/write.ts and must target the same expression.
 */
export const dccEntries = pgTable(
  "dcc_entries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    itemId: uuid("item_id")
      .notNull()
      .references(() => dccKpiItems.id, { onDelete: "cascade" }),
    entryDate: date("entry_date").notNull(),
    /** 'Done' | 'Not done' | 'NA' | 'Pending'. */
    status: text("status"),
    valueNumber: numeric("value_number", { precision: 14, scale: 2 }),
    note: text("note"),
    filledById: uuid("filled_by_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    subjectId: uuid("subject_id").references(() => dccSubjects.id, {
      onDelete: "cascade",
    }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("dcc_entries_date_idx").on(t.entryDate),
    index("dcc_entries_subject_idx").on(t.subjectId),
    index("dcc_entries_item_date_idx").on(t.itemId, t.entryDate),
  ],
);

/** A manager's sign-off on one person's one day. */
export const dccReviews = pgTable(
  "dcc_reviews",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerEmployeeId: uuid("owner_employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    reviewDate: date("review_date").notNull(),
    reviewerId: uuid("reviewer_id").references(() => employees.id, {
      onDelete: "set null",
    }),
    /** 'approved' | 'needs_rework'. */
    status: text("status"),
    note: text("note"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("dcc_reviews_owner_date_uq").on(t.ownerEmployeeId, t.reviewDate),
    index("dcc_reviews_date_idx").on(t.reviewDate),
  ],
);

export type DccClient = typeof dccClients.$inferSelect;
export type NewDccClient = typeof dccClients.$inferInsert;
export type DccSubject = typeof dccSubjects.$inferSelect;
export type NewDccSubject = typeof dccSubjects.$inferInsert;
export type DccKpiItem = typeof dccKpiItems.$inferSelect;
export type NewDccKpiItem = typeof dccKpiItems.$inferInsert;
export type DccItemSubject = typeof dccItemSubjects.$inferSelect;
export type DccEntry = typeof dccEntries.$inferSelect;
export type NewDccEntry = typeof dccEntries.$inferInsert;
export type DccReview = typeof dccReviews.$inferSelect;

/**
 * Collection company marks (migration 0125) — MARK AS PRIORITY and COLLECTION
 * DONE in the Collection Tracker. One row per mark EPISODE: who marked the
 * company (kind 'priority' or 'done') and when, and — once reversed — who
 * cleared it and when. Reversing never deletes; marking again starts a new row.
 * The current state is the episodes with no cleared_at (at most one per kind
 * per company, enforced by the partial unique index). A person's decision only:
 * never written or cleared by an import, a Bulk Upload, a closure or a balance.
 * See db/migrations/0125_collection_company_marks.sql.
 */
export const collectionCompanyMarks = pgTable(
  "collection_company_marks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    companyId: uuid("company_id")
      .notNull()
      .references(() => collectionMasterCompanies.id, { onDelete: "restrict" }),
    kind: text("kind").$type<"priority" | "done">().notNull(),
    setById: uuid("set_by_id").references(() => employees.id, { onDelete: "set null" }),
    setAt: timestamp("set_at", { withTimezone: true }).notNull().defaultNow(),
    clearedById: uuid("cleared_by_id").references(() => employees.id, { onDelete: "set null" }),
    clearedAt: timestamp("cleared_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("collection_company_marks_one_active_uq").on(t.companyId, t.kind).where(sql`${t.clearedAt} IS NULL`),
    index("collection_company_marks_company_idx").on(t.companyId, t.setAt.desc().nullsFirst()),
    check("collection_company_marks_kind_check", sql`${t.kind} IN ('priority', 'done')`),
    check("collection_company_marks_cleared_check", sql`${t.clearedAt} IS NULL OR ${t.clearedAt} >= ${t.setAt}`),
  ],
);

export type CollectionCompanyMark = typeof collectionCompanyMarks.$inferSelect;

// ── HR module (migration 0147): candidates, filled forms and letters, files, help desk, policies, address book, assets.
export const hrCandidates = pgTable("hr_candidates", {
  id: uuid("id").primaryKey().defaultRandom(),
  firstName: text("first_name").notNull(),
  lastName: text("last_name").notNull().default(""),
  phone: text("phone"),
  email: text("email"),
  position: text("position"),
  formData: jsonb("form_data").$type<Record<string, unknown>>().notNull().default({}),
  formProgress: integer("form_progress").notNull().default(0),
  formStatus: text("form_status").$type<"draft" | "complete">().notNull().default("draft"),
  stage: text("stage").$type<"new" | "shortlisted" | "hired" | "rejected">().notNull().default("new"),
  shareTokenHash: text("share_token_hash").unique(),
  shareTokenExpiresAt: timestamp("share_token_expires_at", { withTimezone: true }),
  evaluation: jsonb("evaluation").$type<Record<string, unknown>>().notNull().default({}),
  management: jsonb("management").$type<Record<string, unknown>>().notNull().default({}),
  createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

/** One filled form or issued letter. `kind` names the form ("onboarding", "exit_interview", "letter:appointment"…). */
export const hrRecords = pgTable(
  "hr_records",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: text("kind").notNull(),
    employeeId: uuid("employee_id").references(() => employees.id, { onDelete: "cascade" }),
    candidateId: uuid("candidate_id").references(() => hrCandidates.id, { onDelete: "cascade" }),
    title: text("title").notNull().default(""),
    status: text("status").$type<"draft" | "submitted">().notNull().default("draft"),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
    updatedById: uuid("updated_by_id").references(() => employees.id, { onDelete: "set null" }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("hr_records_kind_employee_idx").on(t.kind, t.employeeId), index("hr_records_candidate_idx").on(t.candidateId)],
);

export const hrFiles = pgTable(
  "hr_files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerKind: text("owner_kind").notNull(),
    ownerId: uuid("owner_id").notNull(),
    field: text("field").notNull(),
    storagePath: text("storage_path").notNull(),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    uploadedById: uuid("uploaded_by_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("hr_files_owner_idx").on(t.ownerKind, t.ownerId)],
);

export const hrTickets = pgTable(
  "hr_tickets",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    number: serial("number").notNull(),
    subject: text("subject").notNull(),
    details: text("details").notNull().default(""),
    category: text("category").notNull(),
    priority: text("priority").$type<"low" | "normal" | "high" | "urgent">().notNull().default("normal"),
    status: text("status").$type<"new" | "with_hr" | "waiting_employee" | "resolved">().notNull().default("new"),
    requesterId: uuid("requester_id").notNull().references(() => employees.id, { onDelete: "cascade" }),
    assigneeId: uuid("assignee_id").references(() => employees.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  (t) => [index("hr_tickets_requester_idx").on(t.requesterId), index("hr_tickets_status_idx").on(t.status)],
);

export const hrTicketMessages = pgTable(
  "hr_ticket_messages",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ticketId: uuid("ticket_id").notNull().references(() => hrTickets.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => employees.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("hr_ticket_messages_ticket_idx").on(t.ticketId)],
);

export const hrPolicies = pgTable("hr_policies", {
  id: uuid("id").primaryKey().defaultRandom(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  body: text("body").notNull().default(""),
  /** "firm" policies are read and signed; anything else is an uploaded file under that category name. */
  category: text("category").notNull().default("firm"),
  status: text("status").$type<"draft" | "published" | "archived">().notNull().default("draft"),
  version: integer("version").notNull().default(1),
  createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const hrPolicySignatures = pgTable(
  "hr_policy_signatures",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    policyId: uuid("policy_id").notNull().references(() => hrPolicies.id, { onDelete: "cascade" }),
    employeeId: uuid("employee_id").notNull().references(() => employees.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    signedName: text("signed_name").notNull(),
    signedAt: timestamp("signed_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("hr_policy_signatures_once").on(t.policyId, t.employeeId, t.version)],
);

/** Address Book resources and Directory vendors / HR consultants. */
export const hrContacts = pgTable("hr_contacts", {
  id: uuid("id").primaryKey().defaultRandom(),
  type: text("type").$type<"resource" | "vendor" | "consultant">().notNull().default("resource"),
  companyName: text("company_name").notNull().default(""),
  personName: text("person_name").notNull(),
  service: text("service").notNull().default("Other"),
  cellNo: text("cell_no").notNull().default(""),
  alternateNo: text("alternate_no").notNull().default(""),
  email: text("email").notNull().default(""),
  notes: text("notes").notNull().default(""),
  isArchived: boolean("is_archived").notNull().default(false),
  createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const hrAssets = pgTable("hr_assets", {
  id: uuid("id").primaryKey().defaultRandom(),
  seq: serial("seq").notNull(),
  code: text("code").notNull().unique(),
  assetName: text("asset_name").notNull(),
  make: text("make").notNull().default(""),
  model: text("model").notNull().default(""),
  serialNo: text("serial_no").notNull().default(""),
  location: text("location").notNull().default(""),
  description: text("description").notNull().default(""),
  specifications: text("specifications").notNull().default(""),
  warrantyTill: date("warranty_till"),
  underAmc: boolean("under_amc").notNull().default(false),
  vendorName: text("vendor_name").notNull().default(""),
  issuedToId: uuid("issued_to_id").references(() => employees.id, { onDelete: "set null" }),
  notes: text("notes").notNull().default(""),
  username: text("username").notNull().default(""),
  /** AES-256-GCM, never plain text (lib/hr/secret.ts). */
  passwordEncrypted: text("password_encrypted"),
  createdById: uuid("created_by_id").references(() => employees.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
