import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  MODULE_CODE_DEFAULTS,
  resolveModuleAccess,
  type ResolvedGrants,
} from "@/lib/access/modules";
import { MODULES, MODULE_IDS, moduleForPath, moduleIdForPath } from "@/lib/nav-modules";

const NONE: ResolvedGrants = { everyone: {}, department: {}, employee: {} };
const STAFF = { isAdmin: false, isSuperAdmin: false };
const ADMIN = { isAdmin: true, isSuperAdmin: false };
const root = (p: string) => path.resolve(__dirname, "../..", p);
const read = (p: string) => readFileSync(root(p), "utf8");

describe("the HR module", () => {
  const hr = MODULES.find((m) => m.id === "hr")!;

  it("is registered once, last, as HR and Salary, with Policies, HR Help Desk, Attendance Import, Attendance Correction, Attendance Report, Salary, then the Pre-Interview to Exit groups and the HR tools", () => {
    expect(MODULE_IDS.filter((id) => id === "hr")).toHaveLength(1);
    expect(MODULES[MODULES.length - 1]!.id).toBe("hr");
    expect(hr.label).toBe("HR and Salary");
    expect(hr.items.map((i) => [i.label, i.href])).toEqual([
      ["Policies", "/hr/policies"],
      ["HR Help Desk", "/hr/help-desk"],
      ["Attendance Import", "/hr/attendance-import"],
      ["Attendance Correction", "/hr/attendance-correction"],
      ["Attendance Report", "/attendance/dashboard"],
      ["Salary", "/salary"],
      ["Salary Slip Template", "/salary-slip/template"],
      ["Pre-Interview", "/hr/pre-interview"],
      ["Post-Interview", "/hr/post-interview"],
      ["Post-Appointment", "/hr/post-appointment"],
      ["During Employment", "/hr/during-employment"],
      ["Appraisal Letters", "/hr/appraisal-letters"],
      ["Exit", "/hr/exit"],
      ["HR Dashboard", "/hr/dashboard"],
      ["Directory", "/hr/directory"],
      ["Holiday List", "/hr/holidays"],
      ["HR Record", "/hr/records"],
      ["Address Book", "/hr/address-book"],
      ["Asset Register", "/hr/assets"],
      ["KPI Management", "/hr/kpi"],
      ["All Filled Forms", "/hr/filled-forms"],
      ["Records Backup", "/hr/backup"],
    ]);
    expect(hr.landing).toBe("/hr/policies");
    // Not hidden: it gets a hub tile like the other modules.
    expect(hr.hiddenFromHub).toBeUndefined();
  });

  it("renames only HR (to HR and Salary) and duplicates no module", () => {
    expect(MODULES.map((m) => m.label)).toEqual([
      "WMS", "Employees", "Incentive Tracker", "Training", "Masters",
      "Targets & Forecasts", "Project", "Forms", "Collection", "HR and Salary",
    ]);
    expect(new Set(MODULE_IDS).size).toBe(MODULE_IDS.length);
  });

  it("owns /hr/*, the old /salary/policy URL, the whole Salary section and the Salary Slip Template editor at their same URLs; My Salary and Salary Slip stay in Employees", () => {
    expect(moduleIdForPath("/hr/policies")).toBe("hr");
    expect(moduleIdForPath("/salary/policy")).toBe("hr");
    for (const p of ["/salary", "/salary/import", "/salary/employee", "/salary/employee/abc", "/salary/payslip/abc", "/salary/export.xlsx", "/salary-slip/template", "/salary-slip/template/preview", "/attendance/dashboard", "/attendance/export.xlsx", "/attendance/export.pdf"]) {
      expect(moduleIdForPath(p), p).toBe("hr");
    }
    for (const p of ["/salary-slip", "/my-salary", "/my-salary/statement/abc", "/attendance", "/attendance/leave", "/attendance/leave/approvals"]) {
      expect(moduleIdForPath(p), p).toBe("employees");
      expect(moduleForPath(p).id, p).toBe("employees");
    }
    expect(moduleForPath("/salary").id).toBe("hr");
    // The rail follows the same rule, so the right items light up.
    expect(moduleForPath("/hr/policies").id).toBe("hr");
    expect(moduleForPath("/attendance").id).toBe("employees");
  });
});

describe("HR access does not widen anyone's access", () => {
  it("is closed to staff by default, exactly as Employees (where Policies used to live) is", () => {
    expect(MODULE_CODE_DEFAULTS.hr).toBe(false);
    expect(MODULE_CODE_DEFAULTS.hr).toBe(MODULE_CODE_DEFAULTS.employees);
    expect(resolveModuleAccess("hr", STAFF, NONE)).toEqual({ allowed: false, source: "default" });
  });

  it("lets admins in through the admin bypass, as for Employees", () => {
    expect(resolveModuleAccess("hr", ADMIN, NONE).allowed).toBe(true);
    expect(resolveModuleAccess("employees", ADMIN, NONE).allowed).toBe(true);
  });

  it("can be granted per person or department like any module, and an org-wide deny still applies to staff", () => {
    expect(resolveModuleAccess("hr", STAFF, { ...NONE, employee: { hr: true } }).allowed).toBe(true);
    expect(resolveModuleAccess("hr", STAFF, { ...NONE, department: { hr: true } }).allowed).toBe(true);
    expect(resolveModuleAccess("hr", STAFF, { ...NONE, everyone: { hr: false } }).allowed).toBe(false);
  });

  it("an Employees grant does not open HR (and an HR grant does not open Employees)", () => {
    const grants: ResolvedGrants = { ...NONE, employee: { employees: true } };
    expect(resolveModuleAccess("hr", STAFF, grants).allowed).toBe(false);
    const hrOnly: ResolvedGrants = { ...NONE, employee: { hr: true } };
    expect(resolveModuleAccess("employees", STAFF, hrOnly).allowed).toBe(false);
  });
});

describe("Policies under HR", () => {
  it("serves the existing page from /hr/policies, unchanged in what it does", () => {
    const page = read("app/(app)/hr/policies/page.tsx");
    // The same queries and signing component, and ONE publish form (admins only).
    expect(page).toMatch(/getCurrentPolicy/);
    expect(page.match(/<PolicyUploadForm/g)).toHaveLength(1);
    expect(page).toContain("me.isAdmin ? <PolicyUploadForm");
    expect(page).toMatch(/SignaturePad/);
    // Same guard it always had: any signed-in user may read; only admins see consent status / upload.
    expect(page).toMatch(/requireUser\(\)/);
    expect(page).toMatch(/me\.isAdmin/);
  });

  it("keeps the old URL working by redirecting it, with no data or logic of its own", () => {
    const old = read("app/(app)/salary/policy/page.tsx");
    expect(old).toMatch(/redirect\("\/hr\/policies"/);
    expect(old).not.toMatch(/getCurrentPolicy|requireUser|db\./);
  });

  it("moved the server actions with the page and kept their admin/user guards", () => {
    expect(existsSync(root("app/(app)/hr/policies/actions.ts"))).toBe(true);
    expect(existsSync(root("app/(app)/salary/policy/actions.ts"))).toBe(false);
    const actions = read("app/(app)/hr/policies/actions.ts");
    expect(actions).toMatch(/const PATH = "\/hr\/policies"/);
    expect(actions).toMatch(/requireAdmin\(\)/); // upload stays admin-only
    expect(actions).toMatch(/requireUser\(\)/); // consent stays per signed-in user
    // Nothing still imports the old location.
    for (const f of ["components/salary/policy-upload-form.tsx", "components/salary/signature-pad.tsx"]) {
      expect(read(f)).toMatch(/@\/app\/\(app\)\/hr\/policies\/actions/);
      expect(read(f)).not.toMatch(/salary\/policy\/actions/);
    }
  });

  it("is a hub tile after Admin and Forms, so it is the ninth on a full hub", () => {
    const hub = read("app/(app)/hub/page.tsx");
    expect(hub).toMatch(/m\.id !== "hr"/);
    expect(hub.indexOf('key: "forms"')).toBeGreaterThan(0);
    expect(hub.indexOf("hrModule && access.hr?.allowed")).toBeGreaterThan(hub.indexOf('key: "forms"'));
  });
});
