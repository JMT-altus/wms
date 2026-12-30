// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// Salary moved from Employees to HR and Salary, behind its own permission ("HR and Salary — Salary section access",
// key hr.salary.access). Checked here: the registry row and how it resolves (admins keep their access by default, an
// explicit deny wins, staff need a grant, HR access and Salary access are independent); the matrix shows the row and
// an administrator can set it per person; the menus; the server guard; the Excel export route; and that every Salary
// page and action uses the guard. Session, module access and the matrix's actions are mocked; nothing touches a database.
vi.setConfig({ testTimeout: 30_000 });
const h = vi.hoisted(() => ({
  pathname: "/salary",
  me: null as null | Record<string, unknown>,
  /** HR and Salary module / Salary permission; undefined = the default with no grants (admins yes, staff no). */
  hrModule: undefined as undefined | boolean,
  salaryCap: undefined as undefined | boolean,
  set: vi.fn(),
  clear: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  usePathname: () => h.pathname,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/auth/current", () => ({
  requireUser: async () => {
    if (!h.me) throw new Error("NEXT_REDIRECT");
    return h.me;
  },
  getCurrentEmployee: async () => h.me,
}));
const isAdmin = () => (h.me as { isAdmin?: boolean } | null)?.isAdmin === true;
vi.mock("@/lib/auth/module-access", () => ({ canAccessModule: async (m: string) => m === "hr" && (h.hrModule ?? isAdmin()) }));
vi.mock("@/lib/auth/field-access", () => ({ getMyFieldAccess: async () => ({ "hr.salary.access": { allowed: h.salaryCap ?? isAdmin(), source: "default" } }) }));
vi.mock("@/lib/queries/salary", () => ({ listRunsForMonth: async () => [] }));
vi.mock("@/components/layout/rail-group", () => ({ RailGroup: () => null }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/app/(masters)/master-setup/actions", () => ({
  setFieldPermission: (...x: unknown[]) => h.set(...x),
  clearFieldSubject: (...x: unknown[]) => h.clear(...x),
}));

import { permissionFieldDef } from "@/db/enums";
import { resolveFieldAccess, type ResolvedFieldGrants } from "@/lib/access/field-permissions";
import { resolveModuleAccess } from "@/lib/access/modules";
import { MODULES, NAV_REQUIRED_CAPABILITIES } from "@/lib/nav-modules";
import { canAccessSalarySection, requireSalaryAccess, requireSalaryPage, SALARY_SECTION_PERMISSION } from "@/lib/auth/salary-access";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { FieldAccessManager } from "@/components/admin/master/field-access-manager";
import { GET as exportXlsx } from "@/app/(app)/salary/export.xlsx/route";

const KEY = "hr.salary.access";
const LABEL = "HR and Salary — Salary section access";
const NONE: ResolvedFieldGrants = { everyone: {}, department: {}, employee: {} };
const STAFF = { isAdmin: false, isSuperAdmin: false };
const ADMIN = { isAdmin: true, isSuperAdmin: false };
const SUPER = { isAdmin: true, isSuperAdmin: true };
const staffUser = { id: "emp-s", name: "Staff One", email: "s@example.test", isAdmin: false, isActive: true };
const adminUser = { id: "emp-a", name: "Admin One", email: "a@example.test", isAdmin: true, isActive: true };
const root = (p: string) => path.resolve(__dirname, "../..", p);
const read = (p: string) => readFileSync(root(p), "utf8");

beforeEach(() => {
  h.pathname = "/salary";
  h.me = null;
  h.hrModule = undefined;
  h.salaryCap = undefined;
  h.set.mockReset();
});
afterEach(cleanup);

describe("the permission (Admin & Master Setup → Field Permissions)", () => {
  it("is one registry row, under its own HR and Salary heading, configurable by administrators (not super-admin-only)", () => {
    expect(SALARY_SECTION_PERMISSION).toBe(KEY);
    const def = permissionFieldDef(KEY)!;
    expect(def).toMatchObject({ key: KEY, label: LABEL, group: "HR and Salary", defaultAllowed: false });
    expect((def as { sensitive?: boolean }).sensitive).toBeUndefined();
    expect((def as { adminBypass?: boolean }).adminBypass).toBeUndefined(); // admins keep the access they had
  });

  it("admins and super-admins have it by default (Salary was admin-only); staff need a grant; an explicit deny beats the admin default", () => {
    expect(resolveFieldAccess(KEY, STAFF, NONE).allowed).toBe(false);
    expect(resolveFieldAccess(KEY, ADMIN, NONE)).toEqual({ allowed: true, source: "admin" });
    expect(resolveFieldAccess(KEY, SUPER, NONE)).toEqual({ allowed: true, source: "super-admin" });
    expect(resolveFieldAccess(KEY, STAFF, { ...NONE, employee: { [KEY]: true } })).toEqual({ allowed: true, source: "employee" });
    expect(resolveFieldAccess(KEY, STAFF, { ...NONE, department: { [KEY]: true } })).toEqual({ allowed: true, source: "department" });
    expect(resolveFieldAccess(KEY, ADMIN, { ...NONE, employee: { [KEY]: false } })).toEqual({ allowed: false, source: "employee" });
    expect(resolveFieldAccess(KEY, ADMIN, { ...NONE, department: { [KEY]: false } })).toEqual({ allowed: false, source: "department" });
  });

  it("HR access and Salary access are separate: neither grant implies the other", () => {
    const hrGranted = { everyone: {}, department: {}, employee: { hr: true } };
    expect(resolveModuleAccess("hr", STAFF, hrGranted).allowed).toBe(true);
    expect(resolveFieldAccess(KEY, STAFF, NONE).allowed).toBe(false); // HR granted, Salary not
    expect(resolveFieldAccess(KEY, STAFF, { ...NONE, employee: { [KEY]: true } }).allowed).toBe(true);
    expect(resolveModuleAccess("hr", STAFF, { everyone: {}, department: {}, employee: {} }).allowed).toBe(false); // Salary granted, HR not
  });

  it("appears in the matrix under HR and Salary; an administrator can allow and deny it per person", async () => {
    const asha = { id: "11111111-1111-4111-8111-111111111111", name: "Asha", email: "asha@example.test", isAdmin: false, isSuperAdmin: false };
    render(<FieldAccessManager matrix={{ people: [asha], departments: [], grants: [], legacyDepartmentSensitiveGrants: [] }} canManageSensitive={false} />);
    expect(screen.getByRole("rowheader", { name: "HR and Salary" })).toBeTruthy();
    const row = () => within(screen.getByRole("table")).getByText(LABEL).closest("tr")!;
    expect(within(row()).queryByText("Sensitive")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "One person" }));
    fireEvent.change(screen.getByRole("combobox"), { target: { value: asha.id } });
    expect(within(row()).getByText("Not allowed")).toBeTruthy(); // staff: off until granted
    const button = (level: "Allow" | "Deny") => within(row()).getByRole("button", { name: `${level}: ${LABEL}`, hidden: true }) as HTMLButtonElement;
    expect(button("Allow").disabled).toBe(false); // a plain administrator may set it
    h.set.mockResolvedValue({ ok: true });
    await act(async () => {
      fireEvent.click(button("Allow"));
    });
    expect(h.set).toHaveBeenLastCalledWith(KEY, "employee", asha.id, true);
    await act(async () => {
      fireEvent.click(button("Deny"));
    });
    expect(h.set).toHaveBeenLastCalledWith(KEY, "employee", asha.id, false);
  });
});

describe("navigation", () => {
  const employees = MODULES.find((m) => m.id === "employees")!;
  const hr = MODULES.find((m) => m.id === "hr")!;

  it("Salary is no longer an Employees item; it is an HR and Salary item that needs the permission", () => {
    expect(employees.items.some((i) => i.href === "/salary")).toBe(false);
    expect(employees.items.map((i) => i.label)).toEqual(expect.arrayContaining(["My Salary", "Salary Slip"]));
    expect(hr.label).toBe("HR and Salary");
    expect(hr.items.find((i) => i.href === "/salary")).toMatchObject({ label: "Salary", requires: KEY });
    expect(hr.items.find((i) => i.href === "/salary")!.adminOnly).toBeUndefined();
    expect(NAV_REQUIRED_CAPABILITIES).toContain(KEY);
  });

  it("the HR and Salary rail shows Salary only to holders of the permission; the other HR items are unaffected", () => {
    h.pathname = "/salary";
    render(<AppSidebar activeTasks={0} archivedTasks={0} isAdmin={false} capabilities={[KEY]} />);
    expect(screen.getByRole("link", { name: "Salary" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Policies" })).toBeTruthy();
    cleanup();
    render(<AppSidebar activeTasks={0} archivedTasks={0} isAdmin capabilities={[]} />);
    expect(screen.queryByRole("link", { name: "Salary" })).toBeNull(); // an admin denied the permission
    expect(screen.getByRole("link", { name: "Policies" })).toBeTruthy();
  });

  it("the Employees rail keeps My Salary and Salary Slip, without Salary", () => {
    h.pathname = "/salary-slip";
    render(<AppSidebar activeTasks={0} archivedTasks={0} isAdmin capabilities={[KEY, "employee.my_salary.view", "employee.salary_slip.view"]} />);
    expect(screen.getByRole("link", { name: "My Salary" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Salary Slip" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Salary" })).toBeNull();
  });
});

describe("the server guard (lib/auth/salary-access.ts)", () => {
  it("needs BOTH the HR and Salary module and the permission, for an active signed-in employee", async () => {
    expect(await canAccessSalarySection(null)).toBe(false);
    expect(await canAccessSalarySection({ ...adminUser, isActive: false })).toBe(false);
    h.me = staffUser;
    expect(await canAccessSalarySection(staffUser)).toBe(false);
    h.hrModule = true;
    expect(await canAccessSalarySection(staffUser)).toBe(false); // HR access alone
    h.hrModule = false;
    h.salaryCap = true;
    expect(await canAccessSalarySection(staffUser)).toBe(false); // permission without the module
    h.hrModule = true;
    expect(await canAccessSalarySection(staffUser)).toBe(true);
    h.me = adminUser;
    h.hrModule = undefined;
    h.salaryCap = undefined;
    expect(await canAccessSalarySection(adminUser)).toBe(true); // admins, by default, as before the move
    h.salaryCap = false;
    expect(await canAccessSalarySection(adminUser)).toBe(false);
    h.salaryCap = undefined;
    h.hrModule = false;
    expect(await canAccessSalarySection(adminUser)).toBe(false); // an admin denied the HR and Salary module
  });

  it("actions get 'Forbidden', pages a 404, before anything is read", async () => {
    h.me = staffUser;
    await expect(requireSalaryAccess()).rejects.toThrow("Forbidden");
    await expect(requireSalaryPage()).rejects.toThrow("NEXT_NOT_FOUND");
    h.me = adminUser;
    await expect(requireSalaryAccess()).resolves.toBe(adminUser);
    await expect(requireSalaryPage()).resolves.toBe(adminUser);
  });
});

describe("routes and actions", () => {
  const get = () => exportXlsx(new Request("http://wms.test/salary/export.xlsx?month=2026-11"));

  it("the Excel export (a route handler, outside the layout's module guard) checks Salary access itself", async () => {
    h.me = staffUser;
    expect((await get()).status).toBe(403);
    h.hrModule = true;
    h.salaryCap = true;
    const ok = await get();
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toMatch(/spreadsheetml/);
    h.me = adminUser;
    h.hrModule = undefined;
    h.salaryCap = undefined;
    expect((await get()).status).toBe(200);
    h.salaryCap = false;
    expect((await get()).status).toBe(403);
  });

  it("every Salary action checks Salary access first, and no admin-only check is left in the section", () => {
    for (const [file, count] of [["app/(app)/salary/actions.ts", 5], ["app/(app)/salary/import/actions.ts", 3]] as const) {
      const src = read(file);
      expect(src.match(/= await requireSalaryAccess\(\);/g), file).toHaveLength(count);
      expect(src, file).not.toMatch(/requireAdmin/);
    }
    for (const file of ["app/(app)/salary/page.tsx", "app/(app)/salary/employee/page.tsx", "app/(app)/salary/employee/[employeeId]/page.tsx"]) {
      expect(read(file), file).toMatch(/await requireSalaryPage\(\);/);
      expect(read(file), file).not.toMatch(/requireAdmin/);
    }
    // Statements and payslips share one rule: your own with Salary Slip Access, anyone's with this section.
    expect(read("app/(app)/salary/payslip/[runId]/route.ts")).toMatch(/!\(await canOpenSlip\(me, run\.employeeId\)\)/);
    expect(read("app/(app)/my-salary/statement/[runId]/page.tsx")).toMatch(/!\(await canOpenSlip\(me, run\.employeeId\)\)/);
  });

  it("Salary keeps its URLs and its one implementation — nothing was copied under /hr", () => {
    for (const f of ["app/(app)/salary/page.tsx", "app/(app)/salary/employee/page.tsx", "app/(app)/salary/employee/[employeeId]/page.tsx", "app/(app)/salary/export.xlsx/route.ts", "app/(app)/salary/payslip/[runId]/route.ts"]) {
      expect(existsSync(root(f)), f).toBe(true);
    }
    expect(existsSync(root("app/(app)/hr/salary"))).toBe(false);
  });
});
