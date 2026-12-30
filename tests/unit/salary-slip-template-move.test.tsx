// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// The Salary Slip Template editor moved from Employees → Salary Slip → Edit template to HR and Salary → Salary Slip
// Template, at the same URL (/salary-slip/template), behind the same sensitive permission (salary.slip.template).
// Checked here: the menus (one item, in HR and Salary only, shown only to holders), which module owns the URL (so the
// layout's module guard is HR and Salary's), that the permission row is exactly as before (key, label, sensitive, no
// admin or super-admin bypass), and that the save action and the PDF preview each need BOTH the permission and the HR
// and Salary module — the Employees module alone no longer opens anything. Session, permission, module access and the
// template store are mocked; nothing touches a database.
vi.setConfig({ testTimeout: 30_000 });
const h = vi.hoisted(() => ({
  pathname: "/salary-slip/template",
  me: null as null | { id: string; name: string; email: string; isAdmin: boolean; isActive: boolean; timezone: string },
  /** Holds salary.slip.template (a grant in Field Permissions). */
  capability: false,
  /** Modules this person may open. */
  modules: [] as string[],
  save: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_cache: (f: unknown) => f, updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  usePathname: () => h.pathname,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("@/lib/auth/current", () => ({ getCurrentEmployee: async () => h.me, requireUser: async () => h.me }));
vi.mock("@/lib/auth/capability", () => ({
  requireCapability: async (key: string) => {
    if (key !== "salary.slip.template" || !h.me || !h.capability) throw new Error("Forbidden");
    return { employeeId: h.me.id, capability: key };
  },
  getCapability: async (key: string) => (key === "salary.slip.template" && h.me && h.capability ? { employeeId: h.me.id, capability: key } : null),
}));
vi.mock("@/lib/auth/module-access", () => ({ canAccessModule: async (m: string) => h.modules.includes(m) }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitOrError: () => null }));
vi.mock("@/lib/queries/org-settings", () => ({ getOrgSettings: async () => ({ companyName: "JMT Drive Solutions" }) }));
vi.mock("@/lib/queries/salary-slip-templates", () => ({ slipTemplatesReady: async () => true, saveTemplateVersion: (...x: unknown[]) => h.save(...x) }));
vi.mock("@/components/layout/rail-group", () => ({ RailGroup: () => null }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import { permissionFieldDef } from "@/db/enums";
import { resolveFieldAccess, type ResolvedFieldGrants } from "@/lib/access/field-permissions";
import { MODULES, NAV_REQUIRED_CAPABILITIES, moduleForPath, moduleIdForPath } from "@/lib/nav-modules";
import { isLightChrome } from "@/lib/chrome-theme";
import { AppSidebar } from "@/components/layout/app-sidebar";
import { DEFAULT_SLIP_TEMPLATE, SLIP_PREVIEW_URL } from "@/lib/salary/slip-template";
import { saveSalarySlipTemplate } from "@/app/(app)/salary-slip/template/actions";
import { POST as preview } from "@/app/(app)/salary-slip/template/preview/route";

const KEY = "salary.slip.template";
const URL_ = "/salary-slip/template";
const LABEL = "Salary Slip Template";
const employees = MODULES.find((m) => m.id === "employees")!;
const hr = MODULES.find((m) => m.id === "hr")!;
const root = (p: string) => path.resolve(__dirname, "../..", p);
const read = (p: string) => readFileSync(root(p), "utf8");
const person = (isAdmin: boolean) => ({ id: isAdmin ? "emp-admin" : "emp-staff", name: isAdmin ? "Admin One" : "Staff One", email: "x@example.test", isAdmin, isActive: true, timezone: "Asia/Kolkata" });
const save = () => saveSalarySlipTemplate({ template: structuredClone(DEFAULT_SLIP_TEMPLATE), appliesToEarlier: false });
const previewPdf = () =>
  preview(new Request(`http://wms.test${SLIP_PREVIEW_URL}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ template: DEFAULT_SLIP_TEMPLATE, month: "2026-11" }) }));

beforeEach(() => {
  h.pathname = URL_;
  h.me = person(false);
  h.capability = false;
  h.modules = [];
  h.save.mockReset();
  h.save.mockResolvedValue(7);
});
afterEach(cleanup);

describe("where the editor is", () => {
  it("one item, in HR and Salary, needing the existing template permission; none left in Employees", () => {
    const items = MODULES.flatMap((m) => m.items.flatMap((i) => [i, ...(i.children ?? [])]).map((i) => ({ module: m.id, ...i })));
    expect(items.filter((i) => i.href === URL_)).toEqual([expect.objectContaining({ module: "hr", label: LABEL, requires: KEY })]);
    expect(items.filter((i) => /template/i.test(i.label))).toHaveLength(1);
    expect(employees.items.map((i) => i.label)).toEqual(expect.arrayContaining(["My Salary", "Salary Slip"]));
    expect(employees.items.some((i) => i.href.startsWith(URL_))).toBe(false);
    expect(hr.items.find((i) => i.href === URL_)!.adminOnly).toBeUndefined();
    expect(NAV_REQUIRED_CAPABILITIES).toContain(KEY);
  });

  it("the URL is unchanged and now belongs to HR and Salary (the layout's module guard), as does its preview; the employee's Salary Slip stays in Employees", () => {
    for (const p of [URL_, SLIP_PREVIEW_URL]) {
      expect(moduleIdForPath(p), p).toBe("hr");
      expect(moduleForPath(p).id, p).toBe("hr");
    }
    expect(SLIP_PREVIEW_URL).toBe("/salary-slip/template/preview");
    expect(moduleIdForPath("/salary-slip")).toBe("employees");
    expect(moduleIdForPath("/my-salary")).toBe("employees");
    // The layout guard refuses a module the person can't open — so an employee without HR and Salary is turned away at the old URL.
    expect(read("app/(app)/layout.tsx")).toMatch(/const moduleId = pathname \? moduleIdForPath\(pathname\) : null;/);
    // One implementation, at its old address: no copy under /hr and nothing to redirect.
    for (const f of ["page.tsx", "actions.ts", "preview/route.ts"]) expect(existsSync(root(`app/(app)/salary-slip/template/${f}`)), f).toBe(true);
    expect(existsSync(root("app/(app)/hr/salary-slip-template"))).toBe(false);
    expect(existsSync(root("app/(app)/hr/salary-slip"))).toBe(false);
  });

  it("keeps its white-and-blue look", () => {
    expect(isLightChrome(URL_)).toBe(true);
    expect(isLightChrome("/salary-slip")).toBe(true);
  });

  it("the HR and Salary rail shows it only to holders of the permission, and highlights it — not Salary — on its page", () => {
    render(<AppSidebar activeTasks={0} archivedTasks={0} isAdmin capabilities={[KEY, "hr.salary.access", "employee.salary_slip.view"]} />);
    const link = screen.getByRole("link", { name: LABEL });
    expect(link.getAttribute("href")).toBe(URL_);
    expect(link.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "Salary" }).getAttribute("aria-current")).toBeNull();
    cleanup();
    render(<AppSidebar activeTasks={0} archivedTasks={0} isAdmin capabilities={["hr.salary.access", "employee.salary_slip.view"]} />); // an admin without the grant
    expect(screen.queryByRole("link", { name: LABEL })).toBeNull();
    expect(screen.getByRole("link", { name: "Salary" })).toBeTruthy();
  });

  it("the Employees rail (on the Salary Slip page) has no template item, even for a holder", () => {
    h.pathname = "/salary-slip";
    render(<AppSidebar activeTasks={0} archivedTasks={0} isAdmin capabilities={[KEY, "employee.salary_slip.view"]} />);
    expect(screen.getByRole("link", { name: "Salary Slip" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: LABEL })).toBeNull();
    expect(document.querySelector(`a[href="${URL_}"]`)).toBeNull();
  });
});

describe("the permission is the same one, with its grants", () => {
  it("same key, label, group and rules: sensitive, off by default, no admin or super-admin bypass", () => {
    expect(permissionFieldDef(KEY)).toMatchObject({
      key: KEY,
      label: "Salary slip template — Edit and save",
      group: "Salary slip template",
      defaultAllowed: false,
      sensitive: true,
      adminBypass: false,
      superAdminBypass: false,
    });
    const NONE: ResolvedFieldGrants = { everyone: {}, department: {}, employee: {} };
    expect(resolveFieldAccess(KEY, { isAdmin: true, isSuperAdmin: true }, NONE).allowed).toBe(false);
    expect(resolveFieldAccess(KEY, { isAdmin: true, isSuperAdmin: false }, NONE).allowed).toBe(false);
    expect(resolveFieldAccess(KEY, { isAdmin: false, isSuperAdmin: false }, { ...NONE, employee: { [KEY]: true } })).toEqual({ allowed: true, source: "employee" });
  });

  it("no other template permission was added", () => {
    expect(read("db/enums.ts").match(/key: "salary\.slip\.[^"]+"/g)).toEqual([`key: "${KEY}"`]);
  });
});

describe("save and preview need the permission AND the HR and Salary module", () => {
  it("save: refused without the permission (admin or not), refused with only the Employees module, allowed with both", async () => {
    h.modules = ["employees", "hr"];
    for (const isAdmin of [false, true]) {
      h.me = person(isAdmin);
      await expect(save()).rejects.toThrow("Forbidden");
    }
    h.me = person(false);
    h.capability = true;
    h.modules = ["employees"];
    await expect(save()).rejects.toThrow("Forbidden");
    h.modules = [];
    await expect(save()).rejects.toThrow("Forbidden");
    expect(h.save).not.toHaveBeenCalled();
    h.modules = ["hr"];
    expect(await save()).toEqual({ ok: true, versionNo: 7 });
    expect(h.save).toHaveBeenCalledTimes(1);
    expect(h.save.mock.calls[0]![0]).toEqual({ id: "emp-staff", name: "Staff One" });
  });

  it("preview: 403 without the permission or with only the Employees module; a PDF with both", async () => {
    h.modules = ["employees", "hr"];
    h.me = person(true);
    expect((await previewPdf()).status).toBe(403);
    h.capability = true;
    h.modules = ["employees"];
    const refused = await previewPdf();
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: "You don't have the permission to preview the salary slip template." });
    h.modules = ["hr"];
    const ok = await previewPdf();
    expect(ok.status).toBe(200);
    expect(Buffer.from(await ok.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("the page checks the same permission; the Salary Slip page offers no way into the editor", () => {
    expect(read("app/(app)/salary-slip/template/page.tsx")).toMatch(/await getCapability\("salary\.slip\.template"\)/);
    const slip = read("app/(app)/salary-slip/page.tsx");
    expect(slip).not.toMatch(/salary-slip\/template|Edit template|salary\.slip\.template/);
    expect(slip).toMatch(/listRunsForEmployee\(me\.id\)/); // only the signed-in employee's own runs
  });
});
