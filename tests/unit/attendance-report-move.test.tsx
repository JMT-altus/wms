// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";

// The admin Attendance Report ("Att Report", /attendance/dashboard) moved from Employees to HR and Salary at the same
// URL, with its Excel / PDF exports. Access stays what it was — admin only — and is now checked against the HR and Salary
// module (Admin → Access) on the page, its actions and both exports. Session, module access and the attendance reads are
// mocked; nothing touches a database, and no attendance rule is involved.
vi.setConfig({ testTimeout: 30_000 });
const h = vi.hoisted(() => ({
  pathname: "/attendance/dashboard",
  me: null as null | { id: string; name: string; email: string; isAdmin: boolean; isActive: boolean; timezone: string },
  modules: [] as string[],
  dashboard: vi.fn(),
  monthStatus: vi.fn(),
  compOff: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_cache: (f: unknown) => f, updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => h.pathname,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  redirect: (to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/auth/current", () => ({
  requireUser: async () => {
    if (!h.me) throw new Error("NEXT_REDIRECT /login");
    return h.me;
  },
  requireAdmin: async () => {
    if (!h.me) throw new Error("NEXT_REDIRECT /login");
    if (!h.me.isAdmin) throw new Error("Forbidden");
    return h.me;
  },
  getCurrentEmployee: async () => h.me,
}));
vi.mock("@/lib/auth/module-access", () => ({
  canAccessModule: async (m: string) => h.modules.includes(m),
  requireModuleAccess: async (m: string) => {
    if (!h.modules.includes(m)) throw new Error(`NEXT_REDIRECT /hub?denied=${m}`);
    return h.me;
  },
}));
vi.mock("@/lib/queries/attendance-status", () => ({
  getMonthDashboard: (...a: unknown[]) => h.dashboard(...a),
  getEmployeeMonthStatus: (...a: unknown[]) => h.monthStatus(...a),
}));
vi.mock("@/lib/queries/comp-off", () => ({ listCompOff: (...a: unknown[]) => h.compOff(...a), hasInPunchOn: async () => true }));
vi.mock("@/lib/queries/holidays", () => ({ listHolidayDateSet: async () => new Set<string>() }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitOrError: () => null }));
vi.mock("@/lib/db", () => ({
  get db() {
    throw new Error("the database must not be reached");
  },
}));
vi.mock("@/components/layout/header", () => ({ DashboardHeader: () => null }));
vi.mock("@/components/layout/rail-group", () => ({ RailGroup: () => null }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { MODULES, moduleForPath, moduleIdForPath } from "@/lib/nav-modules";
import { isLightChrome } from "@/lib/chrome-theme";
import { AppSidebar } from "@/components/layout/app-sidebar";
import AttendanceReportPage from "@/app/(app)/attendance/dashboard/page";
import * as reportActions from "@/app/(app)/attendance/dashboard/actions";
import { GET as exportXlsx } from "@/app/(app)/attendance/export.xlsx/route";
import { GET as exportPdf } from "@/app/(app)/attendance/export.pdf/route";

const URL_ = "/attendance/dashboard";
const employees = MODULES.find((m) => m.id === "employees")!;
const hr = MODULES.find((m) => m.id === "hr")!;
const person = (isAdmin: boolean) => ({ id: isAdmin ? "emp-admin" : "emp-staff", name: isAdmin ? "Admin One" : "Staff One", email: "x@example.test", isAdmin, isActive: true, timezone: "Asia/Kolkata" });
const read = (p: string) => readFileSync(path.resolve(__dirname, "../..", p), "utf8");
const page = (sp: Record<string, string> = {}) => AttendanceReportPage({ searchParams: Promise.resolve(sp) });

beforeEach(() => {
  h.pathname = URL_;
  h.me = person(true);
  h.modules = ["hr"];
  h.dashboard.mockReset().mockResolvedValue([]);
  h.monthStatus.mockReset().mockResolvedValue({ employeeId: "e1", days: [], summary: {} });
  h.compOff.mockReset().mockResolvedValue([]);
});
afterEach(cleanup);

describe("where the report is", () => {
  it("one menu entry, in HR and Salary after Attendance Correction, admin-only as before; none left in Employees", () => {
    const all = MODULES.flatMap((m) => m.items.flatMap((i) => [i, ...(i.children ?? [])]).map((i) => ({ module: m.id, ...i })));
    expect(all.filter((i) => i.href === URL_)).toEqual([expect.objectContaining({ module: "hr", label: "Attendance Report", adminOnly: true })]);
    expect(all.some((i) => i.label === "Att Report")).toBe(false);
    expect(employees.items.some((i) => i.href.startsWith(URL_))).toBe(false);
    const labels = hr.items.map((i) => i.label);
    expect(labels.indexOf("Attendance Report")).toBe(labels.indexOf("Attendance Correction") + 1);
    // The employee's own Attendance, Apply for Leave and Leave Approvals stay in Employees.
    expect(employees.items.map((i) => i.href)).toEqual(expect.arrayContaining(["/attendance", "/attendance/leave", "/attendance/leave/approvals"]));
  });

  it("keeps its URL and exports, now owned by HR and Salary (the layout's module guard); the Attendance page stays Employees'", () => {
    for (const p of [URL_, `${URL_}?y=2026&m=11`.split("?")[0]!, "/attendance/export.xlsx", "/attendance/export.pdf"]) {
      expect(moduleIdForPath(p), p).toBe("hr");
      expect(moduleForPath(p).id, p).toBe("hr");
    }
    for (const p of ["/attendance", "/attendance/leave", "/attendance/leave/approvals"]) expect(moduleIdForPath(p), p).toBe("employees");
    expect(read("app/(app)/layout.tsx")).toMatch(/moduleIdForPath\(pathname\)/);
    expect(read("components/attendance/dashboard/month-selector.tsx")).toContain("/attendance/dashboard?y=");
  });

  it("keeps its white-and-blue look", () => {
    expect(isLightChrome(URL_)).toBe(true);
  });

  it("the HR and Salary rail shows it to admins (highlighted on its page) and not to staff; the Employees rail no longer has it", () => {
    render(<AppSidebar activeTasks={0} archivedTasks={0} isAdmin capabilities={[]} />);
    const link = screen.getByRole("link", { name: "Attendance Report" });
    expect(link.getAttribute("href")).toBe(URL_);
    expect(link.getAttribute("aria-current")).toBe("page");
    cleanup();
    render(<AppSidebar activeTasks={0} archivedTasks={0} isAdmin={false} capabilities={[]} />);
    expect(screen.queryByRole("link", { name: "Attendance Report" })).toBeNull();
    cleanup();
    h.pathname = "/attendance";
    render(<AppSidebar activeTasks={0} archivedTasks={0} isAdmin capabilities={[]} />);
    expect(screen.getByRole("link", { name: "Attendance" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: /Att(endance)? Report/ })).toBeNull();
    expect(document.querySelector(`a[href="${URL_}"]`)).toBeNull();
  });
});

describe("the page: HR and Salary module, then admin — checked by the page itself, not only by the layout", () => {
  it("without the HR and Salary module (even an admin with Employees) it redirects to the hub, before any attendance is read", async () => {
    h.modules = ["employees"];
    await expect(page()).rejects.toThrow("NEXT_REDIRECT /hub?denied=hr");
    expect(h.dashboard).not.toHaveBeenCalled();
  });

  it("with the module but not an admin: refused, as before", async () => {
    h.me = person(false);
    await expect(page()).rejects.toThrow("Forbidden");
    expect(h.dashboard).not.toHaveBeenCalled();
  });

  it("an admin with the module gets the same report: the chosen month, the month selector and the Excel / PDF exports", async () => {
    render(await page({ y: "2026", m: "11" }));
    expect(h.dashboard).toHaveBeenCalledWith(2026, 11, expect.any(String));
    expect(screen.getByRole("link", { name: /Excel/ }).getAttribute("href")).toBe("/attendance/export.xlsx?y=2026&m=11");
    expect(screen.getByRole("link", { name: /PDF/ }).getAttribute("href")).toBe("/attendance/export.pdf?y=2026&m=11");
  });
});

describe("the report's actions (row details and comp-off)", () => {
  const calls = {
    fetchEmployeeMonthDetail: () => reportActions.fetchEmployeeMonthDetail("e1", 2026, 11),
    fetchCompOff: () => reportActions.fetchCompOff("e1"),
    convertToCompOff: () => reportActions.convertToCompOff({ employeeId: "e1", earnedDate: "2026-11-02" }),
    redeemCompOff: () => reportActions.redeemCompOff({ creditId: "c1", redeemedDate: "2026-11-03" }),
    deleteCompOff: () => reportActions.deleteCompOff({ creditId: "c1" }),
  };

  it.each(Object.keys(calls))("%s: refused without the HR and Salary module, and for a non-admin — before anything is read or written", async (name) => {
    const call = calls[name as keyof typeof calls];
    h.modules = ["employees"];
    await expect(call()).rejects.toThrow("Forbidden");
    h.modules = ["hr"];
    h.me = person(false);
    await expect(call()).rejects.toThrow("Forbidden");
    expect(h.monthStatus).not.toHaveBeenCalled();
    expect(h.compOff).not.toHaveBeenCalled();
  });

  it("an admin with the module still reads an employee's month and comp-off credits", async () => {
    expect(await calls.fetchEmployeeMonthDetail()).toMatchObject({ ok: true });
    expect(h.monthStatus).toHaveBeenCalledTimes(1);
    expect(await calls.fetchCompOff()).toEqual({ ok: true, data: [] });
  });
});

describe("the Excel and PDF exports (route handlers: they check access themselves)", () => {
  const xlsx = () => exportXlsx(new Request("http://wms.test/attendance/export.xlsx?y=2026&m=11"));
  const pdf = () => exportPdf(new Request("http://wms.test/attendance/export.pdf?y=2026&m=11"));

  it("403 for a non-admin, and for an admin with only the Employees module (the report's old module)", async () => {
    h.me = person(false);
    expect((await xlsx()).status).toBe(403);
    expect((await pdf()).status).toBe(403);
    h.me = person(true);
    h.modules = ["employees"];
    expect((await xlsx()).status).toBe(403);
    expect((await pdf()).status).toBe(403);
    expect(h.dashboard).not.toHaveBeenCalled();
  });

  it("an admin with the HR and Salary module downloads both, for the requested month", async () => {
    const x = await xlsx();
    expect(x.status).toBe(200);
    expect(x.headers.get("content-type")).toMatch(/spreadsheetml/);
    expect(h.dashboard).toHaveBeenCalledWith(2026, 11, expect.any(String));
    const p = await pdf();
    expect(p.status).toBe(200);
    expect(p.headers.get("content-type")).toBe("application/pdf");
  });
});
