import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// "Not a duplicate" and its undo, against an in-memory PGlite database built from db/schema.ts. Every customer here
// is made up, and the tables are emptied between tests. Nothing here can reach a shared or production database.
type Me = { id: string; name: string; isActive: boolean; isAdmin: boolean };
const h = vi.hoisted(() => {
  process.env.DATABASE_URL = "postgres://nobody:nothing@db.invalid:1/never";
  return { db: null as unknown, me: null as null | Me, forms: true };
});
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn(), unstable_cache: (fn: unknown) => fn, revalidateTag: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitOrError: () => null }));
vi.mock("@/lib/db", () => ({
  get db() {
    if (!h.db) throw new Error("test database not ready");
    return h.db;
  },
}));
vi.mock("@/lib/auth/current", () => ({ getCurrentEmployee: async () => h.me }));
vi.mock("@/lib/auth/module-access", () => ({ canAccessModule: async (m: string) => m === "forms" && h.forms }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: vi.fn(), DOCUMENTS_BUCKET: "documents" }));
vi.mock("@/lib/gst", () => ({ lookupGstin: vi.fn() }));
vi.mock("@/app/(masters-module)/masters/actions", () => ({ nextCustomerCodes: vi.fn() }));
vi.mock("@/lib/queries/client-bulk-options", () => ({ listClientBulkOptions: vi.fn() }));

import * as schema from "@/db/schema";
import { __resetCustomer0145ForTests } from "@/lib/masters/customer-0145";
import { findDuplicateGroups } from "@/lib/masters/customer-duplicates";
import { createTestDb } from "./_pglite";

const MIGRATION = readFileSync(resolve(__dirname, "../../db/migrations/0145_customer_import_duplicates.sql"), "utf8");
const ROLLBACK = readFileSync(resolve(__dirname, "../../db/rollback/0145_customer_import_duplicates.rollback.sql"), "utf8");

let pg: Awaited<ReturnType<typeof createTestDb>>["pg"];
let actions: typeof import("@/app/(forms-module)/forms/client-kyc/actions");
let queries: typeof import("@/lib/queries/customer-duplicate-reviews");
let me: Me;

const one = async <T>(q: string, params: unknown[] = []) => (await pg.query<T>(q, params)).rows[0]!;
const add = async (name: string, gstin: string | null, stage = "complete") =>
  (await one<{ id: string }>(`insert into customer_masters (name, gstin, kyc_stage) values ($1, $2, $3) returning id`, [name, gstin, stage])).id;

beforeAll(async () => {
  const made = await createTestDb({
    employees: schema.employees,
    customerMasters: schema.customerMasters,
    customerDuplicateReviews: schema.customerDuplicateReviews,
    lookupItems: schema.lookupItems,
  });
  pg = made.pg;
  h.db = made.db;
  await pg.exec(MIGRATION);
  const emp = await one<{ id: string }>(`insert into employees (name, email, role) values ('Made Up Checker', 'checker@example.test', 'both') returning id`);
  me = { id: emp.id, name: "Made Up Checker", isActive: true, isAdmin: false };
  actions = await import("@/app/(forms-module)/forms/client-kyc/actions");
  queries = await import("@/lib/queries/customer-duplicate-reviews");
}, 180_000);

afterAll(async () => {
  await pg?.close();
});

beforeEach(async () => {
  h.me = me;
  h.forms = true;
  __resetCustomer0145ForTests();
  await pg.exec(`delete from customer_duplicate_reviews; delete from customer_masters;`);
});

describe("Not a duplicate", () => {
  it("saves who marked it and when, clears the badge, and undo brings it back — keeping the record", async () => {
    const a = await add("Made Up Twin One", "24AAAAA0000A1Z5");
    const b = await add("Made Up Twin Two", "24 aaaaa0000a1z5");
    const res = await actions.markNotDuplicate({ kind: "gstin", memberIds: [a, b] });
    if (!res.ok) throw new Error(res.error);
    expect(res.review).toMatchObject({ kind: "gstin", groupKey: "24AAAAA0000A1Z5", memberIds: [a, b], markedByName: "Made Up Checker" });

    const saved = await one<Record<string, unknown>>(`select kind, group_key, member_ids, marked_by_id, marked_at, undone_at from customer_duplicate_reviews`);
    expect(saved).toMatchObject({ kind: "gstin", group_key: "24AAAAA0000A1Z5", marked_by_id: me.id, undone_at: null });
    expect(saved.marked_at).toBeInstanceOf(Date);

    const open = await queries.listDuplicateReviews();
    expect(open.map((r) => r.id)).toEqual([res.review.id]);
    const rows = [{ id: a, name: "Made Up Twin One", gstin: "24AAAAA0000A1Z5" }, { id: b, name: "Made Up Twin Two", gstin: "24 aaaaa0000a1z5" }];
    expect(findDuplicateGroups(rows, open).groups[0]!.review?.id).toBe(res.review.id);

    // A third customer with the same GSTIN flags the group again.
    const c = await add("Made Up Twin Three", "24AAAAA0000A1Z5");
    expect(findDuplicateGroups([...rows, { id: c, name: "Made Up Twin Three", gstin: "24AAAAA0000A1Z5" }], open).groups[0]!.review).toBeNull();

    const undo = await actions.undoNotDuplicate(res.review.id);
    expect(undo).toEqual({ ok: true, id: res.review.id });
    expect(await queries.listDuplicateReviews()).toEqual([]);
    expect(await one(`select undone_by_id, (undone_at is not null) as undone from customer_duplicate_reviews`)).toEqual({ undone_by_id: me.id, undone: true });
    expect(await actions.undoNotDuplicate(res.review.id)).toEqual({ ok: false, error: "That was already undone. Refresh the page." });
    // Nothing merged or deleted.
    expect((await one<{ n: number }>(`select count(*)::int as n from customer_masters`)).n).toBe(3);
  });

  it("marks possible duplicate names with the server's own key", async () => {
    const a = await add("Made Up Steel Pvt Ltd", null);
    const b = await add("XXX MADE UP STEEL (Surat)", null);
    const res = await actions.markNotDuplicate({ kind: "name", memberIds: [a, b] });
    if (!res.ok) throw new Error(res.error);
    expect(res.review.groupKey).toBe("madeupsteel");
  });

  it("refuses customers that no longer match, are not complete records, or are too few", async () => {
    const a = await add("Made Up One", "24AAAAA0000A1Z5");
    const b = await add("Made Up Two", "27BBBBB1111B1Z5");
    const d = await add("Made Up Draft", "24AAAAA0000A1Z5", "draft");
    expect(await actions.markNotDuplicate({ kind: "gstin", memberIds: [a, b] })).toEqual({ ok: false, error: "These customers no longer share a GSTIN. Refresh the page." });
    expect(await actions.markNotDuplicate({ kind: "gstin", memberIds: [a, d] })).toEqual({ ok: false, error: "Some of these customers are no longer in the Customer Master. Refresh the page." });
    expect(await actions.markNotDuplicate({ kind: "gstin", memberIds: [a, a] })).toEqual({ ok: false, error: "Pick at least two customers." });
    expect((await actions.markNotDuplicate({ kind: "other", memberIds: [a, b] })).ok).toBe(false);
    const blankA = await add("Made Up Blank A", null);
    const blankB = await add("Made Up Blank B", "  ");
    expect((await actions.markNotDuplicate({ kind: "gstin", memberIds: [blankA, blankB] })).ok).toBe(false);
    expect((await one<{ n: number }>(`select count(*)::int as n from customer_duplicate_reviews`)).n).toBe(0);
  });

  it("checks sign-in and Forms access on the server", async () => {
    const a = await add("Made Up One", "24AAAAA0000A1Z5");
    const b = await add("Made Up Two", "24AAAAA0000A1Z5");
    h.forms = false;
    expect(await actions.markNotDuplicate({ kind: "gstin", memberIds: [a, b] })).toEqual({ ok: false, error: "You don't have access to Forms." });
    expect(await actions.undoNotDuplicate(a)).toEqual({ ok: false, error: "You don't have access to Forms." });
    h.forms = true;
    h.me = null;
    expect(await actions.markNotDuplicate({ kind: "gstin", memberIds: [a, b] })).toEqual({ ok: false, error: "Please sign in again." });
    expect((await one<{ n: number }>(`select count(*)::int as n from customer_duplicate_reviews`)).n).toBe(0);
  });
});

describe("before migration 0145", () => {
  it("lists no reviews and refuses to mark, with a message", async () => {
    const a = await add("Made Up One", "24AAAAA0000A1Z5");
    const b = await add("Made Up Two", "24AAAAA0000A1Z5");
    await pg.exec(ROLLBACK);
    __resetCustomer0145ForTests();
    try {
      expect(await queries.listDuplicateReviews()).toEqual([]);
      const res = await actions.markNotDuplicate({ kind: "gstin", memberIds: [a, b] });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error).toContain("migration 0145 has not been run");
    } finally {
      await pg.exec(MIGRATION);
      __resetCustomer0145ForTests();
    }
  });
});
