// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

// My Salary Access and Salary Slip Access (Admin & Master Setup → Field Permissions): the menu, the pages, the
// statement and the PDF. Grants are resolved by the real resolver, per employee; session and loaders are mocked.
vi.setConfig({ testTimeout: 30_000 });
const h = vi.hoisted(() => ({
  me: { id: "emp-a", name: "Alpha", email: "a@example.test", isAdmin: false, isActive: true, timezone: "Asia/Kolkata" },
  /** Field Permissions overrides set for one person, by employee id. */
  grants: {} as Record<string, Record<string, boolean>>,
  superAdmin: false,
  owner: "emp-a",
  reads: 0,
}));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  usePathname: () => "/attendance",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/auth/current", () => ({ requireUser: async () => h.me, getCurrentEmployee: async () => h.me }));
vi.mock("@/lib/auth/module-access", () => ({ canAccessModule: async () => false }));
vi.mock("@/lib/auth/field-access", async () => {
  const { PERMISSION_FIELDS } = await import("@/db/enums");
  const { resolveFieldAccess } = await import("@/lib/access/field-permissions");
  return {
    getMyFieldAccess: async () => {
      const grants = { everyone: {}, department: {}, employee: h.grants[h.me.id] ?? {} };
      const who = { isAdmin: h.me.isAdmin, isSuperAdmin: h.superAdmin };
      return Object.fromEntries(PERMISSION_FIELDS.map((f) => [f.key, resolveFieldAccess(f.key, who, grants)]));
    },
  };
});
vi.mock("@/lib/queries/salary", () => ({
  getRun: async () => ({ id: "r", employeeId: h.owner, month: "2026-10", createdAt: new Date() }),
  listRunsForEmployee: async () => (h.reads++, []),
}));
vi.mock("@/lib/salary/my-salary", () => ({ loadMySalary: async () => (h.reads++, null) }));
vi.mock("@/lib/queries/salary-slip-templates", () => ({ templateForRun: async () => (h.reads++, null) }));
vi.mock("@/lib/queries/org-settings", () => ({ getOrgSettings: async () => (h.reads++, {}) }));
vi.mock("@/components/layout/header", () => ({ DashboardHeader: () => null }));
vi.mock("@/components/layout/rail-group", () => ({ RailGroup: () => null }));
vi.mock("@/app/(app)/salary/actions", () => ({ recalculateEmployeeRun: vi.fn() }));

import { permissionFieldDef } from "@/db/enums";
import { NAV_REQUIRED_CAPABILITIES } from "@/lib/nav-modules";
import { canOpenSlip, canViewOwnSalary, MY_SALARY_PERMISSION as MY, SALARY_SLIP_PERMISSION as SLIP } from "@/lib/auth/salary-access";
import { getMyFieldAccess } from "@/lib/auth/field-access";
import { AppSidebar } from "@/components/layout/app-sidebar";
import MySalaryPage from "@/app/(app)/my-salary/page";
import SalarySlipPage from "@/app/(app)/salary-slip/page";
import StatementPage from "@/app/(app)/my-salary/statement/[runId]/page";
import { GET as payslip } from "@/app/(app)/salary/payslip/[runId]/route";

const RUN = "11111111-1111-4111-8111-111111111111";
const sp = () => Promise.resolve({});
const pdf = () => payslip(new Request("http://wms.test"), { params: Promise.resolve({ runId: RUN }) });
const statement = () => StatementPage({ params: Promise.resolve({ runId: RUN }), searchParams: sp() });
const menu = async () => {
  const access = await getMyFieldAccess();
  const held = NAV_REQUIRED_CAPABILITIES.filter((k) => access[k]?.allowed);
  render(<AppSidebar activeTasks={0} archivedTasks={0} isAdmin={h.me.isAdmin} capabilities={held} />);
  const shown = ["My Salary", "Salary Slip"].filter((name) => screen.queryByRole("link", { name }));
  cleanup();
  return shown;
};

beforeEach(() => {
  h.me = { ...h.me, id: "emp-a", isAdmin: false };
  h.grants = {};
  h.superAdmin = false;
  h.owner = "emp-a";
  h.reads = 0;
});
afterEach(cleanup);

describe("own-salary permissions", () => {
  it("are two configurable rows, allowed until denied, and both are resolved for the menu", async () => {
    for (const key of [MY, SLIP]) {
      expect(permissionFieldDef(key)).toMatchObject({ group: "Employees", defaultAllowed: true });
      expect(NAV_REQUIRED_CAPABILITIES).toContain(key);
    }
    expect(await menu()).toEqual(["My Salary", "Salary Slip"]);
    await expect(MySalaryPage({ searchParams: sp() })).rejects.not.toThrow("NEXT_NOT_FOUND"); // past the guard
    expect((await SalarySlipPage({ searchParams: sp() })).type).toBeTruthy();
  });

  it("My Salary denied: hidden and 404 before any salary is read; Salary Slip is untouched", async () => {
    h.grants["emp-a"] = { [MY]: false };
    expect(await menu()).toEqual(["Salary Slip"]);
    await expect(MySalaryPage({ searchParams: sp() })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(h.reads).toBe(0);
    expect(await canViewOwnSalary(h.me, SLIP)).toBe(true);
    expect(await canOpenSlip(h.me, "emp-a")).toBe(true);
  });

  it("Salary Slip denied: hidden, and the list, statement and PDF are all refused; My Salary is untouched", async () => {
    h.grants["emp-a"] = { [SLIP]: false };
    expect(await menu()).toEqual(["My Salary"]);
    await expect(SalarySlipPage({ searchParams: sp() })).rejects.toThrow("NEXT_NOT_FOUND");
    await expect(statement()).rejects.toThrow("NEXT_NOT_FOUND");
    expect((await pdf()).status).toBe(403);
    expect(h.reads).toBe(0);
    expect(await canViewOwnSalary(h.me, MY)).toBe(true);
  });

  it("a grant never opens another employee's slip", async () => {
    h.grants["emp-a"] = { [MY]: true, [SLIP]: true };
    h.owner = "emp-b";
    await expect(statement()).rejects.toThrow("NEXT_NOT_FOUND");
    expect((await pdf()).status).toBe(403);
  });

  it("a Deny holds for admins and super-admins too, and affects only that person", async () => {
    h.grants["emp-a"] = { [MY]: false, [SLIP]: false };
    h.me = { ...h.me, isAdmin: true };
    h.superAdmin = true;
    expect(await canViewOwnSalary(h.me, MY)).toBe(false);
    expect(await canViewOwnSalary(h.me, SLIP)).toBe(false);
    h.me = { ...h.me, id: "emp-b", isAdmin: false };
    h.superAdmin = false;
    expect(await menu()).toEqual(["My Salary", "Salary Slip"]);
  });
});
