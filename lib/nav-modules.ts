/**
 * The workspace hub is organised into four modules. Each module owns a set of
 * routes; the primary nav shows only the current module's items plus a
 * "Back to Hub" affordance. The hub landing (/hub) renders one tile per module.
 *
 * Icons are referenced by lucide name and resolved in the components that render
 * them (kept as strings here so this file stays server/client neutral).
 */

import {
  POST_APPOINTMENT_BASE,
  POST_APPOINTMENT_SECTIONS,
  postAppointmentHref,
} from "@/lib/hr/post-appointment";
import {
  DURING_EMPLOYMENT_BASE,
  DURING_EMPLOYMENT_SECTIONS,
  duringEmploymentHref,
} from "@/lib/hr/during-employment";
import {
  APPRAISAL_LETTERS_BASE,
  APPRAISAL_LETTER_SECTIONS,
  appraisalLetterHref,
} from "@/lib/hr/appraisal-letters";
import { EXIT_BASE, EXIT_SECTIONS, exitHref } from "@/lib/hr/exit";
import { PRE_INTERVIEW_BASE, PRE_INTERVIEW_SECTIONS, preInterviewHref } from "@/lib/hr/pre-interview";
import { POST_INTERVIEW_BASE, POST_INTERVIEW_SECTIONS, postInterviewHref } from "@/lib/hr/post-interview";

export type ModuleId =
  | "wms"
  | "employees"
  | "sales"
  | "training"
  | "masters"
  | "targets"
  | "project"
  | "forms"
  | "collection"
  | "hr";

export interface ModuleNavItem {
  href: string;
  label: string;
  icon: string; // lucide-react icon name
  adminOnly?: boolean;
  /**
   * Shown only to someone who holds this permission-matrix key (Field
   * Permissions). Navigation courtesy only — the page and actions check again.
   */
  requires?: string;
  /** When true, the pill shows the live active-task count. */
  taskCount?: boolean;
  /** When true, the pill shows the live archived-task count. */
  archivedCount?: boolean;
  /** Extra path prefixes that also belong to this item (for active-state). */
  match?: string[];
  /** Paths that must NOT match (so sibling routes don't both highlight). */
  notMatch?: string[];
  /** Makes this a foldable group: the row toggles and these are listed under it, numbered. */
  children?: ModuleNavItem[];
  /** For a child of a group: the number printed beside it. Omitted = its position; null = none. */
  num?: string | null;
}

export interface ModuleDef {
  id: ModuleId;
  label: string;
  tagline: string;
  icon: string;
  /** Landing route the hub tile opens. */
  landing: string;
  /** Route prefixes that belong to this module (for detecting the active one). */
  routes: string[];
  /** Tile gradient (from, to) + accent used on the hub card. */
  accent: { from: string; to: string; ink: string };
  items: ModuleNavItem[];
  /**
   * Keep this module off the hub's tile grid.
   *
   * It is still a module in every other sense — access is still checked
   * against it, the header and the sidebar still name it, and its routes
   * still work. This only says "do not offer it as a front door", for a
   * module people reach from inside another one rather than from the hub.
   */
  hiddenFromHub?: boolean;
}

export const MODULES: ModuleDef[] = [
  {
    id: "wms",
    label: "WMS",
    tagline: "The work dashboard for tasks, goals & the daily loop.",
    icon: "LayoutGrid",
    landing: "/",
    routes: ["/tasks", "/projects", "/weekly-goals", "/inbox", "/archived", "/search", "/documents"],
    accent: { from: "#0076D9", to: "#004F94", ink: "#0076D9" },
    items: [
      { href: "/", label: "Dashboard", icon: "LayoutDashboard" },
      // Daily Commitments (/tasks/agenda) is no longer in the menu. The page, its route and its data stay as they
      // are (the dashboard card and the G M shortcut still open it); Tasks keeps not matching it, so the Tasks item
      // is not shown as active there.
      { href: "/tasks", label: "Tasks", icon: "ListTodo", taskCount: true, notMatch: ["/tasks/agenda", "/tasks/kanban"] },
      { href: "/tasks/kanban", label: "Kanban", icon: "SquareKanban" },
      { href: "/weekly-goals", label: "Weekly Goals", icon: "Target" },
      // Outside every module's route prefixes on purpose: any signed-in person may read it.
      { href: "/glossary", label: "Glossary", icon: "BookOpen" },
      // Admin-only, matching the /archived page's own guard — it redirects
      // non-admins to /tasks, so a pill they can't use would be a dead end.
      {
        href: "/archived",
        label: "Archive",
        icon: "Archive",
        adminOnly: true,
        archivedCount: true,
      },
    ],
  },
  {
    id: "employees",
    label: "Employees",
    tagline: "Attendance, leave, salary, daily compliance & the team roster.",
    icon: "Users",
    landing: "/attendance",
    // The admin Salary section (/salary) moved to HR and Salary; the employee's own My Salary and Salary Slip stay here.
    routes: ["/attendance", "/my-salary", "/salary-slip", "/reimbursements", "/leave-approval", "/dcc"],
    accent: { from: "#12B3A0", to: "#0C7C6F", ink: "#0C7C6F" },
    items: [
      { href: "/attendance", label: "Attendance", icon: "CalendarCheck", notMatch: ["/attendance/dashboard", "/attendance/leave"] },
      { href: "/attendance/leave", label: "Apply for Leave", icon: "CalendarOff", notMatch: ["/attendance/leave/approvals"] },
      { href: "/attendance/leave/approvals", label: "Leave Approvals", icon: "CalendarCheck", requires: "leave.approvals.view" },
      // The admin Attendance Report (/attendance/dashboard) moved to HR and Salary at the same URL.
      // DCC — the daily KPI checklist. Sibling routes listed in notMatch so the
      // board pill doesn't stay lit on Team and Ranking, same pattern as Tasks.
      { href: "/dcc", label: "DCC", icon: "Gauge", notMatch: ["/dcc/dashboard", "/dcc/ranking"] },
      { href: "/dcc/dashboard", label: "DCC Dashboard", icon: "Users" },
      { href: "/my-salary", label: "My Salary", icon: "Wallet", requires: "employee.my_salary.view" },
      // The signed-in employee's own salary slips (statement + PDF per stored run). The template editor moved to HR and Salary.
      { href: "/salary-slip", label: "Salary Slip", icon: "ScrollText", requires: "employee.salary_slip.view" },
      { href: "/reimbursements", label: "Reimbursements", icon: "Receipt" },
    ],
  },
  {
    id: "sales",
    label: "Incentive Tracker",
    tagline: "Log your sales, track your incentive.",
    icon: "TrendingUp",
    landing: "/incentive",
    routes: ["/incentive", "/outstanding", "/record-reference", "/participant-breakthrough"],
    accent: { from: "#446DF1", to: "#2745B0", ink: "#2C4FE5" },
    items: [
      { href: "/incentive", label: "My Incentives", icon: "Award", notMatch: ["/incentive/sales", "/incentive/activity", "/incentive/history", "/incentive/admin", "/incentive/manage", "/incentive/category-a", "/incentive/category-b", "/incentive/category/"] },
      { href: "/incentive/sales", label: "My Sales", icon: "IndianRupee" },
      { href: "/incentive/activity", label: "Activity", icon: "Sparkles" },
      { href: "/incentive/history", label: "History", icon: "CalendarRange" },
      { href: "/incentive/admin", label: "Team", icon: "Users", adminOnly: true },
      // Incentive Management: Categories A–G in one place — Overview, Calculate Incentives, Review & Incentive
      // Approvals, Release & Payments, History & Reconciliation (/incentive/manage/*). Each category's own calculation
      // and approval screens keep their addresses (/incentive/category-a, /incentive/category-b,
      // /incentive/category/c…g) and light this entry. Admin-only in the rail as a courtesy; every page checks the
      // Incentive Calculation permissions on the server (a salesperson sees their approved amounts on My Incentives).
      { href: "/incentive/manage", label: "Incentive Management", icon: "Gauge", adminOnly: true, match: ["/incentive/category-a", "/incentive/category-b", "/incentive/category/"] },
      { href: "/outstanding", label: "Outstanding", icon: "Contact" },
    ],
  },
  {
    id: "training",
    label: "Training",
    tagline: "Material library, sessions, self-learning & feedback.",
    icon: "GraduationCap",
    landing: "/training",
    routes: ["/training"],
    accent: { from: "#419FCF", to: "#30789C", ink: "#30789C" },
    items: [
      // `notMatch` lists every sibling so the Library pill (which sits at the
      // module root) doesn't stay lit on all of them — same pattern as Tasks.
      {
        href: "/training",
        label: "Library",
        icon: "GraduationCap",
        notMatch: [
          "/training/calendar",
          "/training/self-learning",
          "/training/share",
          "/training/obligations",
          "/training/induction",
          "/training/feedback",
          "/training/dashboard",
          "/training/settings",
        ],
      },
      { href: "/training/calendar", label: "Calendar", icon: "CalendarDays" },
      { href: "/training/self-learning", label: "Self-Learning", icon: "BookOpen" },
      { href: "/training/share", label: "Share", icon: "Share2" },
      { href: "/training/obligations", label: "Obligations", icon: "Gauge" },
      { href: "/training/induction", label: "Induction", icon: "ListChecks" },
      { href: "/training/feedback", label: "Feedback", icon: "MessageSquare" },
      { href: "/training/dashboard", label: "Dashboard", icon: "LayoutDashboard" },
      { href: "/training/settings", label: "Settings", icon: "Settings", adminOnly: true },
    ],
  },
  {
    id: "masters",
    label: "Masters",
    tagline: "Products, customers & the reference data behind every quote.",
    icon: "Boxes",
    landing: "/masters",
    routes: ["/masters"],
    // Deliberately the WMS blue over a navy panel: Masters is reference data
    // for the same work, not a separate-feeling product.
    accent: { from: "#0076D9", to: "#004F94", ink: "#005096" },
    // Empty: Masters renders a left sidebar in its own route group rather than
    // the top pill row, because the list of masters grows (grade, tolerance,
    // condition, size…) and pills stop working past about six.
    items: [],
    // Off the hub: the masters are reference data reached while doing
    // something else, and Admin & Master Setup already opens the same
    // registers. A front door of its own put a tile on the landing page for
    // a place nobody starts their day in. The module itself is untouched —
    // /masters still works, and access is still governed by it.
    hiddenFromHub: true,
  },
  {
    id: "targets",
    label: "Targets & Forecasts",
    tagline: "Break the annual number down, then track it week by week.",
    icon: "Target",
    landing: "/targets",
    routes: ["/targets"],
    accent: { from: "#7C3AED", to: "#2C4FE5", ink: "#5B21B6" },
    // Left rail, same reasoning as Masters — Annual / Quarterly / Monthly /
    // Weekly / Dashboard / Hygiene is already six entries.
    items: [],
  },
  {
    id: "project",
    label: "Project",
    tagline: "Projects broken down to milestones, results and the actions that deliver them.",
    icon: "Waypoints",
    landing: "/project-plan",
    routes: ["/project-plan"],
    // The module's own red. Every other accent family is spoken for, and this
    // one lands on the rail's active row, the create boxes, selection, and the
    // "this row carries something" state on the attachment and link cells.
    accent: { from: "#E10600", to: "#A80400", ink: "#A80400" },
    // Left rail, same reasoning as Masters and Targets — Project Views /
    // Projects / Milestones / Results / Actions / Sub-Actions / Kanban is
    // seven entries, and a pill row stops being readable around six.
    items: [],
  },
  {
    id: "forms",
    label: "Forms",
    tagline: "Client KYC, masters and Tally ledgers.",
    icon: "FileText",
    // The overview: one tile per Forms section with its live record count.
    landing: "/forms",
    routes: ["/forms"],
    accent: { from: "#FB7185", to: "#BE123C", ink: "#BE123C" },
    // Left rail in its own route group, like Masters and Project Plan.
    items: [],
  },
  {
    id: "collection",
    label: "Collection",
    tagline: "Dashboard, party-wise tracker, master, commitments & logs.",
    icon: "HandCoins",
    landing: "/collection/dashboard",
    // The old home under Forms redirects here (next.config.ts), so an old link
    // is judged by this module too.
    routes: ["/collection", "/forms/collection"],
    accent: { from: "#419FCF", to: "#3A6597", ink: "#3A6597" },
    // Left rail in its own route group, like Masters, Targets and Project
    // Plan. Module access opens the door; what is shown inside is decided by
    // the collection.* Field Permissions, section by section, exactly as
    // before the module existed.
    items: [],
  },
  {
    id: "hr",
    label: "HR and Salary",
    tagline: "People policies, HR resources and salary.",
    icon: "BriefcaseBusiness",
    // Straight to Policies — with one entry there is nothing for a landing page
    // to add. Add a /hr page when a second section exists.
    landing: "/hr/policies",
    // Policies used to live at /salary/policy under Employees. That URL still
    // works (it redirects) and belongs to HR. The admin Salary section (/salary,
    // its employee report, payslip and export routes) moved here from
    // Employees at the same URLs, so the layout's module guard is HR and
    // Salary's; the section itself also needs the hr.salary.access permission
    // (lib/auth/salary-access.ts). /salary-slip and /my-salary stay in
    // Employees: moduleIdForPath matches "/salary" only as "/salary" or
    // "/salary/…", never "/salary-slip".
    // The Salary Slip Template editor (/salary-slip/template, its save action and PDF preview) moved here from
    // Employees at the same URL: the longest matching prefix wins over Employees' "/salary-slip", which keeps the
    // employee's own slips. The editor also needs the existing `salary.slip.template` permission.
    // The admin Attendance Report (/attendance/dashboard and its Excel / PDF exports) moved here from Employees at
    // the same URLs, the same way: the longest prefix wins over Employees' "/attendance", which keeps the employee's
    // own Attendance page, leave and approvals. It stays admin-only, as it always was.
    routes: ["/hr", "/salary/policy", "/salary", "/salary-slip/template", "/attendance/dashboard", "/attendance/export.xlsx", "/attendance/export.pdf"],
    accent: { from: "#D946EF", to: "#A21CAF", ink: "#86198F" },
    items: [
      { href: "/hr/policies", label: "Policies", icon: "ScrollText" },
      { href: "/hr/help-desk", label: "HR Help Desk", icon: "MessageSquare" },
      { href: "/hr/attendance-import", label: "Attendance Import", icon: "CalendarDays" },
      { href: "/hr/attendance-correction", label: "Attendance Correction", icon: "CalendarCheck" },
      // Moved from Employees ("Att Report"). Admin-only as before; the page, its actions and exports also need the HR and Salary module.
      { href: "/attendance/dashboard", label: "Attendance Report", icon: "CalendarRange", adminOnly: true },
      // Shown only with the Salary section permission; the pages and actions check it again (with the module).
      // notMatch: "/salary-slip/template" starts with "/salary" but is its own item below.
      { href: "/salary", label: "Salary", icon: "IndianRupee", requires: "hr.salary.access", notMatch: ["/salary/policy", "/salary-slip"] },
      // Shown only with the existing salary slip template permission; the page, save and preview check it again (with the module).
      { href: "/salary-slip/template", label: "Salary Slip Template", icon: "ScrollText", requires: "salary.slip.template" },
      {
        href: PRE_INTERVIEW_BASE,
        label: "Pre-Interview",
        icon: "Contact",
        requires: "hr.manage",
        children: PRE_INTERVIEW_SECTIONS.map((s) => ({
          href: preInterviewHref(s.slug),
          label: s.label,
          icon: "ListChecks",
          num: null,
        })),
      },
      {
        href: POST_INTERVIEW_BASE,
        label: "Post-Interview",
        icon: "ScrollText",
        requires: "hr.manage",
        children: POST_INTERVIEW_SECTIONS.map((s) => ({
          href: postInterviewHref(s.slug),
          label: s.label,
          icon: "ListChecks",
          num: s.num,
        })),
      },
      {
        href: POST_APPOINTMENT_BASE,
        label: "Post-Appointment",
        icon: "ListChecks",
        children: POST_APPOINTMENT_SECTIONS.map((s) => ({
          href: postAppointmentHref(s.slug),
          label: s.label,
          // Everyone fills their own onboarding form; the rest is about other people.
          requires: s.slug === "onboarding-form" ? undefined : "hr.manage",
          // The company's numbering: 2–8; Candidate Records and the Onboarding Form carry none.
          num: s.slug === "candidate-records" || s.slug === "onboarding-form" ? null : undefined,
          icon: "ListChecks",
        })),
      },
      {
        href: DURING_EMPLOYMENT_BASE,
        label: "During Employment",
        icon: "Users",
        children: DURING_EMPLOYMENT_SECTIONS.map((s, i) => ({
          href: duringEmploymentHref(s.slug),
          label: s.label,
          requires: s.slug === "declaration-status" || s.slug === "induction" ? undefined : "hr.manage",
          // Numbering carries on from Post-Appointment: 9–13, after the two unnumbered entries.
          num: i < 2 ? null : String(i + 7),
          icon: "ListChecks",
        })),
      },
      {
        href: APPRAISAL_LETTERS_BASE,
        label: "Appraisal Letters",
        icon: "Award",
        children: APPRAISAL_LETTER_SECTIONS.map((s) => ({
          href: appraisalLetterHref(s.slug),
          label: s.label,
          requires: "hr.manage",
          icon: "ListChecks",
          num: s.num,
        })),
      },
      {
        href: EXIT_BASE,
        label: "Exit",
        icon: "Archive",
        children: EXIT_SECTIONS.map((s) => ({
          href: exitHref(s.slug),
          label: s.label,
          requires: "hr.manage",
          icon: "ListChecks",
          num: s.num,
        })),
      },
      { href: "/hr/dashboard", label: "HR Dashboard", icon: "LayoutDashboard", requires: "hr.manage" },
      { href: "/hr/directory", label: "Directory", icon: "Users", requires: "hr.manage" },
      { href: "/hr/holidays", label: "Holiday List", icon: "CalendarDays" },
      { href: "/hr/records", label: "HR Record", icon: "Contact", requires: "hr.manage" },
      { href: "/hr/address-book", label: "Address Book", icon: "BookOpen", requires: "hr.manage" },
      { href: "/hr/assets", label: "Asset Register", icon: "FolderKanban", requires: "hr.manage" },
      { href: "/hr/kpi", label: "KPI Management", icon: "Target", requires: "hr.manage" },
      { href: "/hr/filled-forms", label: "All Filled Forms", icon: "ListTodo", requires: "hr.manage" },
      { href: "/hr/backup", label: "Records Backup", icon: "Archive", requires: "hr.manage" },
    ],
  },
];

export const MODULE_IDS: ModuleId[] = MODULES.map((m) => m.id);

/**
 * Like `moduleForPath` but honest about misses: returns null for routes that
 * belong to no module (/hub, /profile, /admin/*) instead of silently falling
 * back to WMS.  The access guard uses this — a fallback would mean denying WMS
 * also denied the hub itself, which redirects to the hub, which loops.
 */
export function moduleIdForPath(pathname: string): ModuleId | null {
  if (pathname === "/") return "wms";
  let best: ModuleId | null = null;
  let bestLen = 0;
  for (const m of MODULES) {
    for (const r of [m.landing, ...m.routes]) {
      if (r === "/") continue;
      if ((pathname === r || pathname.startsWith(r + "/")) && r.length > bestLen) {
        best = m.id;
        bestLen = r.length;
      }
    }
  }
  return best;
}

/** Resolve which module a pathname belongs to (defaults to WMS). */
export function moduleForPath(pathname: string): ModuleDef {
  // Longest matching route prefix wins so /attendance/dashboard maps to
  // employees, not WMS's "/" fallback.
  let best: ModuleDef = MODULES[0]!;
  let bestLen = -1;
  for (const m of MODULES) {
    for (const r of [m.landing, ...m.routes]) {
      if (r === "/") continue;
      if ((pathname === r || pathname.startsWith(r + "/") || pathname.startsWith(r)) && r.length > bestLen) {
        best = m;
        bestLen = r.length;
      }
    }
  }
  // Exact dashboard root is WMS.
  if (pathname === "/") return MODULES[0]!;
  return best;
}

/** Every permission key a nav item depends on, so the server resolves them once per request. */
export const NAV_REQUIRED_CAPABILITIES: readonly string[] = [
  ...new Set(MODULES.flatMap((m) => m.items.flatMap((i) => [i.requires, ...(i.children ?? []).map((c) => c.requires)])).filter((k): k is string => Boolean(k))),
];
