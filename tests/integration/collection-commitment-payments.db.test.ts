import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// REAL-POSTGRES tests (in-memory PGlite; the tables from migrations 0114, 0117, 0119, 0125, 0144 and 0148 themselves)
// of commitment part payments: the REAL actions, the REAL Commitments page and the real capability resolvers over real
// grant rows. Made-up companies and people only — nothing here can reach a shared or production database.
type Me = { id: string; isAdmin: boolean; isActive: boolean; email: string; name: string; departmentId: null };
const h = vi.hoisted(() => {
  process.env.DATABASE_URL = "postgres://nobody:nothing@db.invalid:1/never";
  return { db: null as unknown, me: null as null | Me };
});
vi.mock("server-only", () => ({}));
vi.mock("@/lib/collections/scope-server", () => ({ collectionScopeFor: async () => ({ kind: "all" }) }));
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
  requireAdmin: async () => h.me,
}));

import * as schema from "@/db/schema";
import { createTestDb } from "./_pglite";

const sqlOf = (n: string) => readFileSync(resolve(__dirname, "../../db/migrations", n), "utf8");
type Pg = Awaited<ReturnType<typeof createTestDb>>["pg"];
let pg: Pg;
let actions: typeof import("@/app/(collection-module)/collection/commitments/actions");
let marks: typeof import("@/app/(collection-module)/collection/marks-actions");
let CommitmentsPage: (typeof import("@/app/(collection-module)/collection/commitments/page"))["default"];

const E = { writer: "", viewer: "" };
const as = (who: keyof typeof E) => (h.me = { id: E[who], isAdmin: true, isActive: true, email: `${who}@example.test`, name: who, departmentId: null });
const ids: Record<string, string> = {};

/** A company with one commitment of `amount`. */
async function company(name: string, amount = "50000.00") {
  ids[name] = (await pg.query<{ id: string }>(`insert into collection_master_companies (company_name, name_key, coordinator_label) values ($1, $2, 'MANGESH') returning id`, [name, name.toLowerCase().replace(/\W/g, "")])).rows[0]!.id;
  await commit(name, amount);
}
const commit = async (name: string, amount: string) =>
  (await pg.query(`insert into collection_commitments (company_id, committed_amount, committed_date, recorded_by_id) values ($1, $2, '2026-12-15', $3)`, [ids[name], amount, E.writer]));
const commitmentId = async (name: string) =>
  (await pg.query<{ id: string }>(`select id from collection_commitments where company_id = $1 order by recorded_at desc, id desc limit 1`, [ids[name]])).rows[0]!.id;
const pay = async (name: string, amount: string, expectedReceived: string, token: string = crypto.randomUUID()) =>
  actions.recordPartialPayment({ companyId: ids[name], commitmentId: await commitmentId(name), amount, expectedReceived, token });
const paid = async (name: string) =>
  (await pg.query<{ a: string; by: string; person: string }>(`select amount::text a, recorded_by_id as by, collection_person person from collection_commitment_payments where company_id = $1 order by recorded_at, id`, [ids[name]])).rows;
const closed = async (name: string) => (await pg.query(`select 1 from collection_closures where company_id = $1 and reopened_at is null`, [ids[name]])).rows.length;

type Row = { companyName: string; amount: string; payments?: { amount: string }[] };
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
/** What the Commitments page lists, read fresh from the database — what a refresh shows. */
async function listed() {
  const props = findProps(await CommitmentsPage(), "CommitmentsWorkspace")!;
  return Object.fromEntries((props.rows as Row[]).map((r) => [r.companyName, r]));
}

beforeAll(async () => {
  const made = await createTestDb({
    employees: schema.employees,
    employeeEvents: schema.employeeEvents,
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
  for (const m of ["0114_collection_commitments.sql", "0117_collection_balances.sql", "0119_collection_closures.sql", "0125_collection_company_marks.sql", "0144_collection_done_closures.sql"]) await pg.exec(sqlOf(m));
  const emp = async (name: string) => (await pg.query<{ id: string }>(`insert into employees (name, email, role, is_admin) values ($1, $2, 'both', true) returning id`, [name, `${name}@example.test`])).rows[0]!.id;
  E.writer = await emp("writer");
  E.viewer = await emp("viewer");
  const grant = (key: string, id: string) => pg.query(`insert into field_permission_grants (field_key, subject_type, subject_id, allowed) values ($1, 'employee', $2, true)`, [key, id]);
  for (const k of ["collection.view", "collection.commitments.page", "collection.commitments.view", "collection.done.set"]) await grant(k, E.writer);
  for (const k of ["collection.view", "collection.commitments.page", "collection.commitments.view"]) await grant(k, E.viewer);
  actions = await import("@/app/(collection-module)/collection/commitments/actions");
  marks = await import("@/app/(collection-module)/collection/marks-actions");
  CommitmentsPage = (await import("@/app/(collection-module)/collection/commitments/page")).default;
  for (const n of ["Full Co", "Part Co", "Three Co", "Bad Co", "Done Co", "Paise Co"]) await company(n);
  as("writer");
}, 180_000);
afterAll(async () => {
  await pg?.close();
});

describe("before migration 0148", () => {
  it("the page still lists commitments, and a part payment writes nothing and says why", async () => {
    expect(Object.keys(await listed())).toHaveLength(6);
    expect(await pay("Part Co", "100", "0.00")).toMatchObject({ ok: false, error: expect.stringMatching(/0148/) });
  });
});

describe("after migration 0148", () => {
  beforeAll(async () => {
    await pg.exec(sqlOf("0148_collection_commitment_payments.sql"));
    await pg.exec(sqlOf("0148_collection_commitment_payments.sql")); // safe to re-run
  });

  it("scenario 1 — the full amount: the company moves to Collection Logs and leaves the list", async () => {
    expect(await pay("Full Co", "50000", "0.00")).toEqual({ ok: true, duplicate: false, completed: true, received: "50000.00", remaining: "0.00" });
    expect(await closed("Full Co")).toBe(1);
    expect(Object.keys(await listed())).not.toContain("Full Co");
    expect(Object.keys(await listed())).toHaveLength(5);
  });

  it("scenario 2 — a part payment: it stays, the commitment is unchanged, the entry records who and whose", async () => {
    expect(await pay("Part Co", "20000", "0.00")).toMatchObject({ completed: false, received: "20000.00", remaining: "30000.00" });
    const row = (await listed())["Part Co"]!;
    expect(row.amount).toBe("50000.00");
    expect(row.payments!.map((p) => p.amount)).toEqual(["20000.00"]);
    expect(await paid("Part Co")).toEqual([{ a: "20000.00", by: E.writer, person: "MANGESH" }]);
    expect(await closed("Part Co")).toBe(0);
  });

  it("scenario 3 — 20,000 + 10,000 + 20,000: three entries kept, then Logs", async () => {
    await pay("Three Co", "20000", "0.00");
    await pay("Three Co", "10000", "20000.00");
    expect(await pay("Three Co", "20000", "30000.00")).toMatchObject({ completed: true, remaining: "0.00" });
    expect((await paid("Three Co")).map((p) => p.a)).toEqual(["20000.00", "10000.00", "20000.00"]);
    expect(await closed("Three Co")).toBe(1);
    expect((await listed())["Three Co"]).toBeUndefined();
  });

  it("scenario 4 — zero, negative, more than remaining, too many decimals: nothing is written", async () => {
    for (const bad of ["0", "0.00", "-5", "50000.01", "1.005", "1e3", "abc"]) expect(await pay("Bad Co", bad, "0.00")).toMatchObject({ ok: false });
    expect(await paid("Bad Co")).toEqual([]);
  });

  it("decimals are exact: 0.10 + 0.20 leaves exactly 49999.70", async () => {
    await pay("Paise Co", "0.10", "0.00");
    expect(await pay("Paise Co", "0.20", "0.10")).toMatchObject({ received: "0.30", remaining: "49999.70" });
  });

  it("a repeated save is one entry; a second person working from an old balance is refused", async () => {
    const token = crypto.randomUUID();
    await pay("Bad Co", "1000", "0.00", token);
    expect(await pay("Bad Co", "1000", "0.00", token)).toMatchObject({ ok: true, duplicate: true, received: "1000.00" });
    expect(await pay("Bad Co", "1000", "0.00")).toMatchObject({ ok: false, error: expect.stringMatching(/Another payment/) });
    expect(await paid("Bad Co")).toHaveLength(1);
  });

  it("Payment Done records what was still outstanding", async () => {
    await pay("Done Co", "15000", "0.00");
    expect(await marks.completeCollection({ companyIds: [ids["Done Co"]], origin: "commitments" })).toMatchObject({ updated: 1 });
    expect((await paid("Done Co")).map((p) => p.a)).toEqual(["15000.00", "35000.00"]);
    expect((await listed())["Done Co"]).toBeUndefined();
  });

  it("a paid commitment stays settled if the company returns from Logs; a new commitment is pending from zero", async () => {
    await pg.query(`update collection_closures set reopened_at = now(), reopen_reason = 'outstanding_positive' where company_id = any($1)`, [[ids["Full Co"], ids["Done Co"]]]);
    expect((await listed())["Full Co"]).toBeUndefined();
    expect((await listed())["Done Co"]).toBeUndefined();
    await commit("Full Co", "700.00");
    expect((await listed())["Full Co"]).toMatchObject({ amount: "700.00", payments: [] });
    expect((await paid("Full Co")).map((p) => p.a)).toEqual(["50000.00"]); // history kept
  });

  it("a replaced commitment or a company already in Logs takes no payment", async () => {
    const old = await commitmentId("Part Co");
    await commit("Part Co", "40000.00");
    expect(await actions.recordPartialPayment({ companyId: ids["Part Co"], commitmentId: old, amount: "1", expectedReceived: "20000.00", token: crypto.randomUUID() })).toMatchObject({ ok: false, error: expect.stringMatching(/replaced/) });
    expect(await pay("Three Co", "1", "50000.00")).toMatchObject({ ok: false, error: expect.stringMatching(/Collection Logs/) });
  });

  it("without collection.done.set the save is refused on the server", async () => {
    as("viewer");
    await expect(pay("Paise Co", "1", "0.30")).rejects.toThrow("Forbidden");
    as("writer");
    expect(await paid("Paise Co")).toHaveLength(2);
  });
});
