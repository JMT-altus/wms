import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { is } from "drizzle-orm";
import { PgTable, getTableConfig } from "drizzle-orm/pg-core";

// Deactivate / Activate and Delete permanently on the Customer Master, end to end, against an in-memory PGlite
// database built from db/schema.ts. Every customer, employee and linked record here is made up, and the tables are
// emptied between tests. Nothing here can reach a shared or production database.
type Me = { id: string; name: string; isActive: boolean; isAdmin: boolean };
const h = vi.hoisted(() => {
  process.env.DATABASE_URL = "postgres://nobody:nothing@db.invalid:1/never";
  return { db: null as unknown, me: null as null | Me, modules: ["forms", "masters"] as string[] };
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
vi.mock("@/lib/auth/module-access", () => ({ canAccessModule: async (m: string) => h.modules.includes(m) }));
vi.mock("@/lib/supabase/admin", () => ({ getSupabaseAdmin: vi.fn(), DOCUMENTS_BUCKET: "documents" }));
vi.mock("@/lib/gst", () => ({ lookupGstin: vi.fn() }));
vi.mock("@/lib/queries/client-bulk-options", () => ({ listClientBulkOptions: vi.fn() }));

import * as schema from "@/db/schema";
import { __resetCustomer0145ForTests } from "@/lib/masters/customer-0145";
import { CUSTOMER_LINK_TABLES } from "@/lib/masters/customer-manage";
import { DELETE_WORD, ONLY_ADMINS_ACTIVE, ONLY_ADMINS_MANAGE, deletedCustomerSheets } from "@/lib/masters/customer-manage-shared";
import { createTestDb } from "./_pglite";

let pg: Awaited<ReturnType<typeof createTestDb>>["pg"];
let manage: typeof import("@/app/(forms-module)/forms/client-kyc/customer-manage-actions");
let kyc: typeof import("@/app/(forms-module)/forms/client-kyc/actions");
let masters: typeof import("@/app/(masters-module)/masters/actions");
let admin: Me;
let staff: Me;

const one = async <T>(q: string, params: unknown[] = []) => (await pg.query<T>(q, params)).rows[0]!;
const all = async <T>(q: string, params: unknown[] = []) => (await pg.query<T>(q, params)).rows;

let seq = 0;
/** A made-up, fully onboarded customer. */
async function customer(name: string, cols: Record<string, unknown> = {}): Promise<string> {
  seq++;
  const base = { name, kyc_stage: "complete", code: `T${String(seq).padStart(4, "0")}`, gstin: `24AAAAA${String(seq).padStart(4, "0")}A1Z5`, ...cols };
  const keys = Object.keys(base);
  const row = await one<{ id: string }>(
    `insert into customer_masters (${keys.join(", ")}) values (${keys.map((_, i) => `$${i + 1}`).join(", ")}) returning id`,
    Object.values(base),
  );
  return row.id;
}

const counts = () =>
  one<{ complete: number; active: number; inactive: number }>(
    `select count(*)::int as complete, (count(*) filter (where is_active))::int as active, (count(*) filter (where not is_active))::int as inactive
       from customer_masters where kyc_stage = 'complete'`,
  );
const audit = () =>
  all<{ scope: string; target_id: string; actor_id: string; event_type: string; from_value: Record<string, unknown> | null; to_value: Record<string, unknown> | null; note: string }>(
    `select scope, target_id, actor_id, event_type, from_value, to_value, note from settings_events order by created_at, event_type, target_id`,
  );
const isActive = async (id: string) => (await one<{ is_active: boolean }>(`select is_active from customer_masters where id = $1`, [id])).is_active;
const exists = async (id: string) => (await all(`select 1 from customer_masters where id = $1`, [id])).length === 1;

const uuid = () => crypto.randomUUID();

/** One linked record of each kind that blocks a delete, keyed by what the dialog says. */
const LINKS: Record<string, (id: string, name: string) => Promise<unknown>> = {
  "Tally Data Import: Sales Invoices / Tax Invoices (1)": (id) =>
    pg.query(
      `insert into tally_documents (identity, document_type, document_no, document_no_key, document_date, financial_year, party_name, party_key, total_paise, import_batch_id, source_row, customer_master_id)
       values ($1, 'sales-invoices', 'SI-1', 'si1', '2026-12-01', '2026-27', 'Party', 'party', 1000, $2, 1, $3)`,
      [`si-${id}`, uuid(), id],
    ),
  "Tally outstanding balance lines (1)": (id) =>
    pg.query(
      `insert into tally_outstanding_lines (batch_id, line_key, direction, as_of_date, party_name, party_key, pending_paise, source_row, customer_master_id)
       values ($1, $2, 'receivable', '2026-12-01', 'Party', 'party', 500, 1, $3)`,
      [uuid(), `k-${id}`, id],
    ),
  "Linked to a Collection Master company (1)": (id) =>
    pg.query(`insert into collection_master_companies (company_name, name_key, customer_master_id) values ('Co', $1, $2)`, [`co-${id}`, id]),
  "Incentive history (1)": (id) =>
    pg.query(`insert into incentive_calc_rep_history (customer_master_id, employee_id, effective_from) values ($1, $2, '2026-04-01')`, [id, admin.id]),
  "Incentive B qualifications (1)": (id) =>
    pg.query(
      `insert into incentive_calc_b_qualifications (run_id, order_no, order_date, outcome, automatic_outcome, in_month, reasons, evidence, customer_master_id)
       values ($1, 'SO-1', '2026-12-01', 'qualified', 'qualified', true, '[]', '{}', $2)`,
      [uuid(), id],
    ),
  "Incentive F decisions (1)": (id) =>
    pg.query(`insert into incentive_f_decisions (review_id, kind, reason, created_by_name, customer_master_id) values ($1, 'keep', 'made up', 'Made Up', $2)`, [uuid(), id]),
  "Forecast lines (1)": (id) =>
    pg.query(`insert into forecast_lines (fy_start_year, period_kind, period_key, employee_id, customer_master_id) values (2026, 'month', '2026-12', $1, $2)`, [admin.id, id]),
  "Forecast actuals (1)": (id) => pg.query(`insert into forecast_actuals (value_paise, booked_at, customer_master_id) values (100, '2026-12-01', $1)`, [id]),
  "KYC attachments (1)": (id) => pg.query(`insert into documents (title, customer_master_id) values ('Made up KYC file', $1)`, [id]),
  "Sales orders (1)": async (id) => {
    const c = await spine(id);
    await pg.query(`insert into sales_orders (customer_id, order_value_paise, category_code, booked_at) values ($1, 100, 'X', now())`, [c]);
  },
  "Client meetings (1)": async (id) => {
    const c = await spine(id);
    await pg.query(`insert into client_meetings (employee_id, period_month, customer_id) values ($1, '2026-12', $2)`, [admin.id, c]);
  },
  "Testimonials (1)": async (id) => {
    const c = await spine(id);
    await pg.query(`insert into testimonials (period_month, kind, customer_id) values ('2026-12', 'video', $1)`, [c]);
  },
  // Name-only links: the full name, case and extra spaces ignored.
  "Same name found in tasks (1)": (_id, name) =>
    pg.query(`insert into tasks (title, initiator_id, due_at, client) values ('Call them', $1, now(), $2)`, [admin.id, `  ${name.toUpperCase().replace(/ /g, "   ")} `]),
  "Same name found in collection follow-ups (1)": (_id, name) => pg.query(`insert into collection_followups (party_name) values ($1)`, [name.toLowerCase()]),
  "Same name found in outstanding contracts (1)": (_id, name) =>
    pg.query(`insert into outstanding_contracts (client_name, cycle, base_amount, start_date) values ($1, 'monthly', 10, '2026-04-01')`, [name]),
  "Same name found in outstanding collections (1)": (_id, name) =>
    pg.query(`insert into outstanding_collections (client_name, amount, collected_at) values ($1, 10, '2026-12-01')`, [name]),
};

/** The customer's sales-spine row, made on first use (as the app makes it automatically). */
async function spine(id: string): Promise<string> {
  const cur = await one<{ linked_customer_id: string | null; name: string }>(`select linked_customer_id, name from customer_masters where id = $1`, [id]);
  if (cur.linked_customer_id) return cur.linked_customer_id;
  const c = await one<{ id: string }>(`insert into customers (name) values ($1) returning id`, [cur.name]);
  await pg.query(`update customer_masters set linked_customer_id = $1 where id = $2`, [c.id, id]);
  return c.id;
}

/** A customer with one of every detail that is deleted with it. */
async function withDetails(id: string) {
  await pg.query(`insert into customer_contacts (customer_master_id, first_name, last_name, contact_no, email, contact_type, is_primary, sort_order) values ($1, 'Made', 'Up', '9000000000', 'made.up@example.test', 'other', true, 0)`, [id]);
  await pg.query(`insert into customer_addresses (customer_master_id, address_type, line1, city, state, sort_order) values ($1, 'billing', '1 Made Up Road', 'Surat', 'Gujarat', 0)`, [id]);
  await pg.query(`insert into customer_bank_accounts (customer_master_id, account_name, bank_name, account_no, ifsc_swift, is_primary, sort_order) values ($1, 'Made Up Co', 'Made Up Bank', '000111222', 'MADE0000001', true, 0)`, [id]);
  await pg.query(`insert into customer_product_map (customer_id, note) values ($1, 'Made up product note')`, [id]);
  await pg.query(`insert into customer_sales_lines (customer_master_id, material_description, qty, rate) values ($1, 'Made up material', 2, 50)`, [id]);
  await pg.query(`insert into customer_credit_limit_events (customer_id, previous_limit, new_limit, changed_by_id) values ($1, 1000, 2000, $2)`, [id, admin.id]);
}

const DETAIL_TABLES: [string, string][] = [
  ["customer_contacts", "customer_master_id"],
  ["customer_addresses", "customer_master_id"],
  ["customer_bank_accounts", "customer_master_id"],
  ["customer_product_map", "customer_id"],
  ["customer_sales_lines", "customer_master_id"],
  ["customer_credit_limit_events", "customer_id"],
];
async function detailCounts(id: string) {
  const out: Record<string, number> = {};
  for (const [t, c] of DETAIL_TABLES) out[t] = (await one<{ n: number }>(`select count(*)::int as n from ${t} where ${c} = $1`, [id])).n;
  return out;
}

const okDelete = async (ids: string[]) => {
  const res = await manage.deleteCustomersPermanently({ ids, confirm: DELETE_WORD });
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
    customerSalesLines: schema.customerSalesLines,
    customerCreditLimitEvents: schema.customerCreditLimitEvents,
    customerDuplicateReviews: schema.customerDuplicateReviews,
    products: schema.products,
    productCategories: schema.productCategories,
    productSkus: schema.productSkus,
    designations: schema.designations,
    departments: schema.departments,
    lookupItems: schema.lookupItems,
    settingsEvents: schema.settingsEvents,
    documents: schema.documents,
    forecastLines: schema.forecastLines,
    forecastActuals: schema.forecastActuals,
    tallyDocuments: schema.tallyDocuments,
    tallyOutstandingLines: schema.tallyOutstandingLines,
    collectionMasterCompanies: schema.collectionMasterCompanies,
    incentiveCalcRepHistory: schema.incentiveCalcRepHistory,
    incentiveCalcBQualifications: schema.incentiveCalcBQualifications,
    incentiveFDecisions: schema.incentiveFDecisions,
    customers: schema.customers,
    salesOrders: schema.salesOrders,
    clientMeetings: schema.clientMeetings,
    testimonials: schema.testimonials,
    tasks: schema.tasks,
    collectionFollowups: schema.collectionFollowups,
    outstandingContracts: schema.outstandingContracts,
    outstandingCollections: schema.outstandingCollections,
  });
  pg = made.pg;
  h.db = made.db;
  // Before migration 0145: no updated_by_id, no reviews table (both optional to this feature).
  await pg.exec(`drop table customer_duplicate_reviews;`);
  const a = await one<{ id: string }>(`insert into employees (name, email, role) values ('Made Up Admin', 'admin@example.test', 'both') returning id`);
  const b = await one<{ id: string }>(`insert into employees (name, email, role) values ('Made Up Staff', 'staff@example.test', 'both') returning id`);
  admin = { id: a.id, name: "Made Up Admin", isActive: true, isAdmin: true };
  staff = { id: b.id, name: "Made Up Staff", isActive: true, isAdmin: false };
  manage = await import("@/app/(forms-module)/forms/client-kyc/customer-manage-actions");
  kyc = await import("@/app/(forms-module)/forms/client-kyc/actions");
  masters = await import("@/app/(masters-module)/masters/actions");
}, 180_000);

afterAll(async () => {
  await pg?.close();
});

beforeEach(async () => {
  h.me = admin;
  h.modules = ["forms", "masters"];
  __resetCustomer0145ForTests();
  await pg.exec(`
    truncate settings_events, documents, forecast_lines, forecast_actuals, tally_documents, tally_outstanding_lines,
      collection_master_companies, incentive_calc_rep_history, incentive_calc_b_qualifications, incentive_f_decisions,
      sales_orders, client_meetings, testimonials, tasks, collection_followups, outstanding_contracts, outstanding_collections,
      customer_contacts, customer_addresses, customer_bank_accounts, customer_product_map, customer_sales_lines,
      customer_credit_limit_events, customer_masters, customers cascade;
  `);
});

describe("every link to customer_masters is decided", () => {
  it("each foreign key in db/schema.ts is either deleted with the customer or blocks the delete", () => {
    const linked: string[] = [];
    for (const v of Object.values(schema)) {
      if (!is(v, PgTable)) continue;
      const cfg = getTableConfig(v);
      for (const fk of cfg.foreignKeys) if (getTableConfig(fk.reference().foreignTable).name === "customer_masters") linked.push(cfg.name);
    }
    const decided = [...CUSTOMER_LINK_TABLES.deletedWithCustomer, ...CUSTOMER_LINK_TABLES.blocksDelete];
    expect([...new Set(linked)].sort()).toEqual([...decided].sort());
  });
});

describe("Deactivate / Activate", () => {
  it("refuses an empty selection", async () => {
    expect(await manage.setCustomersActive({ ids: [], active: false })).toEqual({ ok: false, error: "Select customers first." });
    expect(await manage.checkCustomersForDelete({ ids: [] })).toEqual({ ok: false, error: "Select customers first." });
    expect(await manage.deleteCustomersPermanently({ ids: [], confirm: DELETE_WORD })).toEqual({ ok: false, error: "Select customers first." });
    expect(await audit()).toEqual([]);
  });

  it("one ticked: marks it inactive, keeps every detail, and logs who, the name, code and GSTIN", async () => {
    const id = await customer("Made Up Alpha Co");
    await withDetails(id);
    expect(await counts()).toEqual({ complete: 1, active: 1, inactive: 0 });

    const res = await manage.setCustomersActive({ ids: [id], active: false });
    expect(res).toMatchObject({ ok: true, unchanged: 0, missing: 0 });
    if (!res.ok) return;
    expect(res.changed.map((c) => c.name)).toEqual(["Made Up Alpha Co"]);
    expect(await isActive(id)).toBe(false);
    expect(await counts()).toEqual({ complete: 1, active: 0, inactive: 1 });
    expect(await detailCounts(id)).toEqual(Object.fromEntries(DETAIL_TABLES.map(([t]) => [t, 1])));
    const [row] = await audit();
    expect(row).toEqual({
      scope: "customer_master",
      target_id: id,
      actor_id: admin.id,
      event_type: "deactivated",
      from_value: { name: "Made Up Alpha Co", code: expect.any(String), gstin: expect.any(String), isActive: true },
      to_value: { name: "Made Up Alpha Co", code: expect.any(String), gstin: expect.any(String), isActive: false },
      note: "Deactivated from the Customer Master",
    });
  });

  it("many ticked: all change, one log row each", async () => {
    const ids = [await customer("Made Up One"), await customer("Made Up Two"), await customer("Made Up Three")];
    await customer("Made Up Untouched");
    const res = await manage.setCustomersActive({ ids, active: false });
    expect(res).toMatchObject({ ok: true, unchanged: 0 });
    expect(await counts()).toEqual({ complete: 4, active: 1, inactive: 3 });
    expect((await audit()).map((a) => a.event_type)).toEqual(["deactivated", "deactivated", "deactivated"]);
  });

  it("mixed active and inactive: changes only the active ones and says how many were left", async () => {
    const a = await customer("Made Up Active A");
    const b = await customer("Made Up Active B");
    const c = await customer("Made Up Already Off", { is_active: false });
    const res = await manage.setCustomersActive({ ids: [a, b, c], active: false });
    expect(res).toMatchObject({ ok: true, unchanged: 1, missing: 0 });
    if (!res.ok) return;
    expect(res.changed.map((x) => x.id).sort()).toEqual([a, b].sort());
    expect((await audit()).map((x) => x.target_id).sort()).toEqual([a, b].sort());
    expect(await counts()).toEqual({ complete: 3, active: 0, inactive: 3 });
  });

  it("all ticked inactive: Activate brings them back, and is logged", async () => {
    const a = await customer("Made Up Off A", { is_active: false });
    const b = await customer("Made Up Off B", { is_active: false });
    const res = await manage.setCustomersActive({ ids: [a, b], active: true });
    expect(res).toMatchObject({ ok: true, unchanged: 0 });
    expect(await counts()).toEqual({ complete: 2, active: 2, inactive: 0 });
    expect((await audit()).map((x) => [x.event_type, x.to_value?.isActive, x.note])).toEqual([
      ["activated", true, "Activated from the Customer Master"],
      ["activated", true, "Activated from the Customer Master"],
    ]);
  });

  it("an inactive customer stays in the Customer Master list with its status", async () => {
    const id = await customer("Made Up Listed");
    await manage.setCustomersActive({ ids: [id], active: false });
    const { listClientMasterRows } = await import("@/lib/queries/client-kyc");
    const rows = await listClientMasterRows();
    expect(rows.map((r) => [r.name, r.isActive])).toEqual([["Made Up Listed", false]]);
  });

  it("counts a ticked customer no longer in the Customer Master, and changes nothing for it", async () => {
    const draft = await customer("Made Up Draft", { kyc_stage: "draft" });
    const res = await manage.setCustomersActive({ ids: [draft, uuid()], active: false });
    expect(res).toMatchObject({ ok: true, changed: [], unchanged: 0, missing: 2 });
    expect(await isActive(draft)).toBe(true);
  });
});

describe("Delete permanently", () => {
  it("a customer with no links: deleted with its contacts, addresses, bank accounts, products, sales lines and credit history", async () => {
    const id = await customer("Made Up Free Co", { notes: "Made up note" });
    await withDetails(id);
    const keep = await customer("Made Up Stays");

    const check = await manage.checkCustomersForDelete({ ids: [id] });
    expect(check).toMatchObject({ ok: true, blocked: [], missing: [] });
    if (!check.ok) return;
    expect(check.deletable.map((c) => [c.name, c.reasons])).toEqual([["Made Up Free Co", []]]);

    const res = await okDelete([id]);
    expect(res.skipped).toEqual([]);
    expect(res.failed).toEqual([]);
    expect(res.deletedBy).toBe("Made Up Admin");
    expect(await exists(id)).toBe(false);
    expect(await exists(keep)).toBe(true);
    expect(await detailCounts(id)).toEqual(Object.fromEntries(DETAIL_TABLES.map(([t]) => [t, 0])));
    expect(await counts()).toEqual({ complete: 1, active: 1, inactive: 0 });

    // What the Excel is built from: the customer and every detail, as they were.
    const [d] = res.deleted;
    expect(d!.customer).toMatchObject({ id, name: "Made Up Free Co", notes: "Made up note" });
    expect(d!.contacts).toEqual([expect.objectContaining({ firstName: "Made", email: "made.up@example.test" })]);
    expect(d!.addresses).toEqual([expect.objectContaining({ line1: "1 Made Up Road", city: "Surat" })]);
    expect(d!.bankAccounts).toEqual([expect.objectContaining({ bankName: "Made Up Bank" })]);
    expect(d!.products).toEqual([expect.objectContaining({ note: "Made up product note" })]);
    expect(d!.salesLines).toEqual([expect.objectContaining({ materialDescription: "Made up material" })]);
    expect(d!.creditLimitEvents).toEqual([expect.objectContaining({ newLimit: "2000.00", changedBy: "Made Up Admin" })]);
    const sheets = deletedCustomerSheets(res.deleted, { deletedAt: res.deletedAt, deletedBy: res.deletedBy });
    expect(sheets.map((s) => [s.name, s.rows.length])).toEqual([
      ["Customers", 1],
      ["Contacts", 1],
      ["Addresses", 1],
      ["Bank Accounts", 1],
      ["Products", 1],
      ["Sales Lines", 1],
      ["Credit Limit History", 1],
    ]);
    expect(sheets[0]!.rows[0]).toMatchObject({ Company: "Made Up Free Co", "Customer Code": expect.any(String), GSTIN: expect.any(String), "Deleted By": "Made Up Admin" });
    expect(sheets[1]!.rows[0]).toMatchObject({ "Customer Code": expect.any(String), Company: "Made Up Free Co", "First Name": "Made" });

    const [row] = await audit();
    expect(row).toMatchObject({
      scope: "customer_master",
      target_id: id,
      actor_id: admin.id,
      event_type: "deleted",
      from_value: { name: "Made Up Free Co", isActive: true, deletedWithIt: { contacts: 1, addresses: 1, bankAccounts: 1, products: 1, salesLines: 1, creditLimitEvents: 1 } },
      to_value: null,
      note: "Deleted permanently from the Customer Master",
    });
  });

  it("a customer with linked records: never deleted, its links kept, each reason named", async () => {
    const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
    for (const [i, [reason, add]] of Object.entries(LINKS).entries()) {
      const name = `Made Up Linked ${letters[i]} Co`;
      const id = await customer(name);
      await add(id, name);
      const check = await manage.checkCustomersForDelete({ ids: [id] });
      expect(check, reason).toMatchObject({ ok: true, deletable: [] });
      if (!check.ok) return;
      expect(check.blocked.map((b) => b.reasons), reason).toEqual([[reason]]);

      const res = await okDelete([id]);
      expect(res.deleted, reason).toEqual([]);
      expect(res.skipped.map((s) => s.reasons), reason).toEqual([[reason]]);
      expect(await exists(id), reason).toBe(true);
    }
    // The links themselves are untouched.
    expect((await one<{ n: number }>(`select count(*)::int as n from collection_master_companies where customer_master_id is not null`)).n).toBe(1);
    expect((await one<{ n: number }>(`select count(*)::int as n from tally_documents where customer_master_id is not null`)).n).toBe(1);
    expect((await one<{ n: number }>(`select count(*)::int as n from documents where customer_master_id is not null`)).n).toBe(1);
    expect(await audit()).toEqual([]);
  });

  it("names: only the full name matches (case and extra spaces ignored), and it says it is a name match", async () => {
    const full = await customer("Made Up Name Co");
    const partial = await customer("Made Up Name");
    await pg.query(`insert into tasks (title, initiator_id, due_at, client) values ('t', $1, now(), '  made   up NAME co ')`, [admin.id]);
    const check = await manage.checkCustomersForDelete({ ids: [full, partial] });
    if (!check.ok) throw new Error(check.error);
    expect(check.blocked.map((b) => [b.name, b.reasons])).toEqual([["Made Up Name Co", ["Same name found in tasks (1)"]]]);
    expect(check.deletable.map((b) => b.name)).toEqual(["Made Up Name"]);
  });

  it("sales spine: an empty spine row does not block; one with sales orders does", async () => {
    const empty = await customer("Made Up Empty Spine");
    await spine(empty);
    const busy = await customer("Made Up Busy Spine");
    await LINKS["Sales orders (1)"]!(busy, "Made Up Busy Spine");
    const check = await manage.checkCustomersForDelete({ ids: [empty, busy] });
    if (!check.ok) throw new Error(check.error);
    expect(check.deletable.map((c) => c.name)).toEqual(["Made Up Empty Spine"]);
    expect(check.blocked.map((c) => [c.name, c.reasons])).toEqual([["Made Up Busy Spine", ["Sales orders (1)"]]]);
    const res = await okDelete([empty, busy]);
    expect(res.deleted.map((d) => d.customer.name)).toEqual(["Made Up Empty Spine"]);
    expect(res.skipped.map((s) => s.name)).toEqual(["Made Up Busy Spine"]);
  });

  it("checks again at the moment of deleting: a link added after the check stops that delete", async () => {
    const a = await customer("Made Up Race Co");
    const b = await customer("Made Up Calm Co");
    const check = await manage.checkCustomersForDelete({ ids: [a, b] });
    if (!check.ok) throw new Error(check.error);
    expect(check.deletable).toHaveLength(2);
    // Someone adds a linked record while the dialog is open.
    await LINKS["Linked to a Collection Master company (1)"]!(a, "Made Up Race Co");
    await pg.query(`insert into collection_followups (party_name) values ('MADE UP RACE CO')`);

    const res = await okDelete([a, b]);
    expect(res.deleted.map((d) => d.customer.name)).toEqual(["Made Up Calm Co"]);
    expect(res.skipped).toEqual([
      expect.objectContaining({ id: a, reasons: ["Linked to a Collection Master company (1)", "Same name found in collection follow-ups (1)"] }),
    ]);
    expect(await exists(a)).toBe(true);
    expect((await audit()).map((x) => [x.event_type, x.target_id])).toEqual([["deleted", b]]);
  });

  it("one customer whose delete fails is reported; the others still go, and nothing of it is removed", async () => {
    const a = await customer("Made Up Goes");
    const b = await customer("Made Up Stuck");
    await withDetails(b);
    // A link no check knows about (as a future table might add), refusing the delete.
    await pg.exec(`create table zz_made_up_restrict (id serial primary key, customer_master_id uuid references customer_masters(id) on delete restrict)`);
    try {
      await pg.query(`insert into zz_made_up_restrict (customer_master_id) values ($1)`, [b]);
      const res = await okDelete([a, b]);
      expect(res.deleted.map((d) => d.customer.name)).toEqual(["Made Up Goes"]);
      expect(res.failed).toEqual([expect.objectContaining({ id: b, name: "Made Up Stuck", error: expect.stringMatching(/foreign key|violates/i) })]);
      expect(await exists(b)).toBe(true);
      expect(await detailCounts(b)).toEqual(Object.fromEntries(DETAIL_TABLES.map(([t]) => [t, 1])));
      expect((await audit()).map((x) => x.target_id)).toEqual([a]);
    } finally {
      await pg.exec(`drop table zz_made_up_restrict`);
    }
  });

  it("many ticked, some linked: deletes the free ones and skips the rest, with counts after", async () => {
    const free = [await customer("Made Up Free 1"), await customer("Made Up Free 2"), await customer("Made Up Free 3")];
    const linked = await customer("Made Up Linked Co");
    await LINKS["KYC attachments (1)"]!(linked, "Made Up Linked Co");
    const gone = uuid();
    expect(await counts()).toEqual({ complete: 4, active: 4, inactive: 0 });
    const res = await okDelete([...free, linked, gone]);
    expect(res.deleted).toHaveLength(3);
    expect(res.skipped.map((s) => [s.id, s.reasons[0]])).toEqual([
      [linked, "KYC attachments (1)"],
      [gone, expect.stringMatching(/^No longer in the Customer Master/)],
    ]);
    expect(await counts()).toEqual({ complete: 1, active: 1, inactive: 0 });
    expect((await audit()).filter((x) => x.event_type === "deleted")).toHaveLength(3);
  });

  it("typing the wrong word deletes nothing", async () => {
    const id = await customer("Made Up Careful Co");
    for (const confirm of ["", "delete", "DELET", "Delete it"]) {
      expect(await manage.deleteCustomersPermanently({ ids: [id], confirm })).toEqual({ ok: false, error: "Type DELETE to confirm. Nothing was deleted." });
    }
    expect(await exists(id)).toBe(true);
    expect(await audit()).toEqual([]);
  });

  it("only takes a customer from the Customer Master, never a draft or one in the Recycle Bin", async () => {
    const recycled = await customer("Made Up Recycled", { kyc_stage: "recycled" });
    const res = await okDelete([recycled]);
    expect(res.deleted).toEqual([]);
    expect(await exists(recycled)).toBe(true);
  });

  it("refuses more than one part's worth in a call", async () => {
    const many = Array.from({ length: 201 }, () => uuid());
    expect(await manage.checkCustomersForDelete({ ids: many })).toEqual({ ok: false, error: "At most 200 customers at a time." });
    expect(await manage.deleteCustomersPermanently({ ids: many.slice(0, 101), confirm: DELETE_WORD })).toEqual({ ok: false, error: "At most 100 customers at a time." });
  });
});

describe("admins only", () => {
  it("a non-admin calling the actions directly is refused, and nothing changes", async () => {
    const id = await customer("Made Up Guarded Co");
    h.me = staff;
    expect(await manage.setCustomersActive({ ids: [id], active: false })).toEqual({ ok: false, error: ONLY_ADMINS_MANAGE });
    expect(await manage.checkCustomersForDelete({ ids: [id] })).toEqual({ ok: false, error: ONLY_ADMINS_MANAGE });
    expect(await manage.deleteCustomersPermanently({ ids: [id], confirm: DELETE_WORD })).toEqual({ ok: false, error: ONLY_ADMINS_MANAGE });
    expect(await masters.deleteMasterCustomer(id)).toEqual({ ok: false, error: ONLY_ADMINS_MANAGE });
    expect(await isActive(id)).toBe(true);
    expect(await exists(id)).toBe(true);
    expect(await audit()).toEqual([]);
  });

  it("signed out, deactivated, or without the Customer Master's module: refused", async () => {
    const id = await customer("Made Up Door Co");
    h.me = null;
    expect(await manage.setCustomersActive({ ids: [id], active: false })).toEqual({ ok: false, error: "Please sign in again." });
    h.me = { ...admin, isActive: false };
    expect(await manage.setCustomersActive({ ids: [id], active: false })).toEqual({ ok: false, error: "Please sign in again." });
    h.me = admin;
    h.modules = [];
    expect(await manage.setCustomersActive({ ids: [id], active: false })).toEqual({ ok: false, error: "You don't have access to the Customer Master." });
    // Either module opens the screen, so either lets an admin act.
    h.modules = ["masters"];
    expect(await manage.setCustomersActive({ ids: [id], active: false })).toMatchObject({ ok: true });
    expect(await isActive(id)).toBe(false);
  });

  it("deleteMasterCustomer: admin-only, with the same link checks and the same log", async () => {
    const linked = await customer("Made Up Masters Linked");
    await LINKS["Forecast lines (1)"]!(linked, "Made Up Masters Linked");
    const free = await customer("Made Up Masters Free");
    expect(await masters.deleteMasterCustomer(linked)).toEqual({ ok: false, error: "Not deleted: Forecast lines (1)" });
    expect(await exists(linked)).toBe(true);
    expect(await masters.deleteMasterCustomer(free)).toEqual({ ok: true });
    expect(await exists(free)).toBe(false);
    expect((await audit()).map((x) => [x.event_type, x.target_id])).toEqual([["deleted", free]]);
  });
});

describe("Active in the edit paths: only an admin may change it, and it is logged", () => {
  it("Customer Master save (cell, Edit dialog, Grid): a non-admin's Active change is refused; their other edits save", async () => {
    const id = await customer("Made Up Edit Co", { notes: "Old" });
    h.me = staff;
    const refused = await kyc.saveClientChanges({ id, changes: { isActive: false, notes: "New" }, base: { isActive: true, notes: "Old" } });
    expect(refused).toEqual({ ok: false, error: ONLY_ADMINS_ACTIVE, field: "isActive" });
    expect(await one(`select is_active, notes from customer_masters where id = $1`, [id])).toEqual({ is_active: true, notes: "Old" });

    const fine = await kyc.saveClientChanges({ id, changes: { notes: "New" }, base: { notes: "Old" } });
    expect(fine).toMatchObject({ ok: true, saved: ["Client Notes"] });
    // Sending Active unchanged is not a change.
    expect(await kyc.saveClientChanges({ id, changes: { isActive: true, notes: "Newer" }, base: { isActive: true, notes: "New" } })).toMatchObject({ ok: true, saved: ["Client Notes"] });
    expect(await audit()).toEqual([]);
  });

  it("Customer Master save: an admin's Active change saves and is logged", async () => {
    const id = await customer("Made Up Admin Edit Co");
    const res = await kyc.saveClientChanges({ id, changes: { isActive: false }, base: { isActive: true } });
    expect(res).toMatchObject({ ok: true, saved: ["Status"] });
    expect(await isActive(id)).toBe(false);
    expect((await audit()).map((x) => [x.event_type, x.actor_id, x.to_value?.name, x.note])).toEqual([
      ["deactivated", admin.id, "Made Up Admin Edit Co", "Edited in the Customer Master"],
    ]);
  });

  it("updateClientMasterRecord: the same rule", async () => {
    const id = await customer("Made Up Record Co");
    h.me = staff;
    expect(await kyc.updateClientMasterRecord(id, { name: "Made Up Record Co", isActive: false })).toEqual({ ok: false, error: ONLY_ADMINS_ACTIVE });
    expect(await isActive(id)).toBe(true);
    expect(await kyc.updateClientMasterRecord(id, { name: "Made Up Record Co Renamed", isActive: true })).toEqual({ ok: true, id });
    h.me = admin;
    expect(await kyc.updateClientMasterRecord(id, { name: "Made Up Record Co Renamed", isActive: false })).toEqual({ ok: true, id });
    expect(await isActive(id)).toBe(false);
    expect((await audit()).map((x) => [x.event_type, x.note])).toEqual([["deactivated", "Edited in the Client Master"]]);
  });

  it("saveMasterCustomer (Masters): the same rule", async () => {
    const id = await customer("Made Up Masters Edit Co");
    h.me = staff;
    expect(await masters.saveMasterCustomer(id, { name: "Made Up Masters Edit Co", isActive: false })).toEqual({ ok: false, error: ONLY_ADMINS_ACTIVE });
    expect(await isActive(id)).toBe(true);
    expect(await masters.saveMasterCustomer(id, { name: "Made Up Masters Edit Co", isActive: true })).toEqual({ ok: true, id });
    h.me = admin;
    expect(await masters.saveMasterCustomer(id, { name: "Made Up Masters Edit Co", isActive: false })).toEqual({ ok: true, id });
    expect((await audit()).map((x) => [x.event_type, x.note])).toEqual([["deactivated", "Edited in Masters"]]);
  });
});
