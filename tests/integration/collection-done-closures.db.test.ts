import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// REAL-POSTGRES tests (in-memory PGlite; the tables from migrations 0114, 0117, 0119, 0125 and 0144 themselves) of
// COLLECTION DONE (Collection Tracker) and PAYMENT DONE (Commitments): both move a company to Collection Logs through
// the one closure mechanism, and a newly confirmed Bulk Upload returns a logged company to the Tracker only when it
// gives it a non-zero Debit or Credit (at ₹0 / ₹0 or absent it stays in Logs). Every upload goes through the REAL preview and import actions, every completion through the
// REAL completeCollection action, and the Tracker and Collection Logs are the REAL pages with the real capability
// resolvers over real grant rows. Mocked: who is signed in, and which companies their Collection scope covers.
// Made-up companies and people only — nothing here can reach a shared or production database.
type Me = { id: string; isAdmin: boolean; isActive: boolean; email: string; name: string; departmentId: null };
type Scope = { kind: "all" } | { kind: "coordinator"; label: string };
const h = vi.hoisted(() => {
  process.env.DATABASE_URL = "postgres://nobody:nothing@db.invalid:1/never";
  return { db: null as unknown, me: null as null | Me, scope: { kind: "all" } as Scope };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/collections/scope-server", () => ({ collectionScopeFor: async () => h.scope }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (fn: unknown) => fn, revalidateTag: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitOrError: () => null }));
vi.mock("@/lib/db", () => ({
  get db() {
    if (!h.db) throw new Error("test database not ready");
    return h.db;
  },
}));
vi.mock("@/lib/auth/current", () => ({
  getCurrentEmployee: async () => h.me,
  requireUser: async () => h.me,
  requireAdmin: async () => {
    if (!h.me?.isActive || !h.me.isAdmin) throw new Error("Forbidden");
    return h.me;
  },
}));
vi.mock("@/components/collections/collection-tracker", () => ({ CollectionTracker: () => null }));
vi.mock("@/components/collections/collection-logs", () => ({ CollectionLogsList: () => null, LogsLoadError: () => null, LogsShell: ({ children }: { children: ReactNode }) => children }));

import * as schema from "@/db/schema";
import { createTestDb } from "./_pglite";
import type { CapabilityProof } from "@/lib/auth/capability";
import { COLLECTION_DONE_NOT_READY, DONE_MARK_RETIRED } from "@/lib/collections/marks";
import { closureLabel } from "@/lib/collections/balances/closures";

const sqlOf = (n: string) => readFileSync(resolve(__dirname, "../../db/migrations", n), "utf8");
type Pg = Awaited<ReturnType<typeof createTestDb>>["pg"];
let pg: Pg;
let bulk: typeof import("@/app/(collection-module)/collection/tracker/bulk-actions");
let marks: typeof import("@/app/(collection-module)/collection/marks-actions");
let writer: typeof import("@/lib/queries/collection-closures-write");
let reads: typeof import("@/lib/queries/collection-closures");
let TrackerPage: (typeof import("@/app/(collection-module)/collection/tracker/page"))["default"];
let LogsPage: (typeof import("@/app/(collection-module)/collection/logs/page"))["default"];

const E = { admin: "", staff: "", admin2: "" };
const as = (who: keyof typeof E) => (h.me = { id: E[who], isAdmin: who !== "staff", isActive: true, email: `${who}@example.test`, name: who, departmentId: null });
const ids: Record<string, string> = {};

const COMPANIES: [name: string, key: string, coordinator: string | null][] = [
  ["Alpha Traders", "alphatraders", "MANGESH"],
  ["Beta Works", "betaworks", "MANGESH"],
  ["Gamma Pvt Ltd", "gammapvtltd", "RIYA"],
  ["Delta Co", "deltaco", null],
  ["Eta Inc", "etainc", null],
  ["Theta Ltd", "thetaltd", "RIYA"],
  ["Iota LLP", "iotallp", null],
  ["Kappa Corp", "kappacorp", null],
  ["Zeta Ltd", "zetaltd", null],
];
const ALL = COMPANIES.map((c) => c[0]).sort();
const inTracker = (logged: string[]) => ALL.filter((n) => !logged.includes(n));

// Every company's balance in the first files. Theta has ₹0 / ₹0; Zeta Ltd is never in a file.
const BASE_ROWS: [string, string, string][] = [
  ["Alpha Traders", "1,000.00", "0.00"],
  ["Beta Works", "0.00", "2000.00"],
  ["Gamma Pvt Ltd", "500.00", "-"],
  ["Delta Co", "300.00", "0.00"],
  ["Eta Inc", "100.00", "0.00"],
  ["Theta Ltd", "0.00", "0.00"],
  ["Iota LLP", "50.00", "0.00"],
  ["Kappa Corp", "75.00", "0.00"],
];

const cellPaise = (v: string) => {
  const s = v.trim().replace(/^₹\s*/, "").replace(/,/g, "");
  return s === "" || /^[-–—]$/.test(s) ? 0 : Math.round(Number(s) * 100);
};
/** The sheet's raw cells, as the browser sends them, with a Grand Total that matches the rows. */
const grid = (rows: [string, string, string][]) => {
  const sum = (i: 1 | 2) => (rows.reduce((t, r) => t + cellPaise(r[i]), 0) / 100).toFixed(2);
  return [["JMT (from 1-Apr-26)", "", ""], ["1-Apr-26 to 31-Oct-26", "", ""], ["Particulars", "", ""], ["", "Debit", "Credit"], ...rows, ["Grand Total", sum(1), sum(2)]];
};
const body = (rows: [string, string, string][]) => ({ fileName: "Collection.xls", sheetName: "Sundry Debtors", grid: grid(rows) });

/** A confirmed upload exactly as the screen does it: preview, then import with what the preview showed. */
async function upload(rows: [string, string, string][]) {
  const p = await bulk.previewCollectionBalances(body(rows));
  if (!p.ok) throw new Error(`preview: ${p.error}`);
  const r = await bulk.importCollectionBalances({ ...body(rows), previousSnapshotId: p.preview.replacement.previous?.id ?? null, expected: p.preview.summary.fingerprint, confirm: true });
  if (!r.ok) throw new Error(`import: ${r.error}`);
  return r.result;
}

function findProps(node: ReactNode, name: string): Record<string, unknown> | null {
  if (!isValidElement(node)) return null;
  const el = node as ReactElement<Record<string, unknown> & { children?: ReactNode }>;
  if (typeof el.type === "function" && (el.type as { name?: string }).name === name) return el.props;
  const kids = el.props.children;
  for (const k of Array.isArray(kids) ? kids : [kids]) {
    const f = findProps(k as ReactNode, name);
    if (f) return f;
  }
  return null;
}
type Row = { partyName: string; masterId: string; debit: number | null; credit: number | null };
/** What the Tracker page lists (names sorted), and its note about Collection Logs. */
async function tracker() {
  const props = (await findProps(await TrackerPage(), "CollectionTracker"))!;
  const rows = props.rows as Row[];
  return {
    names: rows.map((r) => r.partyName).sort(),
    rows: Object.fromEntries(rows.map((r) => [r.partyName, r])),
    logsNote: props.logsNote as { count: number; href: string | null } | undefined,
  };
}
type LogRow = {
  companyName: string;
  closeReason: string;
  closeSourceKey: string;
  closedByName: string | null;
  finalOutstanding: string | null;
  reopenedAt: Date | null;
  reopenReason: string | null;
  reopenSourceRef: string | null;
  reopenedByName: string | null;
};
/** What the Collection Logs page lists. */
async function logs() {
  const props = (await findProps((await LogsPage()) as ReactNode, "CollectionLogsList"))!;
  const rows = props.rows as LogRow[];
  return { all: rows, open: rows.filter((r) => r.reopenedAt === null).map((r) => r.companyName).sort() };
}

type Episode = {
  id: string;
  company: string;
  close_reason: string;
  close_source_key: string;
  close_source_ref: string | null;
  final_outstanding: string | null;
  final_debit: string | null;
  final_credit: string | null;
  as_of_date: string | null;
  closed_by_id: string | null;
  closed_at: Date;
  reopened_at: Date | null;
  reopen_reason: string | null;
  reopen_source_ref: string | null;
  reopened_by_id: string | null;
};
const episodes = async (company?: string) =>
  (
    await pg.query<Episode>(
      `select c.id, m.company_name company, c.close_reason, c.close_source_key, c.close_source_ref, c.final_outstanding::text final_outstanding,
              c.final_debit::text final_debit, c.final_credit::text final_credit, c.as_of_date::text as_of_date, c.closed_by_id, c.closed_at,
              c.reopened_at, c.reopen_reason, c.reopen_source_ref, c.reopened_by_id
       from collection_closures c join collection_master_companies m on m.id = c.company_id
       ${company ? "where m.company_name = $1" : ""}
       order by m.company_name, c.closed_at, c.id`,
      company ? [company] : [],
    )
  ).rows;
const openNames = async () => (await episodes()).filter((e) => e.reopened_at === null).map((e) => e.company).sort();
const master = async () =>
  (await pg.query<{ id: string; company_name: string; coordinator_label: string | null }>(`select id, company_name, coordinator_label from collection_master_companies order by company_name`)).rows;
const grant = (key: string, who: keyof typeof E, allowed = true) =>
  pg.query(
    `insert into field_permission_grants (field_key, subject_type, subject_id, allowed) values ($1, 'employee', $2, $3)
     on conflict do nothing`,
    [key, E[who], allowed],
  );
const proofFor = (who: keyof typeof E) => ({ employeeId: E[who], capability: "collection.done.set" }) as unknown as CapabilityProof<"collection.done.set">;
const complete = (companies: string[], origin: "tracker" | "commitments") => marks.completeCollection({ companyIds: companies.map((n) => ids[n]!), origin });

beforeAll(async () => {
  const made = await createTestDb({
    employees: schema.employees,
    customerMasters: schema.customerMasters,
    departments: schema.departments,
    employeeDepartments: schema.employeeDepartments,
    fieldPermissionGrants: schema.fieldPermissionGrants,
    collectionMasterImports: schema.collectionMasterImports,
    collectionMasterCompanies: schema.collectionMasterCompanies,
    collectionFollowups: schema.collectionFollowups,
  });
  pg = made.pg;
  h.db = made.db;
  // Everything a production database has before 0144: commitments, balances, closures, marks.
  for (const m of ["0114_collection_commitments.sql", "0117_collection_balances.sql", "0119_collection_closures.sql", "0125_collection_company_marks.sql"]) await pg.exec(sqlOf(m));
  const emp = async (name: string, isAdmin: boolean) => (await pg.query<{ id: string }>(`insert into employees (name, email, role, is_admin) values ($1, $2, 'both', $3) returning id`, [name, `${name}@example.test`, isAdmin])).rows[0]!.id;
  E.admin = await emp("admin", true);
  E.staff = await emp("staff", false);
  E.admin2 = await emp("admin2", true);
  // collection.done.set is sensitive: an explicit grant, never implied by admin status. admin2 is an admin without it.
  for (const key of ["collection.view", "collection.balances.import", "collection.logs.view", "collection.done.set"]) await grant(key, "admin");
  for (const key of ["collection.view", "collection.logs.view"]) {
    await grant(key, "staff");
    await grant(key, "admin2");
  }
  await pg.query(`insert into module_access_grants (module_id, subject_type, subject_id, allowed) values ('collection', 'employee', $1, true)`, [E.staff]);
  for (const [name, key, coord] of COMPANIES) {
    ids[name] = (await pg.query<{ id: string }>(`insert into collection_master_companies (company_name, name_key, coordinator_label) values ($1, $2, $3) returning id`, [name, key, coord])).rows[0]!.id;
  }
  bulk = await import("@/app/(collection-module)/collection/tracker/bulk-actions");
  marks = await import("@/app/(collection-module)/collection/marks-actions");
  writer = await import("@/lib/queries/collection-closures-write");
  reads = await import("@/lib/queries/collection-closures");
  TrackerPage = (await import("@/app/(collection-module)/collection/tracker/page")).default;
  LogsPage = (await import("@/app/(collection-module)/collection/logs/page")).default;
  as("admin");
}, 180_000);
afterAll(async () => {
  await pg?.close();
});

describe("before migration 0144 (code deployed first)", () => {
  it("Collection Done and Payment Done write nothing and say 0144 is pending; uploads keep the ₹0 rule", async () => {
    const first = await upload(BASE_ROWS);
    expect(first.movement).toEqual({ status: "ok", toLogs: 1, toTracker: 0 }); // Theta: ₹0 / ₹0
    expect(await complete(["Alpha Traders"], "tracker")).toEqual({ ok: false, error: COLLECTION_DONE_NOT_READY });
    expect(await complete(["Beta Works"], "commitments")).toEqual({ ok: false, error: COLLECTION_DONE_NOT_READY });
    expect(COLLECTION_DONE_NOT_READY).toMatch(/0144/);
    expect(await writer.closeAsCollectionDone(proofFor("admin"), { companyIds: [ids["Alpha Traders"]!], origin: "tracker" })).toEqual({ status: "not-installed" });
    expect(await openNames()).toEqual(["Theta Ltd"]);
    // The same file again: a listed ₹0 company stays in Logs (the same upload rule as after 0144).
    const again = await upload(BASE_ROWS);
    expect(again.movement).toEqual({ status: "ok", toLogs: 0, toTracker: 0 });
    expect(await episodes("Theta Ltd")).toHaveLength(1);
    expect((await tracker()).names).toEqual(inTracker(["Theta Ltd"]));
  });
});

describe("after migration 0144", () => {
  beforeAll(async () => {
    await pg.exec(sqlOf("0144_collection_done_closures.sql"));
  });

  it("1: Collection Done in the Tracker moves the company to Collection Logs — who, when, where and the latest upload's figures — and it leaves the Tracker", async () => {
    // An older done mark (0125), which only faded the row, is cleared by the move — with who and when.
    await pg.query(`insert into collection_company_marks (company_id, kind, set_by_id) values ($1, 'done', $2)`, [ids["Alpha Traders"], E.staff]);
    const before = Date.now();
    expect(await complete(["Alpha Traders"], "tracker")).toEqual({ ok: true, updated: 1, skipped: 0 });
    const [e, ...more] = await episodes("Alpha Traders");
    expect(more).toEqual([]);
    expect(e).toMatchObject({
      close_reason: "collection_done",
      close_source_key: "collection-tracker-done",
      close_source_ref: null,
      final_outstanding: null, // a person's decision: no outstanding is worked out or made up
      final_debit: "1000.00",
      final_credit: "0.00",
      as_of_date: "2026-10-31",
      closed_by_id: E.admin,
      reopened_at: null,
    });
    expect(e!.closed_at.getTime()).toBeGreaterThanOrEqual(before - 60_000);
    const mark = (await pg.query<{ cleared_by_id: string | null; cleared_at: Date | null }>(`select cleared_by_id, cleared_at from collection_company_marks where company_id = $1`, [ids["Alpha Traders"]])).rows;
    expect(mark).toHaveLength(1);
    expect(mark[0]!.cleared_by_id).toBe(E.admin);
    expect(mark[0]!.cleared_at).toBeInstanceOf(Date);
    // Moved, not faded or sunk: the Tracker no longer lists it; Collection Logs does.
    const t = await tracker();
    expect(t.names).toEqual(inTracker(["Alpha Traders", "Theta Ltd"]));
    expect(t.logsNote).toEqual({ count: 2, href: "/collection/logs" });
    const l = await logs();
    expect(l.open).toEqual(["Alpha Traders", "Theta Ltd"]);
    expect(l.all.find((r) => r.companyName === "Alpha Traders")).toMatchObject({ closeReason: "collection_done", closeSourceKey: "collection-tracker-done", closedByName: "admin", finalOutstanding: null });
  });

  it("2 + 3: Payment Done on Commitments goes through the same action into the same closure table; the commitment stays as it was", async () => {
    await pg.query(`insert into collection_commitments (company_id, committed_amount, committed_date, recorded_by_id) values ($1, 2000, '2026-12-15', $2)`, [ids["Beta Works"], E.staff]);
    const commitment = async () => (await pg.query(`select * from collection_commitments where company_id = $1`, [ids["Beta Works"]])).rows;
    const kept = await commitment();
    expect(await complete(["Beta Works"], "commitments")).toEqual({ ok: true, updated: 1, skipped: 0 });
    expect(await episodes("Beta Works")).toEqual([
      expect.objectContaining({
        close_reason: "collection_done",
        close_source_key: "collection-commitments-payment-done",
        close_source_ref: null,
        final_outstanding: null,
        final_debit: "0.00",
        final_credit: "2000.00",
        as_of_date: "2026-10-31",
        closed_by_id: E.admin,
        reopened_at: null,
      }),
    ]);
    expect(await commitment()).toEqual(kept); // amount, date and who recorded it: untouched
    // What the Commitments page reads to show the company as done (no longer pending), and why.
    const open = await reads.openClosuresFor([ids["Alpha Traders"]!, ids["Beta Works"]!, ids["Gamma Pvt Ltd"]!]);
    expect(open.storageReady).toBe(true);
    const alpha = open.byCompany.get(ids["Alpha Traders"]!)!;
    const beta = open.byCompany.get(ids["Beta Works"]!)!;
    expect(closureLabel(alpha.closeReason, alpha.closeSourceKey)).toBe("Collection done");
    expect(closureLabel(beta.closeReason, beta.closeSourceKey)).toBe("Payment done");
    expect(beta.closedByName).toBe("admin");
    expect(open.byCompany.has(ids["Gamma Pvt Ltd"]!)).toBe(false);
    expect((await tracker()).names).toEqual(inTracker(["Alpha Traders", "Beta Works", "Theta Ltd"]));
  });

  it("4: a repeated or concurrent completion never makes a second open episode", async () => {
    // Again, from either page: already in Collection Logs → skipped, nothing written.
    expect(await complete(["Alpha Traders"], "tracker")).toEqual({ ok: true, updated: 0, skipped: 1 });
    expect(await complete(["Beta Works"], "tracker")).toEqual({ ok: true, updated: 0, skipped: 1 });
    // A bulk request naming a company twice, plus one already in Logs.
    expect(await complete(["Delta Co", "Kappa Corp", "Delta Co", "Alpha Traders"], "tracker")).toEqual({ ok: true, updated: 2, skipped: 1 });
    // Two people at once: the second write reaches the writer after the first committed — the database's
    // one-open-episode index decides, so it moves nobody.
    expect(await writer.closeAsCollectionDone(proofFor("admin"), { companyIds: [ids["Delta Co"]!], origin: "commitments" })).toEqual({ status: "ok", closed: [] });
    await expect(
      pg.query(`insert into collection_closures (company_id, close_reason, close_source_key, closed_by_id) values ($1, 'collection_done', 'x', $2)`, [ids["Delta Co"], E.admin]),
    ).rejects.toMatchObject({ code: "23505" });
    for (const n of ["Alpha Traders", "Beta Works", "Delta Co", "Kappa Corp"]) expect(await episodes(n)).toHaveLength(1);
    expect(await openNames()).toEqual(["Alpha Traders", "Beta Works", "Delta Co", "Kappa Corp", "Theta Ltd"]);
    // A new old-style done mark is refused: Collection Done moves the company instead.
    expect(await marks.setCompanyMarks({ companyIds: [ids["Eta Inc"]], kind: "done", active: true })).toEqual({ ok: false, error: DONE_MARK_RETIRED });
    expect((await pg.query(`select 1 from collection_company_marks where company_id = $1`, [ids["Eta Inc"]])).rows).toEqual([]);
  });

  it("11: the permission and the scope are checked on the server for every request, from either page", async () => {
    const before = await episodes();
    // No collection.done.set → Forbidden, before anything is read or written.
    as("staff");
    await expect(complete(["Eta Inc"], "tracker")).rejects.toThrow("Forbidden");
    await expect(complete(["Eta Inc"], "commitments")).rejects.toThrow("Forbidden");
    // An admin without the explicit grant is refused too (sensitive: no admin bypass).
    as("admin2");
    await expect(complete(["Eta Inc"], "commitments")).rejects.toThrow("Forbidden");
    expect(await episodes()).toEqual(before);
    // With the grant, a Sales Coordinator moves only companies in their own scope.
    await grant("collection.done.set", "staff");
    as("staff");
    h.scope = { kind: "coordinator", label: "RIYA" };
    expect(await complete(["Gamma Pvt Ltd", "Eta Inc", "Iota LLP"], "tracker")).toEqual({ ok: true, updated: 1, skipped: 2 });
    expect(await episodes("Gamma Pvt Ltd")).toEqual([expect.objectContaining({ close_reason: "collection_done", closed_by_id: E.staff, reopened_at: null })]);
    expect(await episodes("Eta Inc")).toEqual([]);
    expect(await episodes("Iota LLP")).toEqual([]);
    // A malformed request (wrong origin, non-id, empty, extra field) is refused and writes nothing.
    for (const bad of [
      { companyIds: [ids["Theta Ltd"]], origin: "logs" },
      { companyIds: ["Theta Ltd"], origin: "tracker" },
      { companyIds: [], origin: "tracker" },
      { companyIds: [ids["Theta Ltd"]], origin: "tracker", actorId: E.admin },
    ]) {
      expect(await marks.completeCollection(bad)).toMatchObject({ ok: false });
    }
    h.scope = { kind: "all" };
    as("admin");
    expect(await openNames()).toEqual(["Alpha Traders", "Beta Works", "Delta Co", "Gamma Pvt Ltd", "Kappa Corp", "Theta Ltd"]);
  });

  let reopenSnapshot = "";
  it("1–5: a confirmed upload returns a logged company only on a non-zero Debit or Credit; at zero, with dashes, absent, unmatched or conflicting it stays", async () => {
    const history = await episodes();
    const r = await upload([
      ["Alpha Traders", "0.00", "0.00"], // 3: Collection Done, both zero → stays in Logs
      ["Beta Works", "-", "-"], // 4: Payment Done, both dashes (read as 0) → stays in Logs
      ["Delta Co", "0.00", "750.00"], // 2: Collection Done, non-zero Credit → back to the Tracker
      ["Theta Ltd", "1,500.00", "-"], // 1: ₹0 closure, non-zero Debit → back to the Tracker
      ["Kappa Corp", "10.00", "0.00"], // listed twice with different figures: rejected → stays in Logs
      ["Kappa Corp", "20.00", "0.00"],
      ["Delta Company", "0.00", "0.00"], // not in the Collection Master ("Delta Co" is a different name): moves nobody
      ["Eta Inc", "0", "0"], // in the Tracker, ₹0 / ₹0 → Collection Logs (the ₹0 rule)
      ["Iota LLP", "50.00", "-"], // in the Tracker, non-zero → stays
      // 5: Gamma Pvt Ltd (Collection Done by a coordinator) is not in the file → stays in Logs. Zeta Ltd is never in a file.
    ]);
    reopenSnapshot = r.snapshotId;
    expect(r.movement).toEqual({ status: "ok", toLogs: 1, toTracker: 2 });
    expect(r.skipped).toMatchObject({ unmatched: 1, conflicts: 2 });

    // The earlier episodes are kept, not deleted or rewritten — only marked reopened, with the upload, who and when.
    for (const n of ["Delta Co", "Theta Ltd"]) {
      const [e, ...more] = await episodes(n);
      expect(more).toEqual([]); // no new episode in the same upload
      const was = history.find((x) => x.company === n)!;
      expect(e).toEqual({ ...was, reopened_at: expect.any(Date), reopen_reason: "outstanding_positive", reopen_source_ref: r.snapshotId, reopened_by_id: E.admin });
    }
    // Zero, dashes, absent, rejected or unmatched → still in Logs with the same one episode, untouched (no second episode).
    for (const n of ["Alpha Traders", "Beta Works", "Gamma Pvt Ltd", "Kappa Corp"]) expect(await episodes(n)).toEqual(history.filter((x) => x.company === n));
    // The ₹0 rule still moves a Tracker company that was never closed.
    expect(await episodes("Eta Inc")).toEqual([
      expect.objectContaining({ close_reason: "outstanding_zero", close_source_key: "tracker-balances-upload", close_source_ref: r.snapshotId, final_outstanding: "0.00", final_debit: "0.00", final_credit: "0.00", reopened_at: null }),
    ]);
    expect(await openNames()).toEqual(["Alpha Traders", "Beta Works", "Eta Inc", "Gamma Pvt Ltd", "Kappa Corp"]);

    // One active Tracker entry each, with this upload's figures.
    const t = await tracker();
    expect(t.names).toEqual(inTracker(["Alpha Traders", "Beta Works", "Eta Inc", "Gamma Pvt Ltd", "Kappa Corp"]));
    for (const n of t.names) expect(t.names.filter((x) => x === n)).toHaveLength(1);
    expect(t.rows["Delta Co"]).toMatchObject({ masterId: ids["Delta Co"], debit: 0, credit: 750 });
    expect(t.rows["Theta Ltd"]).toMatchObject({ masterId: ids["Theta Ltd"], debit: 1500, credit: 0 });
    expect(t.logsNote).toEqual({ count: 5, href: "/collection/logs" });

    // Collection Logs keeps the history, showing why each episode closed and why it reopened.
    const l = await logs();
    expect(l.open).toEqual(["Alpha Traders", "Beta Works", "Eta Inc", "Gamma Pvt Ltd", "Kappa Corp"]);
    expect(l.all.find((x) => x.companyName === "Delta Co")).toMatchObject({
      closeReason: "collection_done",
      closeSourceKey: "collection-tracker-done",
      closedByName: "admin",
      reopenReason: "outstanding_positive",
      reopenSourceRef: r.snapshotId,
      reopenedByName: "admin",
    });
    expect(l.all.find((x) => x.companyName === "Theta Ltd")).toMatchObject({ closeReason: "outstanding_zero", reopenReason: "outstanding_positive" });
  });

  it("a reopened company can be completed again: a NEW episode, the reopened one stays in the history", async () => {
    expect(await complete(["Delta Co"], "commitments")).toEqual({ ok: true, updated: 1, skipped: 0 });
    const rows = await episodes("Delta Co");
    expect(rows.map((e) => [e.close_source_key, e.reopen_reason])).toEqual([
      ["collection-tracker-done", "outstanding_positive"],
      ["collection-commitments-payment-done", null],
    ]);
    expect(rows[1]).toMatchObject({ final_debit: "0.00", final_credit: "750.00" }); // the latest upload's figures
    expect(rows[0]!.reopen_source_ref).toBe(reopenSnapshot);
  });

  it("no Logs → Tracker → Logs: companies at ₹0 in every upload stay in Logs with one episode; a balance still brings one back", async () => {
    const before = await episodes();
    const r = await upload([
      ["Alpha Traders", "0", "0"], // Collection Done, zero again → stays
      ["Beta Works", "–", "—"], // Payment Done, dashes again → stays
      ["Eta Inc", "-", "-"], // ₹0 closure, still zero → stays
      ["Delta Co", "250.00", "0.00"], // Payment Done, non-zero Debit → back
      ["Theta Ltd", "0.00", "0.00"], // in the Tracker since the last upload, now ₹0 → Logs (the ₹0 rule)
    ]);
    expect(r.movement).toEqual({ status: "ok", toLogs: 1, toTracker: 1 });
    for (const n of ["Alpha Traders", "Beta Works", "Eta Inc"]) expect(await episodes(n)).toEqual(before.filter((x) => x.company === n));
    expect((await episodes("Theta Ltd")).map((e) => [e.close_reason, e.reopen_reason])).toEqual([
      ["outstanding_zero", "outstanding_positive"],
      ["outstanding_zero", null],
    ]);
    // And once more: nothing listed at ₹0 moves.
    const steady = await episodes();
    const again = await upload([
      ["Alpha Traders", "0.00", "0.00"],
      ["Beta Works", "-", "-"],
      ["Theta Ltd", "-", "-"],
    ]);
    expect(again.movement).toEqual({ status: "ok", toLogs: 0, toTracker: 0 });
    expect(await episodes()).toEqual(steady);
    expect(await openNames()).toEqual(["Alpha Traders", "Beta Works", "Eta Inc", "Gamma Pvt Ltd", "Kappa Corp", "Theta Ltd"]);
  });
});

describe("nothing is deleted or merged", () => {
  it("every company keeps its one Collection Master id, name and coordinator; no company was created; episodes were only added", async () => {
    expect((await master()).map((c) => [c.company_name, c.id, c.coordinator_label])).toEqual(
      [...COMPANIES].sort((a, b) => a[0].localeCompare(b[0])).map(([n, , coord]) => [n, ids[n], coord]),
    );
    expect((await pg.query(`select committed_amount::text a, committed_date::text d from collection_commitments`)).rows).toEqual([{ a: "2000.00", d: "2026-12-15" }]);
    const all = await episodes();
    expect(all.filter((e) => e.reopened_at === null).map((e) => e.company).sort()).toEqual(await openNames());
    // One open episode per company at most, whatever the reasons.
    const open = all.filter((e) => e.reopened_at === null).map((e) => e.company);
    expect(new Set(open).size).toBe(open.length);
  });
});
