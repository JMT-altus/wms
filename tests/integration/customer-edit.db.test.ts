import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Saving only what changed (saveClientChanges), end to end, against an in-memory PGlite database built from
// db/schema.ts. The first block runs before migration 0145 is applied, the rest after. Every customer here is made up,
// and the tables are emptied between tests. Nothing here can reach a shared or production database.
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
import { findDuplicateGroups } from "@/lib/masters/customer-duplicates";
import { __resetCustomer0145ForTests } from "@/lib/masters/customer-0145";
import { createTestDb } from "./_pglite";

const MIGRATION = readFileSync(resolve(__dirname, "../../db/migrations/0145_customer_import_duplicates.sql"), "utf8");

let pg: Awaited<ReturnType<typeof createTestDb>>["pg"];
let actions: typeof import("@/app/(forms-module)/forms/client-kyc/actions");
let me: Me;
let other: Me;

const one = async <T>(q: string, params: unknown[] = []) => (await pg.query<T>(q, params)).rows[0]!;
const all = async <T>(q: string, params: unknown[] = []) => (await pg.query<T>(q, params)).rows;

/** A made-up, fully onboarded customer. */
async function customer(name: string, cols: Record<string, unknown> = {}): Promise<string> {
  const keys = ["name", "kyc_stage", ...Object.keys(cols)];
  const values = [name, "complete", ...Object.values(cols)];
  const row = await one<{ id: string }>(
    `insert into customer_masters (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) returning id`,
    values,
  );
  return row.id;
}
const save = (id: string, changes: Record<string, unknown>, base: Record<string, unknown> = {}) =>
  actions.saveClientChanges({ id, changes, base });
const saveOk = async (id: string, changes: Record<string, unknown>, base: Record<string, unknown> = {}) => {
  const res = await save(id, changes, base);
  if (!res.ok) throw new Error(res.error);
  return res;
};

beforeAll(async () => {
  const made = await createTestDb({
    employees: schema.employees,
    customerMasters: schema.customerMasters,
    customerContacts: schema.customerContacts,
    customerAddresses: schema.customerAddresses,
    customerBankAccounts: schema.customerBankAccounts,
    customerProductMap: schema.customerProductMap,
    customerCreditLimitEvents: schema.customerCreditLimitEvents,
    customerDuplicateReviews: schema.customerDuplicateReviews,
    products: schema.products,
    lookupItems: schema.lookupItems,
  });
  pg = made.pg;
  h.db = made.db;
  // db/schema.ts declares the reviews table but not updated_by_id: until 0145 runs, this database is "before 0145".
  await pg.exec(`drop table customer_duplicate_reviews;`);
  const a = await one<{ id: string }>(`insert into employees (name, email, role) values ('Made Up Editor', 'editor@example.test', 'both') returning id`);
  const b = await one<{ id: string }>(`insert into employees (name, email, role) values ('Made Up Other', 'other@example.test', 'both') returning id`);
  me = { id: a.id, name: "Made Up Editor", isActive: true, isAdmin: false };
  other = { id: b.id, name: "Made Up Other", isActive: true, isAdmin: false };
  actions = await import("@/app/(forms-module)/forms/client-kyc/actions");
}, 180_000);

afterAll(async () => {
  await pg?.close();
});

beforeEach(async () => {
  h.me = me;
  h.forms = true;
  __resetCustomer0145ForTests();
  await pg.exec(`delete from customer_contacts; delete from customer_addresses; delete from customer_credit_limit_events; delete from customer_masters;`);
});

describe("before migration 0145", () => {
  it("saves, and simply records no editor", async () => {
    const id = await customer("Made Up Early Co");
    const res = await saveOk(id, { reference: "Fair" }, { reference: "" });
    expect(res.saved).toEqual(["Reference"]);
    expect(res.row).toMatchObject({ reference: "Fair", updatedByName: null });
  });
});

describe("with migration 0145", () => {
  beforeAll(async () => {
    await pg.exec(MIGRATION);
  }, 180_000);

  describe("only the changed fields", () => {
    it("writes the fields sent and leaves every other field exactly as it is", async () => {
      const id = await customer("Made Up Steady Co", { gstin: "24AAAAA0000A1Z5", reference_by: "Old ref", notes: "Keep me", credit_period_days: 30 });
      // Someone else changes the notes after this screen loaded the customer.
      await pg.query(`update customer_masters set notes = 'Their newer note' where id = $1`, [id]);

      const res = await saveOk(id, { reference: "New ref" }, { reference: "Old ref" });
      expect(res.saved).toEqual(["Reference"]);
      const c = await one<Record<string, unknown>>(`select reference_by, notes, gstin, credit_period_days, updated_by_id from customer_masters where id = $1`, [id]);
      expect(c).toEqual({ reference_by: "New ref", notes: "Their newer note", gstin: "24AAAAA0000A1Z5", credit_period_days: 30, updated_by_id: me.id });
      expect(res.row).toMatchObject({ reference: "New ref", notes: "Their newer note", updatedByName: "Made Up Editor" });
    });

    it("refuses a field someone else changed meanwhile, naming them, and keeps nothing of that save", async () => {
      const id = await customer("Made Up Busy Co", { reference_by: "Old ref", state: "Gujarat" });
      h.me = other;
      await saveOk(id, { reference: "Their ref" }, { reference: "Old ref" });

      h.me = me;
      const res = await save(id, { reference: "My ref", state: "Maharashtra" }, { reference: "Old ref", state: "Gujarat" });
      expect(res.ok).toBe(false);
      if (res.ok) return;
      expect(res.conflict).toBe(true);
      expect(res.error).toMatch(/^Made Up Other changed Reference \(now Their ref\) at .+, while you were editing\. Your change was not saved/);
      expect(res.row).toMatchObject({ reference: "Their ref", state: "Gujarat", updatedByName: "Made Up Other" });
      expect(await one(`select reference_by, state from customer_masters where id = $1`, [id])).toEqual({ reference_by: "Their ref", state: "Gujarat" });

      // Edited again from their version, it saves.
      await saveOk(id, { reference: "My ref" }, { reference: "Their ref" });
      expect(await one(`select reference_by from customer_masters where id = $1`, [id])).toEqual({ reference_by: "My ref" });
    });

    it("is not a conflict when the other change is the same value", async () => {
      const id = await customer("Made Up Same Co", { state: "Gujarat" });
      await pg.query(`update customer_masters set state = 'Maharashtra' where id = $1`, [id]);
      const res = await saveOk(id, { state: "Maharashtra" }, { state: "Gujarat" });
      expect(res.saved).toEqual([]);
    });

    it("two quick edits of one customer both land", async () => {
      const id = await customer("Made Up Quick Co", { gstin: "24AAAAA0000A1Z5", reference_by: "Ref A" });
      const [a, b] = await Promise.all([
        save(id, { gstin: "27BBBBB1111B1Z5" }, { gstin: "24AAAAA0000A1Z5" }),
        save(id, { reference: "Ref B" }, { reference: "Ref A" }),
      ]);
      expect(a.ok && b.ok).toBe(true);
      expect(await one(`select gstin, reference_by from customer_masters where id = $1`, [id])).toEqual({ gstin: "27BBBBB1111B1Z5", reference_by: "Ref B" });
    });

    it("compares money, numbers, lists and Yes/No fairly", async () => {
      const id = await customer("Made Up Figures Co", { credit_limit: "100000.00", credit_period_days: 0, tags: ["Repeat"], tcs_applicable: true });
      const res = await saveOk(
        id,
        { creditLimit: "2,50,000", creditDays: "45", tags: "Repeat, Priority", tcsApplicable: false },
        { creditLimit: "100000.00", creditDays: "0", tags: "Repeat", tcsApplicable: "Yes" },
      );
      expect(res.saved.sort()).toEqual(["Credit Days", "Credit Limit", "TCS Applicable", "Tags"]);
      expect(await one(`select credit_limit, credit_period_days, tags, tcs_applicable from customer_masters where id = $1`, [id])).toEqual({
        credit_limit: "250000.00", credit_period_days: 45, tags: ["Repeat", "Priority"], tcs_applicable: false,
      });
      // The Credit Limit audit trail still records the change.
      expect(await all(`select previous_limit, new_limit, changed_by_id from customer_credit_limit_events where customer_id = $1`, [id])).toEqual([
        { previous_limit: "100000.00", new_limit: "250000.00", changed_by_id: me.id },
      ]);
    });
  });

  describe("blank values and formats", () => {
    it("saves any field but Company blank, and requires Company", async () => {
      const id = await customer("Made Up Blank Co", { gstin: "24AAAAA0000A1Z5", pan_no: "AAAAA0000A", credit_period_days: 30, credit_limit: "5000.00" });
      await saveOk(id, { gstin: "", panNo: "", creditDays: "", creditLimit: "" }, { gstin: "24AAAAA0000A1Z5", panNo: "AAAAA0000A", creditDays: "30", creditLimit: "5000.00" });
      expect(await one(`select gstin, pan_no, credit_period_days, credit_limit from customer_masters where id = $1`, [id])).toEqual({
        gstin: null, pan_no: null, credit_period_days: null, credit_limit: null,
      });
      expect(await save(id, { name: "  " }, { name: "Made Up Blank Co" })).toEqual({ ok: false, error: "Company is required.", field: "name" });
    });

    it("checks a format only when a value is entered", async () => {
      const id = await customer("Made Up Format Co");
      const err = async (changes: Record<string, unknown>) => {
        const res = await save(id, changes);
        return res.ok ? null : res.error;
      };
      expect(await err({ gstin: "24AAAAA0000" })).toBe("A GSTIN is 15 characters, like 24AAAAA0000A1Z5.");
      expect(await err({ panNo: "AAAA0000A" })).toBe("A PAN is 5 letters, 4 digits, 1 letter, like AAAAA0000A.");
      expect(await err({ contactEmail: "ravi.example.test" })).toBe("That email address does not look right.");
      expect(await err({ addressPinCode: "39500" })).toBe("A pin code is 6 digits.");
      expect(await err({ creditDays: "-1" })).toBe("Credit days must be a whole number, 0 or more.");
      // 0 credit days is a value, and lower-case or spaced GSTINs are tidied.
      await saveOk(id, { creditDays: "0", gstin: "24 aaaaa0000a1z5", panNo: "aaaaa0000a" });
      expect(await one(`select credit_period_days, gstin, pan_no from customer_masters where id = $1`, [id])).toEqual({
        credit_period_days: 0, gstin: "24AAAAA0000A1Z5", pan_no: "AAAAA0000A",
      });
    });

    it("takes any pin code when the address is outside India", async () => {
      const id = await customer("Made Up Export Co");
      await pg.query(`insert into customer_addresses (customer_master_id, address_type, line1, country) values ($1, 'billing', 'Somewhere', 'Germany')`, [id]);
      await saveOk(id, { addressPinCode: "10115-B" });
      expect(await one(`select pin_code from customer_addresses where customer_master_id = $1`, [id])).toEqual({ pin_code: "10115-B" });
    });
  });

  describe("the primary contact and address", () => {
    it("creates them when the customer has none, and copies a billing city onto the customer", async () => {
      const id = await customer("Made Up Bare Co");
      await saveOk(id, { contactFirstName: "Ravi", contactNo: "9000000000", addressStreet: "1 Test Road", addressCity: "Surat", addressPinCode: "395 001" });
      expect(await all(`select first_name, contact_no, is_primary from customer_contacts where customer_master_id = $1`, [id])).toEqual([
        { first_name: "Ravi", contact_no: "9000000000", is_primary: true },
      ]);
      expect(await all(`select line1, city, pin_code, address_type from customer_addresses where customer_master_id = $1`, [id])).toEqual([
        { line1: "1 Test Road", city: "Surat", pin_code: "395001", address_type: "billing" },
      ]);
      expect(await one(`select city from customer_masters where id = $1`, [id])).toEqual({ city: "Surat" });
    });

    it("edits the contact marked primary, else the oldest; and the oldest address", async () => {
      const id = await customer("Made Up Many Co");
      await pg.query(
        `insert into customer_contacts (customer_master_id, first_name, is_primary, created_at) values ($1, 'Oldest', false, now() - interval '2 days'), ($1, 'Primary', true, now())`,
        [id],
      );
      await pg.query(
        `insert into customer_addresses (customer_master_id, address_type, city, created_at) values ($1, 'billing', 'Oldest City', now() - interval '2 days'), ($1, 'shipping', 'Newer City', now())`,
        [id],
      );
      const res = await saveOk(id, { contactNo: "9111111111", addressCity: "Vadodara" }, { contactNo: "", addressCity: "Oldest City" });
      expect(await all(`select first_name, contact_no from customer_contacts where customer_master_id = $1 order by first_name`, [id])).toEqual([
        { first_name: "Oldest", contact_no: null },
        { first_name: "Primary", contact_no: "9111111111" },
      ]);
      expect(await all(`select city from customer_addresses where customer_master_id = $1 order by created_at`, [id])).toEqual([{ city: "Vadodara" }, { city: "Newer City" }]);
      expect(res.row).toMatchObject({ contactFirstName: "Primary", contactNo: "9111111111", addressCity: "Vadodara" });
    });

    it("does not create an empty contact for a blank save", async () => {
      const id = await customer("Made Up Nobody Co");
      await saveOk(id, { contactEmail: "" });
      expect(await all(`select id from customer_contacts where customer_master_id = $1`, [id])).toEqual([]);
    });
  });

  describe("a GSTIN another customer has", () => {
    it("is saved, with a warning naming that customer, and the duplicate flag clears once corrected", async () => {
      await customer("Made Up First Co", { gstin: "24AAAAA0000A1Z5", code: "00007" });
      const id = await customer("Made Up Second Co");
      const res = await saveOk(id, { gstin: "24 aaaaa0000a1z5" });
      expect(res.warnings).toEqual(["GSTIN 24AAAAA0000A1Z5 is also on Made Up First Co (00007)."]);
      const flagged = async () => {
        const rows = await (await import("@/lib/queries/client-kyc")).listClientMasterRows();
        return findDuplicateGroups(rows, []).groups.filter((g) => g.kind === "gstin").length;
      };
      expect(await flagged()).toBe(1);
      await saveOk(id, { gstin: "27BBBBB1111B1Z5" }, { gstin: "24AAAAA0000A1Z5" });
      expect(await flagged()).toBe(0);
    });
  });

  describe("refusals", () => {
    it("checks sign-in, Forms access and the fields", async () => {
      const id = await customer("Made Up Guarded Co");
      h.me = null;
      expect(await save(id, { reference: "x" })).toEqual({ ok: false, error: "Please sign in again." });
      h.me = me;
      h.forms = false;
      expect(await save(id, { reference: "x" })).toEqual({ ok: false, error: "You don't have access to Forms." });
      h.forms = true;
      expect(await save(id, { code: "99999" })).toEqual({ ok: false, error: "code cannot be edited here." });
      expect(await save("00000000-0000-4000-8000-000000000099", { reference: "x" })).toEqual({ ok: false, error: "That client is no longer in the Client Master." });
      expect(await one(`select reference_by from customer_masters where id = $1`, [id])).toEqual({ reference_by: null });
    });
  });
});
