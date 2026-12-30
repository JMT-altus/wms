import { readdirSync } from "node:fs";
import { resolve, sep } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The two PDF routes: Download PDF (/salary/payslip/[runId]) and the template's PDF preview
// (/salary-slip/template/preview). Session, permission, module and loaders are mocked; the PDF is really rendered (the
// renderer is wrapped only to see the slip it was given).
const h = vi.hoisted(() => ({
  me: null as null | { id: string; name: string; isAdmin: boolean; isActive?: boolean },
  run: null as null | Record<string, unknown>,
  capability: false,
  module: true,
  /** HR and Salary module and the Salary section permission; undefined = the default with no grants (admins yes, staff no). */
  hrModule: undefined as undefined | boolean,
  salaryCap: undefined as undefined | boolean,
  templateCalls: [] as Date[],
  runReads: 0,
  orgFails: false,
  drawn: [] as unknown[],
}));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/current", () => ({
  requireUser: async () => {
    if (!h.me) throw new Error("NEXT_REDIRECT");
    return h.me;
  },
}));
vi.mock("@/lib/queries/salary", () => ({
  getRun: async (id: string) => {
    h.runReads++;
    return h.run && h.run.id === id ? h.run : null;
  },
}));
vi.mock("@/lib/queries/org-settings", () => ({
  getOrgSettings: async () => {
    if (h.orgFails) throw new Error("connection reset by peer at 10.0.0.7:6543 (internal detail)");
    return { companyName: "JMT Drive Solutions" };
  },
}));
vi.mock("@/lib/salary/slip-pdf", async (orig) => {
  const real = await orig<typeof import("@/lib/salary/slip-pdf")>();
  return {
    ...real,
    renderSalarySlipPdf: (model: Parameters<typeof real.renderSalarySlipPdf>[0], meta?: Parameters<typeof real.renderSalarySlipPdf>[1]) => {
      h.drawn.push(model);
      return real.renderSalarySlipPdf(model, meta);
    },
  };
});
vi.mock("@/lib/queries/salary-slip-templates", async () => {
  const { DEFAULT_SLIP_TEMPLATE } = await import("@/lib/salary/slip-template");
  return {
    templateForRun: async (d: Date) => {
      h.templateCalls.push(d);
      return { template: DEFAULT_SLIP_TEMPLATE, versionNo: null };
    },
  };
});
vi.mock("@/lib/auth/capability", () => ({ getCapability: async (k: string) => (h.capability && k === "salary.slip.template" && h.me ? { employeeId: h.me.id, capability: k } : null) }));
vi.mock("@/lib/auth/module-access", () => ({
  canAccessModule: async (m: string) => (m === "employees" ? h.module : m === "hr" ? (h.hrModule ?? h.me?.isAdmin === true) : false),
}));
vi.mock("@/lib/auth/field-access", () => ({
  getMyFieldAccess: async () => ({
    "hr.salary.access": { allowed: h.salaryCap ?? h.me?.isAdmin === true, source: "default" },
    "employee.salary_slip.view": { allowed: true, source: "default" },
  }),
}));

import { GET as payslip } from "@/app/(app)/salary/payslip/[runId]/route";
import * as previewRoute from "@/app/(app)/salary-slip/template/preview/route";
import { buildSlipModel, sampleSlipRun, type SlipModel } from "@/lib/salary/slip-model";
import { DEFAULT_SLIP_TEMPLATE, SLIP_PREVIEW_URL } from "@/lib/salary/slip-template";

const preview = previewRoute.POST;

const RUN_ID = "11111111-1111-4111-8111-111111111111";
const run = (employeeId: string) => ({
  id: RUN_ID, employeeId, employeeName: "Alpha One", designationName: "Executive", payingEntityName: null, fy: "FY 26-27", month: "2026-11",
  annualCtc: 372_000, daysInMonth: 30, payableDays: 28, lateMarks: 0, lateDeductionDays: 0, gross: 28_000, pt: 200, tds: 500, advances: 0, pendingBalanceIn: 0,
  netPayable: 27_300, disbursed: false, disbursedAmount: null, source: "generated", createdAt: new Date("2026-11-23T10:00:00Z"),
});
const get = (id = RUN_ID) => payslip(new Request(`http://x.test/salary/payslip/${id}`), { params: Promise.resolve({ runId: id }) });
const post = (body: unknown) => preview(new Request("http://x.test/salary-slip/template/preview", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));

beforeEach(() => {
  h.me = { id: "emp-a", name: "Alpha One", isAdmin: false, isActive: true };
  h.run = run("emp-a");
  h.capability = false;
  h.module = true;
  h.hrModule = undefined;
  h.salaryCap = undefined;
  h.templateCalls = [];
  h.runReads = 0;
  h.orgFails = false;
  h.drawn = [];
});

describe("Download PDF: your own slip, or any slip with Salary section access (admins by default)", () => {
  it("an employee downloads their own slip as a PDF, laid out by the template in force when the run was generated", async () => {
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="payslip-AlphaOne-2026-11.pdf"');
    expect(Buffer.from(await res.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
    expect(h.templateCalls).toEqual([new Date("2026-11-23T10:00:00Z")]);
  });

  it("another employee's slip is refused, by direct URL, without Salary section access; an admin (by default) may open it", async () => {
    h.run = run("emp-b");
    expect((await get()).status).toBe(403);
    h.hrModule = true; // HR access alone is not enough
    expect((await get()).status).toBe(403);
    h.salaryCap = true; // HR and Salary module + the Salary permission: allowed, admin or not
    expect((await get()).status).toBe(200);
    h.hrModule = undefined;
    h.salaryCap = undefined;
    h.me = { id: "admin-1", name: "Admin", isAdmin: true, isActive: true };
    expect((await get()).status).toBe(200);
    h.salaryCap = false; // an admin denied the Salary section
    expect((await get()).status).toBe(403);
    // Your own slip never needs it.
    h.me = { id: "emp-b", name: "Beta Two", isAdmin: false, isActive: true };
    expect((await get()).status).toBe(200);
  });

  it("signed out, an unknown run and a malformed id are turned away before anything is drawn", async () => {
    h.me = null;
    expect((await get()).status).toBe(403);
    h.me = { id: "emp-a", name: "Alpha One", isAdmin: false, isActive: true };
    expect((await get("22222222-2222-4222-8222-222222222222")).status).toBe(404);
    expect((await get("not-a-uuid'; drop table")).status).toBe(404);
    expect(h.templateCalls).toEqual([]);
  });
});

describe("the template's PDF preview: only with the permission", () => {
  beforeEach(() => {
    h.hrModule = true; // the editor lives in HR and Salary
  });
  it("refused without the salary slip template permission — admins and super-admins included — or without the HR and Salary module (Employees is not enough)", async () => {
    h.me = { id: "admin-1", name: "Admin", isAdmin: true, isActive: true };
    expect((await post({ template: DEFAULT_SLIP_TEMPLATE, month: "2026-11" })).status).toBe(403);
    h.capability = true;
    h.hrModule = false; // the Employees module alone: refused
    expect((await post({ template: DEFAULT_SLIP_TEMPLATE, month: "2026-11" })).status).toBe(403);
  });

  it("with it: the unsaved template as a PDF of sample figures; a template that can't be saved is refused with the reason", async () => {
    h.capability = true;
    const ok = await post({ template: DEFAULT_SLIP_TEMPLATE, month: "2026-11" });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("application/pdf");
    expect(Buffer.from(await ok.arrayBuffer()).subarray(0, 5).toString()).toBe("%PDF-");
    const bad = await post({ template: { ...DEFAULT_SLIP_TEMPLATE, design: { ...DEFAULT_SLIP_TEMPLATE.design, margin: 5 } }, month: "2026-11" });
    expect(bad.status).toBe(400);
    expect(await bad.json()).toEqual({ error: "The page margin must be from 24 to 72." });
    expect((await post("not json")).status).toBe(400);
    expect((await post({ template: DEFAULT_SLIP_TEMPLATE, month: "2026-13" })).status).toBe(400);
  });

  it("a refusal is explained in words (JSON), never a bare status", async () => {
    const res = await post({ template: DEFAULT_SLIP_TEMPLATE, month: "2026-11" });
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ error: "You don't have the permission to preview the salary slip template." });
    expect(h.drawn).toEqual([]);
  });

  it("draws exactly the unsaved template it is sent, from the live preview's own sample figures and company — reading no salary", async () => {
    h.capability = true;
    const edited = structuredClone(DEFAULT_SLIP_TEMPLATE);
    edited.header.companyName = "Legacy Creators";
    edited.title.text = "Payslip";
    edited.rows = edited.rows.map((r) => (r.key === "tds" ? { ...r, visible: false } : r.key === "netPayable" ? { ...r, label: "Take-home pay" } : r));
    const res = await post({ template: edited, month: "2026-11" });
    expect(res.status).toBe(200);
    // The very model the editor's live preview builds (components/salary/slip-template-editor.tsx), so the two agree.
    expect(h.drawn).toEqual([buildSlipModel(sampleSlipRun("2026-11"), edited, { orgCompanyName: "JMT Drive Solutions" })]);
    const drawn = h.drawn[0] as SlipModel;
    expect([drawn.header?.company, drawn.title, drawn.employeeName]).toEqual(["LEGACY CREATORS", "Payslip", "Sample Employee"]);
    expect(drawn.rows.map((r) => r.key)).not.toContain("tds");
    expect(drawn.rows.find((r) => r.key === "netPayable")?.label).toBe("Take-home pay");
    expect(h.runReads).toBe(0);
    expect(h.templateCalls).toEqual([]);
  });

  it("an unexpected failure is a 500 with a reference to quote; the internal detail stays in the server log", async () => {
    h.capability = true;
    h.orgFails = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await post({ template: DEFAULT_SLIP_TEMPLATE, month: "2026-11" });
    expect(res.status).toBe(500);
    const { error } = (await res.json()) as { error: string };
    expect(error).toMatch(/^The preview couldn't be made\. Nothing was saved\. If it keeps failing, give an administrator the reference [0-9a-f]{8}\.$/);
    expect(error).not.toMatch(/connection reset|10\.0\.0\.7/);
    const ref = /reference ([0-9a-f]{8})/.exec(error)![1]!;
    expect(String(log.mock.calls[0]![0])).toContain(`ref ${ref}`);
    log.mockRestore();
  });

  it("the editor's preview address is served by this route: app/(app)/salary-slip/template/preview/route.ts, which answers POST", () => {
    const app = resolve(__dirname, "../../app");
    const routeFiles = (readdirSync(app, { recursive: true }) as string[]).map((f) => f.split(sep).join("/")).filter((f) => /(^|\/)route\.(ts|tsx|js)$/.test(f));
    // A route file's address: its folders without route groups "(…)" and parallel-route slots "@…".
    const addressOf = (f: string) => "/" + f.split("/").slice(0, -1).filter((s) => !/^\(.+\)$/.test(s) && !s.startsWith("@")).join("/");
    expect(SLIP_PREVIEW_URL).toBe("/salary-slip/template/preview");
    expect(routeFiles.filter((f) => addressOf(f) === SLIP_PREVIEW_URL)).toEqual(["(app)/salary-slip/template/preview/route.ts"]);
    expect(typeof previewRoute.POST).toBe("function");
    expect(previewRoute.runtime).toBe("nodejs");
  });
});
