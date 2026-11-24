import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Incentive Rules → Delete programme, against a REAL in-memory Postgres (PGlite) running migrations 0131–0136 — with
// their triggers (a programme and a version are never erased; history is append-only). The server actions are the real
// ones: their permission check is the real Field Permissions resolver. Invented records only.
type Me = { id: string; email: string; isActive: boolean; isAdmin: boolean; name: string; departmentId: string | null };
const h = vi.hoisted(() => {
  process.env.DATABASE_URL = "postgres://nobody:nothing@db.invalid:1/never";
  return { db: null as unknown, me: null as null | Me };
});
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (fn: unknown) => fn, revalidateTag: vi.fn() }));
vi.mock("@/lib/db", () => ({
  get db() {
    if (!h.db) throw new Error("test database not ready");
    return h.db;
  },
}));
vi.mock("@/lib/auth/current", () => ({
  getCurrentEmployee: async () => h.me,
  requireUser: async () => {
    if (!h.me) throw new Error("not signed in");
    return h.me;
  },
  requireAdmin: async () => {
    if (!h.me?.isActive || !h.me.isAdmin) throw new Error("Forbidden");
    return h.me;
  },
}));
vi.mock("@/lib/auth/super-admin", () => ({ SUPER_ADMIN_EMAILS: [], isSuperAdmin: () => false }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitOrError: () => null }));

import * as schema from "@/db/schema";
import { createTestDb } from "./_pglite";
import { completeConfig } from "../fixtures/incentive-config";
import type { CategoryCode } from "@/lib/incentives/rules-config/spec";

let pg: Awaited<ReturnType<typeof createTestDb>>["pg"];
let act: typeof import("@/app/(masters)/master-setup/incentive-rules/actions");
let rules: typeof import("@/lib/queries/incentive-rules");
let manage: typeof import("@/lib/queries/incentive-manage");
const P: Record<string, Me> = {};
const prog: Record<string, string> = {};
const MIG = (f: string) => readFileSync(resolve(__dirname, `../../db/migrations/${f}`), "utf8");
const q1 = async <T = Record<string, unknown>>(sql: string, params: unknown[] = []) => (await pg.query<T>(sql, params)).rows;
const emp = async (key: string, isAdmin: boolean) => {
  const id = (await q1<{ id: string }>(`insert into employees (name, email, role, is_admin) values ($1, $2, 'both', $3) returning id`, [key, `${key.toLowerCase()}@example.test`, isAdmin]))[0]!.id;
  P[key] = { id, email: `${key.toLowerCase()}@example.test`, isActive: true, isAdmin, name: key, departmentId: null };
};
const as = (key: string) => (h.me = P[key]!);
/** Everything a programme holds, as one fingerprint (rows of every table that can name it). */
const fingerprint = async (programId: string) =>
  (await q1<{ f: string }>(`select md5(coalesce((select string_agg(t::text, '|' order by t::text) from incentive_programs t where id = $1), '') || coalesce((select string_agg(t::text, '|' order by t::text) from incentive_config_versions t where program_id = $1), '') || coalesce((select string_agg(s::text, '|' order by s::text) from incentive_config_settings s join incentive_config_versions v on v.id = s.version_id where v.program_id = $1), '') || coalesce((select count(*)::text from incentive_config_history where program_id = $1), '')) f`, [programId]))[0]!.f;
const statuses = async (programId: string) => (await q1<{ status: string }>(`select status from incentive_config_versions where program_id = $1 order by version_no`, [programId])).map((r) => r.status);

async function version(programKey: string, category: CategoryCode, upTo: "draft" | "submitted" | "approved" | "published" | "rejected") {
  const author = { id: P.Author!.id, name: "Author" };
  const checker = { id: P.Checker!.id, name: "Checker" };
  const c = completeConfig({}, [{ subjectType: "employee", subjectId: P.Staff!.id, role: null, subjectLabel: "Staff", mode: "include", effectiveFrom: "2025-01-01", effectiveTo: null }], category);
  const d = await rules.createDraft(author, { programId: prog[programKey]!, category, startFrom: "blank" });
  if (!d.ok) throw new Error(d.error);
  const s = await rules.saveDraft(author, d.versionId, 1, { ...c, settings: { ...c.settings, "payout.approvalSteps": 1, "payout.release": "afterApproval" } }, null);
  if (!s.ok) throw new Error(s.error);
  if (upTo === "draft") return;
  const sub = await rules.submit(author, d.versionId, s.rowVersion);
  if (!sub.ok) throw new Error(sub.error);
  if (upTo === "submitted") return;
  if (upTo === "rejected") {
    const r = await rules.reject(checker, d.versionId, sub.rowVersion, "Not like this");
    if (!r.ok) throw new Error(r.error);
    return;
  }
  const ap = await rules.approve(checker, d.versionId, sub.rowVersion, null);
  if (!ap.ok) throw new Error(ap.error);
  if (upTo === "published") {
    const pub = await rules.publish(checker, d.versionId, ap.rowVersion, "2026-12-01", { canBackdate: true });
    if (!pub.ok) throw new Error(pub.error);
  }
}

beforeAll(async () => {
  const made = await createTestDb({
    employees: schema.employees, departments: schema.departments, employeeDepartments: schema.employeeDepartments, fieldPermissionGrants: schema.fieldPermissionGrants,
    customerMasters: schema.customerMasters, vendorMasters: schema.vendorMasters, tallyImportBatches: schema.tallyImportBatches, tallyDocuments: schema.tallyDocuments, salesOrderPreclosures: schema.salesOrderPreclosures,
    products: schema.products, productCategories: schema.productCategories,
    customers: schema.customers, salesOrders: schema.salesOrders, invoices: schema.invoices, receipts: schema.receipts,
    leadBatches: schema.leadBatches, leadConversions: schema.leadConversions, clientMeetings: schema.clientMeetings, testimonials: schema.testimonials,
    incentiveSchemes: schema.incentiveSchemes, ruleVersions: schema.ruleVersions, incentivePeriods: schema.incentivePeriods, incentiveLedger: schema.incentiveLedger, payoutRuns: schema.payoutRuns, incentiveAudit: schema.incentiveAudit,
  });
  pg = made.pg;
  h.db = made.db;
  for (const f of ["0131_incentive_rule_config", "0132_incentive_category_a_calculation", "0133_incentive_category_a_inputs_approvals", "0134_incentive_category_b", "0135_incentive_categories_c_g", "0136_incentive_category_c_review"]) await pg.exec(MIG(`${f}.sql`));
  await emp("Staff", false);
  await emp("Admin", true); // an admin with no Incentive Rules grant
  await emp("Editor", true); // every other Incentive Rules right — but not delete
  await emp("Deleter", true); // incentive.rules.delete
  await emp("Author", true);
  await emp("Checker", true);
  for (const r of ["view", "edit", "submit", "approve", "publish", "backdate", "history"]) await pg.query(`insert into field_permission_grants (field_key, subject_type, subject_id, allowed) values ($1, 'employee', $2, true)`, [`incentive.rules.${r}`, P.Editor!.id]);
  await pg.query(`insert into field_permission_grants (field_key, subject_type, subject_id, allowed) values ('incentive.rules.delete', 'employee', $1, true)`, [P.Deleter!.id]);
  act = await import("@/app/(masters)/master-setup/incentive-rules/actions");
  rules = await import("@/lib/queries/incentive-rules");
  manage = await import("@/lib/queries/incentive-manage");
  for (const code of ["TEST1", "OTHER", "PUB", "SUB", "APP", "CALC"]) {
    const p = await rules.createProgram({ id: P.Author!.id, name: "Author" }, { code, name: `${code} programme`, description: null });
    if (!p.ok) throw new Error(p.error);
    prog[code] = p.programId;
  }
  // TEST1: three unused versions — two drafts and a rejected one. OTHER: a draft of its own (must stay untouched).
  await version("TEST1", "A", "draft");
  await version("TEST1", "B", "draft");
  await version("TEST1", "C", "rejected");
  await version("OTHER", "D", "draft");
  // Protected: published rules, a version in Rules Approval, an approved one awaiting publication, a calculated month.
  await version("PUB", "A", "draft");
  await version("PUB", "E", "published");
  await version("SUB", "B", "submitted");
  await version("APP", "C", "approved");
  await version("CALC", "A", "draft");
  await pg.exec(`set session_replication_role = replica`);
  await pg.query(`insert into incentive_calc_periods (program_id, category_code, month, status) values ($1, 'A', '2026-10-01', 'open')`, [prog.CALC]);
  await pg.exec(`set session_replication_role = default`);
}, 240_000);
afterAll(async () => {
  await pg?.close();
});

describe("who may delete a programme: the dedicated permission, checked on the server", () => {
  it("an ordinary employee, an admin without the right, and a holder of every OTHER Incentive Rules right are all refused — and nothing changes", async () => {
    const before = await fingerprint(prog.TEST1!);
    for (const who of ["Staff", "Admin", "Editor"]) {
      as(who);
      await expect(act.checkIncentiveProgramDeletion({ programId: prog.TEST1 }), who).rejects.toThrow("Forbidden");
      await expect(act.deleteIncentiveProgram({ programId: prog.TEST1, confirmCode: "TEST1" }), who).rejects.toThrow("Forbidden");
    }
    expect(await fingerprint(prog.TEST1!)).toBe(before);
  });
  it("the permission is a sensitive Field Permission, off by default, with no admin or super-admin bypass", async () => {
    const { PERMISSION_FIELDS } = await import("@/db/enums");
    expect(PERMISSION_FIELDS.find((f) => f.key === "incentive.rules.delete")).toMatchObject({ defaultAllowed: false, sensitive: true, adminBypass: false, superAdminBypass: false, group: "Incentive Rules" });
  });
});

describe("deleting a programme with unused drafts", () => {
  it("shows exactly what goes: its own drafts and rejected version — nothing of another programme", async () => {
    as("Deleter");
    const r = await act.checkIncentiveProgramDeletion({ programId: prog.TEST1 });
    expect(r).toMatchObject({ ok: true, deletion: { code: "TEST1", name: "TEST1 programme", blockers: [] } });
    if (!r.ok) throw new Error(r.error);
    // Version numbers count per category, so each category's first version is version 1.
    expect(r.deletion.drafts.map((d) => [d.categoryCode, d.versionNo, d.status])).toEqual([["A", 1, "draft"], ["B", 1, "draft"], ["C", 1, "rejected"]]);
  });
  it("needs the programme's code typed back; a wrong code changes nothing", async () => {
    as("Deleter");
    const before = await fingerprint(prog.TEST1!);
    expect(await act.deleteIncentiveProgram({ programId: prog.TEST1, confirmCode: "OTHER" })).toEqual({ ok: false, error: "Type the programme's code, TEST1, to confirm. Nothing was deleted." });
    expect(await fingerprint(prog.TEST1!)).toBe(before);
  });
  it("discards its three versions and deactivates it — another programme untouched, nothing erased, every step in the history", async () => {
    as("Deleter");
    const other = await fingerprint(prog.OTHER!);
    const counts = async () => (await q1(`select (select count(*)::int from incentive_programs) p, (select count(*)::int from incentive_config_versions) v, (select count(*)::int from incentive_config_settings) s, (select count(*)::int from incentive_config_eligibility) e`))[0];
    const before = await counts();
    const historyBefore = (await q1<{ n: number }>(`select count(*)::int n from incentive_config_history where program_id = $1`, [prog.TEST1]))[0]!.n;
    expect(await act.deleteIncentiveProgram({ programId: prog.TEST1, confirmCode: "TEST1" })).toEqual({ ok: true, discarded: 3 });
    expect(await statuses(prog.TEST1!)).toEqual(["discarded", "discarded", "discarded"]);
    expect((await q1(`select is_active from incentive_programs where id = $1`, [prog.TEST1]))[0]).toEqual({ is_active: false });
    expect(await fingerprint(prog.OTHER!)).toBe(other);
    expect(await statuses(prog.OTHER!)).toEqual(["draft"]);
    expect(await counts()).toEqual(before); // no row erased anywhere
    const added = await q1<{ action: string; version_id: string | null; note: string; actor_name: string }>(`select action, version_id, note, actor_name from incentive_config_history where program_id = $1 order by event_no offset $2`, [prog.TEST1, historyBefore]);
    expect(added.map((h) => h.action)).toEqual(["discard", "discard", "discard", "update_program"]);
    expect(added.every((h) => h.actor_name === "Deleter")).toBe(true);
    expect(added[3]!.note).toBe("Programme deleted: 3 draft versions discarded, the programme deactivated; its records and history are kept.");
  });
  it("a deleted programme leaves the Incentive Tracker's programme lists; Incentive Rules still lists it, apart, with its history", async () => {
    expect((await manage.programOptions()).map((p) => p.code)).toEqual(["APP", "CALC", "OTHER", "PUB", "SUB"]);
    const all = await rules.listProgramsWithVersions();
    expect(all.programs.find((p) => p.code === "TEST1")).toMatchObject({ isActive: false });
  });
  it("can't be deleted twice, and the database still refuses to erase it", async () => {
    as("Deleter");
    expect(await act.deleteIncentiveProgram({ programId: prog.TEST1, confirmCode: "TEST1" })).toEqual({ ok: false, error: expect.stringMatching(/^TEST1 programme \(TEST1\) can't be deleted: It is already deleted \(inactive\)\./) });
    await expect(pg.query(`delete from incentive_programs where id = $1`, [prog.TEST1])).rejects.toThrow(/never deleted/);
    await expect(pg.query(`delete from incentive_config_versions where program_id = $1`, [prog.TEST1])).rejects.toThrow(/never deleted/);
    await expect(pg.query(`delete from incentive_config_history where program_id = $1`, [prog.TEST1])).rejects.toThrow(/append-only/);
  });
});

describe("a programme with anything protected can't be deleted — with the exact reason, and nothing changed", () => {
  it.each([
    ["PUB", /It has published rules — version 1 \(Category E\)\. A published version is never deleted/],
    ["SUB", /version 1 \(Category B\) is waiting for Rules Approval: withdraw or reject it first/],
    ["APP", /version 1 \(Category C\) is approved and waiting to be published: return it to draft first/],
    ["CALC", /It has incentive records — 1 calculated month \(with their approvals and payments\)\. Calculations, approvals, releases and payments are financial records and are never deleted/],
  ])("%s", async (code, reason) => {
    as("Deleter");
    const before = await fingerprint(prog[code]!);
    const check = await act.checkIncentiveProgramDeletion({ programId: prog[code] });
    if (!check.ok) throw new Error(check.error);
    expect(check.deletion.blockers.join(" ")).toMatch(reason);
    const r = await act.deleteIncentiveProgram({ programId: prog[code], confirmCode: code });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toMatch(reason);
      expect(r.error).toMatch(/Nothing was deleted\.$/);
    }
    expect(await fingerprint(prog[code]!)).toBe(before);
  });
  it("an inactive programme that still has records stays in the Incentive Tracker's lists", async () => {
    await pg.query(`update incentive_programs set is_active = false where id = $1`, [prog.CALC]);
    expect((await manage.programOptions()).map((p) => p.code)).toContain("CALC");
    await pg.query(`update incentive_programs set is_active = true where id = $1`, [prog.CALC]);
  });
  it("an unknown programme is refused plainly", async () => {
    as("Deleter");
    expect(await act.checkIncentiveProgramDeletion({ programId: "99999999-9999-4999-8999-999999999999" })).toEqual({ ok: false, error: "That programme doesn't exist." });
    expect(await act.deleteIncentiveProgram({ programId: "99999999-9999-4999-8999-999999999999", confirmCode: "X" })).toEqual({ ok: false, error: "That programme doesn't exist." });
  });
});
