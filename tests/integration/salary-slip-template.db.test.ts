import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// REAL-POSTGRES tests (in-memory PGlite running migration 0143's own SQL) for the salary slip template: the table and its
// rules, who may save and preview (the real Field Permission and module resolvers reading real grant rows), the version a
// slip uses, that neither a save nor a preview touches a salary run, and the app before 0143 is applied. Only "who is
// signed in" and the organisation's name are mocked. Invented data only; nothing here can reach a shared or production
// database.
const h = vi.hoisted(() => {
  process.env.DATABASE_URL = "postgres://nobody:nothing@db.invalid:1/never";
  return { db: null as unknown, me: null as null | { id: string; email: string; name: string; isActive: boolean; isAdmin: boolean; departmentId: null } };
});
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), unstable_cache: (f: unknown) => f, updateTag: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitOrError: () => null }));
vi.mock("@/lib/db", () => ({
  get db() {
    return h.db;
  },
}));
vi.mock("@/lib/auth/super-admin", () => ({ SUPER_ADMIN_EMAILS: ["root@example.test"], isSuperAdmin: (e: string | null | undefined) => (e ?? "").trim().toLowerCase() === "root@example.test" }));
vi.mock("@/lib/auth/current", () => ({ getCurrentEmployee: async () => h.me, requireUser: async () => h.me }));
vi.mock("@/lib/queries/org-settings", () => ({ getOrgSettings: async () => ({ companyName: "JMT Drive Solutions" }) }));

import * as schema from "@/db/schema";
import { createTestDb } from "./_pglite";
import { buildSlipModel, type SlipRun } from "@/lib/salary/slip-model";
import { DEFAULT_SLIP_TEMPLATE, SLIP_TEMPLATES_NOT_READY, type SlipTemplate } from "@/lib/salary/slip-template";

type Pg = Awaited<ReturnType<typeof createTestDb>>["pg"];
let pg: Pg;
let act: typeof import("@/app/(app)/salary-slip/template/actions");
let q: typeof import("@/lib/queries/salary-slip-templates");
let previewRoute: typeof import("@/app/(app)/salary-slip/template/preview/route");
/** One salary run of the member of staff, generated long before any template version this file saves. */
const RUN_CREATED = new Date("2020-06-30T10:00:00Z");
const who: Record<"staff" | "admin" | "root" | "editor", string> = { staff: "", admin: "", root: "", editor: "" };
const SQL = readFileSync(resolve(__dirname, "../../db/migrations/0143_salary_slip_templates.sql"), "utf8").replace(/\r\n/g, "\n");
const ROLLBACK = readFileSync(resolve(__dirname, "../../db/rollback/0143_salary_slip_templates.rollback.sql"), "utf8").replace(/\r\n/g, "\n");
const as = (k: keyof typeof who, isAdmin = k !== "staff" && k !== "editor") => (h.me = { id: who[k], email: `${k}@example.test`, name: k, isActive: true, isAdmin, departmentId: null });
const grant = (key: string, id: string, allowed = true) => pg.query(`insert into field_permission_grants (field_key, subject_type, subject_id, allowed) values ($1, 'employee', $2, $3)`, [key, id, allowed]);
/** A module grant for one person: the editor lives in HR and Salary ("hr"); "employees" is the module it moved out of. */
const moduleGrant = (moduleId: "hr" | "employees", id: string) => pg.query(`insert into module_access_grants (module_id, subject_type, subject_id, allowed) values ($1, 'employee', $2, true)`, [moduleId, id]);
const hrModule = (id: string) => moduleGrant("hr", id);
const tpl = (f: (t: SlipTemplate) => void = () => {}): SlipTemplate => {
  const t = structuredClone(DEFAULT_SLIP_TEMPLATE);
  f(t);
  return t;
};
const count = async () => (await pg.query<{ n: number }>(`select count(*)::int n from salary_slip_templates`)).rows[0]!.n;
/** Every stored salary run, every column — to show nothing here writes one. */
const runs = async () => (await pg.query<Record<string, unknown>>(`select * from salary_runs order by id`)).rows;
/** Every stored template version, every column — to show a save never rewrites an earlier one. */
const versions = async () => (await pg.query<Record<string, unknown>>(`select * from salary_slip_templates order by version_no`)).rows;
const previewOf = (template: unknown) =>
  previewRoute.POST(new Request("http://x.test/salary-slip/template/preview", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ template, month: "2026-11" }) }));
/** A stored run as a slip reads it (lib/queries/salary maps the same columns). */
const slipRunOf = (r: Record<string, unknown>): SlipRun => ({
  employeeName: "staff", designationName: null, payingEntityName: null, fy: String(r.fy), month: String(r.month), annualCtc: Number(r.annual_ctc), daysInMonth: Number(r.days_in_month),
  payableDays: Number(r.payable_days), lateMarks: Number(r.late_marks), lateDeductionDays: Number(r.late_deduction_days), gross: Number(r.gross), pt: Number(r.pt), tds: Number(r.tds),
  advances: Number(r.advances), pendingBalanceIn: Number(r.pending_balance_in), netPayable: Number(r.net_payable), disbursed: r.disbursed === true,
  disbursedAmount: r.disbursed_amount === null ? null : Number(r.disbursed_amount), source: String(r.source),
});
/** Each line's figure on the stored run's slip under `t`, by line. */
const figures = async (t: SlipTemplate) => Object.fromEntries(buildSlipModel(slipRunOf((await runs())[0]!), t, { orgCompanyName: "JMT Drive Solutions" }).rows.map((r) => [r.key, r.value]));

beforeAll(async () => {
  const made = await createTestDb({ employees: schema.employees, departments: schema.departments, employeeDepartments: schema.employeeDepartments, fieldPermissionGrants: schema.fieldPermissionGrants, salaryRuns: schema.salaryRuns });
  pg = made.pg;
  h.db = made.db;
  for (const k of Object.keys(who) as (keyof typeof who)[]) who[k] = (await pg.query<{ id: string }>(`insert into employees (name, email, role, is_admin) values ($1, $2, 'both', $3) returning id`, [k, `${k}@example.test`, k === "admin" || k === "root"])).rows[0]!.id;
  await pg.query(
    `insert into salary_runs (employee_id, fy, month, annual_ctc, days_in_month, payable_days, late_marks, late_deduction_days, gross, pt, tds, advances, pending_balance_in, net_payable, created_at, updated_at)
     values ($1, 'FY 20-21', '2020-06', 372000, 30, 28, 0, 0, 28000, 200, 500, 0, 0, 27300, $2, $2)`,
    [who.staff, RUN_CREATED],
  );
  act = await import("@/app/(app)/salary-slip/template/actions");
  q = await import("@/lib/queries/salary-slip-templates");
  previewRoute = await import("@/app/(app)/salary-slip/template/preview/route");
}, 120_000);
afterAll(async () => {
  await pg.close();
});
beforeEach(() => as("editor"));

describe("before migration 0143", () => {
  it("every slip uses the built-in template, and saving is refused saying database update 0143 is needed — nothing is saved", async () => {
    await grant("salary.slip.template", who.editor);
    await hrModule(who.editor);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await q.slipTemplatesReady()).toBe(false);
    expect(await q.templateForRun(new Date())).toEqual({ template: DEFAULT_SLIP_TEMPLATE, versionNo: null });
    const r = await act.saveSalarySlipTemplate({ template: tpl(), appliesToEarlier: false });
    expect(r).toEqual({ ok: false, error: `The template wasn't saved. ${SLIP_TEMPLATES_NOT_READY}` });
    expect(r.ok === false && r.error).toMatch(/needs database update 0143 \(salary slip templates\).*Ask an administrator to apply it/);
    expect(await q.slipTemplatesReady()).toBe(false); // refused, not half-done: still no table
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toMatch(/migration 0143 \(salary_slip_templates\) isn't applied/);
    warn.mockRestore();
  });

  it("the PDF preview already works — it needs no saved template, creates nothing and touches no salary run", async () => {
    const before = await runs();
    const res = await previewOf(tpl((t) => (t.title.text = "Payslip")));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
    expect(await q.slipTemplatesReady()).toBe(false);
    expect(await runs()).toEqual(before);
  });
});

describe("migration 0143", () => {
  it("creates one table with RLS on and REST roles shut out, is safe to re-run, and its rollback works while it is empty", async () => {
    await pg.exec(SQL);
    await pg.exec(SQL);
    const t = (await pg.query<{ relrowsecurity: boolean }>(`select relrowsecurity from pg_class where relname = 'salary_slip_templates'`)).rows;
    expect(t).toEqual([{ relrowsecurity: true }]);
    await pg.exec(ROLLBACK);
    expect((await pg.query(`select to_regclass('public.salary_slip_templates') as t`)).rows).toEqual([{ t: null }]);
    await pg.exec(SQL);
  });

  it("versions are kept as saved: no edit, no delete — but deleting the employee who saved one keeps the version and its name", async () => {
    const temp = (await pg.query<{ id: string }>(`insert into employees (name, email, role) values ('Temp', 'temp@example.test', 'both') returning id`)).rows[0]!.id;
    await pg.query(`insert into salary_slip_templates (version_no, settings, created_by_id, created_by_name) values (1, '{}', $1, 'Temp')`, [temp]);
    await pg.query(`delete from employees where id = $1`, [temp]);
    expect((await pg.query(`select version_no, created_by_id, created_by_name from salary_slip_templates`)).rows).toEqual([{ version_no: 1, created_by_id: null, created_by_name: "Temp" }]);
    await expect(pg.query(`update salary_slip_templates set settings = '{"x":1}'`)).rejects.toThrow(/kept as they were saved/);
    await expect(pg.query(`delete from salary_slip_templates`)).rejects.toThrow(/kept as they were saved/);
    await expect(pg.query(`insert into salary_slip_templates (version_no, settings, created_by_name) values (1, '{}', 'x')`)).rejects.toThrow(/duplicate key/);
    await expect(pg.query(`insert into salary_slip_templates (version_no, settings, created_by_name) values (2, '[]', 'x')`)).rejects.toThrow(/settings_check/);
    await expect(pg.exec(ROLLBACK)).rejects.toThrow(/rollback refused: salary slip template versions exist/);
  });
});

describe("who may save", () => {
  const save = () => act.saveSalarySlipTemplate({ template: tpl((t) => (t.header.companyName = "Legacy Creators")), appliesToEarlier: false });

  it("nobody without the permission — a member of staff, an admin, a super-admin: there is no automatic grant", async () => {
    await pg.query(`delete from field_permission_grants`);
    for (const k of ["staff", "admin", "root"] as const) {
      as(k);
      await expect(save(), k).rejects.toThrow("Forbidden");
    }
  });

  it("the explicit permission and the HR and Salary module (the Employees module is no longer enough); a person's Deny beats an organisation-wide Allow", async () => {
    await pg.query(`delete from field_permission_grants`);
    await pg.query(`delete from module_access_grants`);
    await grant("salary.slip.template", who.editor);
    await expect(save()).rejects.toThrow("Forbidden"); // no HR and Salary module yet
    await moduleGrant("employees", who.editor);
    await expect(save()).rejects.toThrow("Forbidden"); // the Employees module, where the editor used to be: refused
    expect((await previewOf(tpl())).status).toBe(403);
    await hrModule(who.editor);
    const before = await count();
    expect(await save()).toEqual({ ok: true, versionNo: before + 1 });
    await pg.query(`delete from field_permission_grants`);
    await pg.query(`insert into field_permission_grants (field_key, subject_type, subject_id, allowed) values ('salary.slip.template', 'everyone', null, true)`);
    await grant("salary.slip.template", who.editor, false);
    await expect(save()).rejects.toThrow("Forbidden");
    await pg.query(`delete from field_permission_grants`);
  });
});

describe("saving, and the version a slip uses", () => {
  beforeEach(async () => {
    await pg.query(`delete from field_permission_grants`);
    await grant("salary.slip.template", who.editor);
  });

  it("each save is the next version, kept with who saved it; a template that can't be saved is refused with the reason", async () => {
    const before = await count();
    const a = await act.saveSalarySlipTemplate({ template: tpl((t) => (t.title.text = "Payslip")), appliesToEarlier: false });
    const b = await act.saveSalarySlipTemplate({ template: tpl((t) => (t.title.text = "Salary statement")), appliesToEarlier: false });
    expect([a, b]).toEqual([{ ok: true, versionNo: before + 1 }, { ok: true, versionNo: before + 2 }]);
    expect(await q.latestTemplate()).toMatchObject({ versionNo: before + 2, template: { title: { text: "Salary statement" } } });
    expect((await q.listTemplateVersions())[0]).toMatchObject({ versionNo: before + 2, createdByName: "editor", appliesToEarlier: false });
    expect(await act.saveSalarySlipTemplate({ template: tpl((t) => (t.design.fontSize = 40)), appliesToEarlier: false })).toEqual({ ok: false, error: "The body font size must be from 9 to 13." });
    expect(await act.saveSalarySlipTemplate({ template: { ...tpl(), salary: 1 }, appliesToEarlier: false })).toMatchObject({ ok: false });
    expect(await count()).toBe(before + 2);
  });

  it("a slip generated before a save keeps the earlier look; one saved for slips already generated too applies to them", async () => {
    const all = await q.listTemplateVersions();
    const newest = all[0]!;
    const older = new Date(newest.createdAt.getTime() - 60_000);
    const later = new Date(newest.createdAt.getTime() + 60_000);
    expect((await q.templateForRun(later)).versionNo).toBe(newest.versionNo);
    expect((await q.templateForRun(older)).versionNo).toBe(all.find((v) => v.createdAt.getTime() <= older.getTime())?.versionNo ?? null);
    const r = await act.saveSalarySlipTemplate({ template: tpl((t) => (t.title.text = "For everyone")), appliesToEarlier: true });
    expect(r).toMatchObject({ ok: true });
    expect(await q.templateForRun(new Date("2020-01-01T00:00:00Z"))).toMatchObject({ versionNo: (r as { versionNo: number }).versionNo, template: { title: { text: "For everyone" } } });
  });

  it("a stored run's slip keeps its look through a save for later slips, and changes only with a save for earlier slips too", async () => {
    const before = await q.templateForRun(RUN_CREATED);
    expect(before.versionNo).not.toBeNull(); // "For everyone", saved above for slips already generated
    const later = await act.saveSalarySlipTemplate({ template: tpl((t) => (t.title.text = "From now on only")), appliesToEarlier: false });
    expect(later).toMatchObject({ ok: true });
    expect(await q.templateForRun(RUN_CREATED)).toEqual(before);
    expect((await q.templateForRun(new Date(Date.now() + 60_000))).template.title.text).toBe("From now on only");
    const everyone = await act.saveSalarySlipTemplate({ template: tpl((t) => (t.title.text = "Every slip")), appliesToEarlier: true });
    expect(await q.templateForRun(RUN_CREATED)).toMatchObject({ versionNo: (everyone as { versionNo: number }).versionNo, template: { title: { text: "Every slip" } } });
  });

  it("each save is a new version: earlier ones stay exactly as saved, and no salary run or figure changes", async () => {
    const runsBefore = await runs();
    const earlier = await versions();
    const r = await act.saveSalarySlipTemplate({
      template: tpl((t) => {
        t.title.text = "Renamed lines";
        t.rows = t.rows.map((x) => (x.key === "netPayable" ? { ...x, label: "Take-home" } : x.key === "tds" ? { ...x, visible: false } : x));
      }),
      appliesToEarlier: true,
    });
    expect(r).toEqual({ ok: true, versionNo: earlier.length + 1 });
    const after = await versions();
    expect(after.slice(0, earlier.length)).toEqual(earlier);
    expect(after).toHaveLength(earlier.length + 1);
    expect(await runs()).toEqual(runsBefore);
    // The run's slip now uses the new version, with the run's own stored figures: the same as under the built-in template.
    const { template } = await q.templateForRun(RUN_CREATED);
    expect(template.title.text).toBe("Renamed lines");
    const now = await figures(template);
    const builtIn = await figures(DEFAULT_SLIP_TEMPLATE);
    expect(now.tds).toBeUndefined();
    expect(now).toEqual(Object.fromEntries(Object.entries(builtIn).filter(([k]) => k !== "tds")));
    expect([now.gross, now.netPayable]).toEqual(["₹28,000.00", "₹27,300.00"]);
  });
});

describe("the PDF preview, with 0143 applied", () => {
  it("draws the unsaved template without saving a version or touching a salary run — and only for the permission holder", async () => {
    await pg.query(`delete from field_permission_grants`);
    await pg.query(`delete from module_access_grants`);
    await grant("salary.slip.template", who.editor);
    await hrModule(who.editor);
    const versionsBefore = await versions();
    const runsBefore = await runs();
    as("editor");
    const res = await previewOf(tpl((t) => (t.header.companyName = "Unsaved Co")));
    expect(res.status).toBe(200);
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
    // No automatic grant: staff, an admin and a super-admin are refused, in words.
    for (const k of ["staff", "admin", "root"] as const) {
      as(k);
      const refused = await previewOf(tpl());
      expect(refused.status, k).toBe(403);
      expect(await refused.json()).toEqual({ error: "You don't have the permission to preview the salary slip template." });
    }
    expect(await versions()).toEqual(versionsBefore);
    expect(await runs()).toEqual(runsBefore);
    expect((await q.latestTemplate()).template.header.companyName).not.toBe("Unsaved Co");
  });
});
