import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The Customer Master bulk import, end to end, against an in-memory PGlite database built from db/schema.ts with
// migration 0145 applied. Every customer here is made up, and the tables are emptied between tests. Nothing here can
// reach a shared or production database.
type Me = { id: string; name: string; isActive: boolean; isAdmin: boolean };
const h = vi.hoisted(() => {
  process.env.DATABASE_URL = "postgres://nobody:nothing@db.invalid:1/never";
  return { db: null as unknown, me: null as null | Me, forms: true, ctx: null as unknown };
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
vi.mock("@/lib/queries/client-bulk-options", () => ({ listClientBulkOptions: async () => h.ctx }));

import * as schema from "@/db/schema";
import type { ClientBulkOptions, SheetRow } from "@/lib/forms/client-bulk-columns";
import type { RowOutcome } from "@/lib/forms/client-import-plan";
import { __resetCustomer0145ForTests } from "@/lib/masters/customer-0145";
import { createTestDb } from "./_pglite";

const MIGRATION = readFileSync(resolve(__dirname, "../../db/migrations/0145_customer_import_duplicates.sql"), "utf8");

let pg: Awaited<ReturnType<typeof createTestDb>>["pg"];
let actions: typeof import("@/app/(forms-module)/forms/client-kyc/actions");
let me: Me;

const one = async <T>(q: string, params: unknown[] = []) => (await pg.query<T>(q, params)).rows[0]!;
const all = async <T>(q: string, params: unknown[] = []) => (await pg.query<T>(q, params)).rows;
const counts = async () => ({
  customers: (await one<{ n: number }>(`select count(*)::int as n from customer_masters`)).n,
  contacts: (await one<{ n: number }>(`select count(*)::int as n from customer_contacts`)).n,
  addresses: (await one<{ n: number }>(`select count(*)::int as n from customer_addresses`)).n,
  banks: (await one<{ n: number }>(`select count(*)::int as n from customer_bank_accounts`)).n,
});

/** Send rows the way the sheet does: numbered as Excel numbers them (the first customer is row 2). */
async function importRows(rows: SheetRow[], mode: "skip" | "fill" = "skip"): Promise<RowOutcome[]> {
  const res = await actions.bulkImportClients({ mode, rows: rows.map((values, i) => ({ rowNo: i + 2, values })) });
  if (!res.ok) throw new Error(res.error);
  return res.outcomes;
}

const FULL: SheetRow = {
  name: "Made Up Full Engineering Pvt Ltd", gstin: "24AAAAA0000A1Z5", reference: "Trade fair", salesRep: "Made Up Rep", grade: "B",
  tags: "Repeat, Priority", customerTypes: "OEM", industryTypes: "Automotive", products: "Made Up Flat Bar", panNo: "AAAAA0000A",
  gstRegistrationType: "Regular", state: "Gujarat", testCertificateNeeded: "Yes", tcsApplicable: "No", creditDays: "30.", creditLimit: "500,000.",
  contactType: "Purchase Contact", contactFirstName: "Ravi", contactLastName: "Madeup", contactNo: "9000000000", contactEmail: "ravi@example.test",
  contactDesignation: "Purchase Manager", contactDepartment: "Purchase",
  addressType: "Billing Address", addressStreet: "1 Test Road", addressCity: "Surat", addressState: "Gujarat", addressCountry: "India", addressPinCode: "395001",
  bankAccountName: "Made Up Full", bankName: "Test Bank", bankAccountNo: "000111222333", bankIfscSwift: "TEST0000001",
  focusedView: "Yes", isActive: "Active",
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
    designations: schema.designations,
    departments: schema.departments,
    lookupItems: schema.lookupItems,
  });
  pg = made.pg;
  h.db = made.db;
  // What earlier migrations add beyond db/schema.ts that the import relies on, then 0145 itself.
  await pg.exec(`create sequence customer_masters_code_seq;`);
  await pg.exec(MIGRATION);

  const emp = await one<{ id: string }>(`insert into employees (name, email, role) values ('Made Up Importer', 'importer@example.test', 'both') returning id`);
  const rep = await one<{ id: string }>(`insert into employees (name, email, role) values ('Made Up Rep', 'rep@example.test', 'both') returning id`);
  const product = await one<{ id: string }>(`insert into products (name) values ('Made Up Flat Bar') returning id`);
  const designation = await one<{ id: string }>(`insert into designations (name) values ('Purchase Manager') returning id`);
  const department = await one<{ id: string }>(`insert into departments (name) values ('Purchase') returning id`);
  me = { id: emp.id, name: "Made Up Importer", isActive: true, isAdmin: false };

  const options: ClientBulkOptions = {
    salesPeople: ["Made Up Rep"], products: ["Made Up Flat Bar"], customerTypes: ["OEM"], industryTypes: ["Automotive"],
    gstRegistrationTypes: ["Regular", "Consumer", "Unregistered"], states: ["Gujarat", "Maharashtra"], countries: ["India"], currencies: [],
    paymentTerms: [], freightCharges: [], transporters: [], quantityDeviations: [], designations: ["Purchase Manager"], departments: ["Purchase"],
    contactTypes: [], addressTypes: [], grades: [], yesNo: [], activeStatus: [],
  };
  h.ctx = {
    options,
    salesByName: new Map([["madeuprep", rep.id]]),
    productsByName: new Map([["madeupflatbar", product.id]]),
    designationsByName: new Map([["purchasemanager", designation.id]]),
    departmentsByName: new Map([["purchase", department.id]]),
  };
  actions = await import("@/app/(forms-module)/forms/client-kyc/actions");
}, 180_000);

afterAll(async () => {
  await pg?.close();
});

beforeEach(async () => {
  h.me = me;
  h.forms = true;
  __resetCustomer0145ForTests();
  await pg.exec(`delete from customer_product_map; delete from customer_contacts; delete from customer_addresses; delete from customer_bank_accounts;
    delete from customer_credit_limit_events; delete from customer_masters;`);
});

describe("new customers", () => {
  it("creates the customer, one contact, one address, one bank account and its products from a full row", async () => {
    const out = await importRows([FULL]);
    expect(out).toEqual([expect.objectContaining({ rowNo: 2, status: "imported", cleared: [] })]);
    const c = await one<Record<string, unknown>>(`select * from customer_masters`);
    expect(c).toMatchObject({
      name: FULL.name, gstin: "24AAAAA0000A1Z5", kyc_stage: "complete", volume_class: "B", tags: ["Repeat", "Priority"], pan_no: "AAAAA0000A",
      state: "Gujarat", test_certificate_needed: true, tcs_applicable: false, credit_period_days: 30, credit_limit: "500000.00",
      city: "Surat", focused_view: true, is_active: true, created_by_id: me.id, code: "00001",
    });
    expect(await counts()).toEqual({ customers: 1, contacts: 1, addresses: 1, banks: 1 });
    expect(await one(`select first_name, email, is_primary, contact_type from customer_contacts`)).toEqual({ first_name: "Ravi", email: "ravi@example.test", is_primary: true, contact_type: "purchase" });
    expect(await one(`select line1, pin_code, address_type from customer_addresses`)).toEqual({ line1: "1 Test Road", pin_code: "395001", address_type: "billing" });
    expect((await one<{ n: number }>(`select count(*)::int as n from customer_product_map`)).n).toBe(1);
  });

  it("takes a Company-only row, and a contact with no name", async () => {
    const out = await importRows([{ name: "Made Up Bare Co" }, { name: "Made Up Phone Only Co", contactNo: "9111111111" }]);
    expect(out.map((o) => o.status)).toEqual(["imported", "imported"]);
    expect(await counts()).toEqual({ customers: 2, contacts: 1, addresses: 0, banks: 0 });
    expect(await one(`select first_name, last_name, contact_no from customer_contacts`)).toEqual({ first_name: null, last_name: null, contact_no: "9111111111" });
  });

  it("a blank GSTIN and a repeated GSTIN never stop a row; the GSTIN is stored without spaces, in capitals", async () => {
    const out = await importRows([
      { name: "Made Up Twin One", gstin: "24AAAAA0000A1Z5" },
      { name: "Made Up Twin Two", gstin: "24 aaaaa0000a1z5" },
      { name: "Made Up No Gstin" },
    ]);
    expect(out.map((o) => o.status)).toEqual(["imported", "imported", "imported"]);
    expect((await all<{ gstin: string | null }>(`select gstin from customer_masters order by code`)).map((r) => r.gstin)).toEqual([
      "24AAAAA0000A1Z5",
      "24AAAAA0000A1Z5",
      null,
    ]);
  });

  it("an invalid optional value is left blank, the row still imports, and the original value is reported", async () => {
    const out = await importRows([
      {
        name: "Made Up Typos Ltd", gstin: "24AAAAA0000", panNo: "NOTAPAN", contactEmail: "ravi at example", addressPinCode: "3950",
        creditDays: "-5", salesRep: "Nobody Called This", products: "Made Up Flat Bar, Imaginary Pipe", state: "Gujarat",
      },
    ]);
    expect(out[0]!.status).toBe("imported");
    expect(out[0]!.cleared!.map((c) => [c.label, c.value])).toEqual([
      ["GSTIN", "24AAAAA0000"],
      ["PAN / IT No", "NOTAPAN"],
      ["Contact Email", "ravi at example"],
      ["Pin Code", "3950"],
      ["Credit Days", "-5"],
      ["Sales Co-ordinator", "Nobody Called This"],
      ["Product Types", "Imaginary Pipe"],
    ]);
    expect(await one(`select gstin, pan_no, sales_rep_id, credit_period_days, state from customer_masters`)).toEqual({
      gstin: null, pan_no: null, sales_rep_id: null, credit_period_days: null, state: "Gujarat",
    });
    expect((await one<{ n: number }>(`select count(*)::int as n from customer_product_map`)).n).toBe(1);
  });

  it("a foreign postcode is kept when the address country is not India", async () => {
    const out = await importRows([{ name: "Made Up Overseas Co", addressStreet: "1 High St", addressCountry: "United Kingdom", addressPinCode: "SW1A 1AA" }]);
    expect(out[0]!.cleared).toEqual([]);
    expect(await one(`select pin_code from customer_addresses`)).toEqual({ pin_code: "SW1A 1AA" });
  });

  it("a row without Company fails; a company repeated in the file is skipped; the rest import", async () => {
    const out = await importRows([{ name: "Made Up Solo Co" }, { gstin: "24AAAAA0000A1Z5" }, { name: "made up solo co." }]);
    expect(out.map((o) => [o.rowNo, o.status, o.reason ?? ""])).toEqual([
      [2, "imported", ""],
      [3, "failed", "Company is required."],
      [4, "skipped", "Same company as row 2 of this file."],
    ]);
    expect((await counts()).customers).toBe(1);
  });

  it("if the batch fails, its rows are retried one by one: only the row that cannot be saved fails", async () => {
    const out = await importRows([{ name: "Made Up Good One" }, { name: "Made Up Bad\u0000Row" }, { name: "Made Up Good Two" }]);
    expect(out.map((o) => o.status)).toEqual(["imported", "failed", "imported"]);
    expect(out[1]!.reason).toMatch(/^Could not save/);
    expect((await all<{ name: string }>(`select name from customer_masters order by name`)).map((r) => r.name)).toEqual(["Made Up Good One", "Made Up Good Two"]);
  });
});

describe("importing the same file twice", () => {
  const FILE: SheetRow[] = [FULL, { name: "Made Up Bare Co" }, { name: "Made Up Phone Only Co", contactNo: "9111111111" }];

  it("Skip: creates no extra customers, contacts, addresses or bank accounts", async () => {
    await importRows(FILE);
    const before = await counts();
    const again = await importRows(FILE);
    expect(again.map((o) => o.status)).toEqual(["skipped", "skipped", "skipped"]);
    expect(again[0]!.reason).toBe(`Already in the Customer Master as "${FULL.name}".`);
    expect(await counts()).toEqual(before);
  });

  it("Fill blank fields only: still nothing extra, and nothing changed", async () => {
    await importRows(FILE);
    const before = await counts();
    const snapshot = await all(`select * from customer_masters order by code`);
    const again = await importRows(FILE, "fill");
    expect(again.map((o) => o.status)).toEqual(["skipped", "skipped", "skipped"]);
    expect(again[0]!.reason).toMatch(/no blank field to fill/);
    expect(await counts()).toEqual(before);
    expect(await all(`select * from customer_masters order by code`)).toEqual(snapshot);
  });
});

describe("Fill blank fields only", () => {
  it("fills only blank fields, never overwrites one with a value, and leaves Yes/No fields alone", async () => {
    await pg.query(
      `insert into customer_masters (name, code, state, credit_period_days, tcs_applicable, kyc_stage, updated_at)
       values ('Made Up Existing Pvt Ltd', '00900', 'Gujarat', 0, true, 'complete', '2026-01-01T00:00:00Z')`,
    );
    const id = (await one<{ id: string }>(`select id from customer_masters`)).id;
    await pg.query(`insert into customer_contacts (customer_master_id, first_name, contact_no, is_primary) values ($1, 'Ravi', '9000000000', true)`, [id]);
    await pg.query(`insert into customer_addresses (customer_master_id, address_type, line1) values ($1, 'billing', '1 Test Road')`, [id]);

    const out = await importRows(
      [{
        name: "made up existing pvt ltd.", gstin: "24AAAAA0000A1Z5", state: "Maharashtra",
        creditDays: "45", tcsApplicable: "No", contactFirstName: "ravi", contactEmail: "ravi@example.test", contactNo: "9999999999",
        addressStreet: "1 Test Road", addressPinCode: "395001", bankAccountNo: "123456", bankName: "Test Bank",
      }],
      "fill",
    );
    expect(out[0]).toMatchObject({ status: "updated", id });
    expect(out[0]!.filled).toEqual(["GSTIN", "Contact Email", "Pin Code", "Bank Account"]);

    expect(await one(`select gstin, state, credit_period_days, tcs_applicable, updated_by_id from customer_masters`)).toEqual({
      gstin: "24AAAAA0000A1Z5", state: "Gujarat", credit_period_days: 0, tcs_applicable: true, updated_by_id: me.id,
    });
    expect((await one<{ updated_at: Date }>(`select updated_at from customer_masters`)).updated_at.getTime()).toBeGreaterThan(Date.parse("2026-06-01"));
    expect(await one(`select first_name, contact_no, email from customer_contacts`)).toEqual({ first_name: "Ravi", contact_no: "9000000000", email: "ravi@example.test" });
    expect(await one(`select line1, pin_code from customer_addresses`)).toEqual({ line1: "1 Test Road", pin_code: "395001" });
    expect(await counts()).toEqual({ customers: 1, contacts: 1, addresses: 1, banks: 1 });
  });

  it("never mixes two people's details: a different contact name leaves the saved contact as it is", async () => {
    await pg.query(`insert into customer_masters (name, code, kyc_stage) values ('Made Up Two People Co', '00901', 'complete')`);
    const id = (await one<{ id: string }>(`select id from customer_masters`)).id;
    await pg.query(`insert into customer_contacts (customer_master_id, first_name, is_primary) values ($1, 'Asha', true)`, [id]);
    const out = await importRows([{ name: "Made Up Two People Co", contactFirstName: "Vikram", contactEmail: "vikram@example.test" }], "fill");
    expect(out[0]).toMatchObject({ status: "skipped" });
    expect(out[0]!.reason).toMatch(/Contact kept: Asha is not Vikram/);
    expect(await all(`select first_name, email from customer_contacts`)).toEqual([{ first_name: "Asha", email: null }]);
  });

  it("works before 0145 is applied too — the fill just isn't stamped with who made it", async () => {
    __resetCustomer0145ForTests({ updatedBy: false, reviews: false });
    await pg.query(`insert into customer_masters (name, code, kyc_stage) values ('Made Up Early Co', '00902', 'complete')`);
    const out = await importRows([{ name: "Made Up Early Co", state: "Gujarat" }], "fill");
    expect(out[0]).toMatchObject({ status: "updated", filled: ["State"] });
    expect(await one(`select state, updated_by_id from customer_masters`)).toEqual({ state: "Gujarat", updated_by_id: null });
  });
});

describe("a company held as a KYC draft or in the Recycle Bin", () => {
  it("is skipped either way, and never created a second time", async () => {
    await pg.query(`insert into customer_masters (name, code, kyc_stage) values ('Made Up Draft Co', '00910', 'draft'), ('Made Up Binned Co', '00911', 'recycled')`);
    for (const mode of ["skip", "fill"] as const) {
      const out = await importRows([{ name: "made up draft co" }, { name: "Made Up Binned Co." }], mode);
      expect(out.map((o) => [o.status, o.reason])).toEqual([
        ["skipped", 'Exists as a KYC draft ("Made Up Draft Co"). Finish or delete the draft first.'],
        ["skipped", 'Is in the Recycle Bin ("Made Up Binned Co"). Restore it instead.'],
      ]);
    }
    expect((await counts()).customers).toBe(2);
  });
});

describe("the preview", () => {
  it("lists the saved companies and GSTIN owners the file's rows match — drafts and recycled ones included", async () => {
    await pg.query(
      `insert into customer_masters (name, code, kyc_stage, gstin) values ('Made Up Saved Ltd.', '00920', 'complete', '24aaaaa0000a1z5'), ('Made Up Draft Co', '00921', 'draft', null), ('Made Up Other Co', '00922', 'complete', null)`,
    );
    const res = await actions.previewClientImport({ names: ["made up saved ltd", "Made Up Draft Co", "Made Up New Co"], gstins: ["24AAAAA0000A1Z5"] });
    if (!res.ok) throw new Error(res.error);
    expect(res.matches.map((m) => [m.name, m.stage]).sort()).toEqual([["Made Up Draft Co", "draft"], ["Made Up Saved Ltd.", "complete"]]);
    expect(res.owners.map((o) => [o.name, o.gstin])).toEqual([["Made Up Saved Ltd.", "24AAAAA0000A1Z5"]]);
    // Nothing is written by a preview.
    expect((await counts()).customers).toBe(3);
  });
});

describe("permissions, checked on the server", () => {
  it("refuses someone without Forms access, and someone signed out, and writes nothing", async () => {
    h.forms = false;
    expect(await actions.bulkImportClients({ mode: "skip", rows: [{ rowNo: 2, values: { name: "Made Up Sneaky Co" } }] })).toEqual({ ok: false, error: "You don't have access to Forms." });
    expect(await actions.previewClientImport({ names: ["x"], gstins: [] })).toEqual({ ok: false, error: "You don't have access to Forms." });
    h.forms = true;
    h.me = null;
    expect(await actions.bulkImportClients({ mode: "skip", rows: [{ rowNo: 2, values: { name: "Made Up Sneaky Co" } }] })).toEqual({ ok: false, error: "Please sign in again." });
    expect((await counts()).customers).toBe(0);
  });

  it("refuses a batch over the server's limit, and a bad mode", async () => {
    const rows = Array.from({ length: 251 }, (_, i) => ({ rowNo: i + 2, values: { name: `Made Up ${i}` } }));
    expect(await actions.bulkImportClients({ mode: "skip", rows })).toEqual({ ok: false, error: "Send at most 250 rows at a time." });
    expect((await actions.bulkImportClients({ mode: "overwrite", rows: rows.slice(0, 1) })).ok).toBe(false);
    expect((await counts()).customers).toBe(0);
  });
});

describe("Download data in template format", () => {
  const post = async (body: unknown) => {
    const route = await import("@/app/(forms-module)/forms/client-kyc/clients-data.xlsx/route");
    return route.POST(
      new Request("http://test.invalid/forms/client-kyc/clients-data.xlsx", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: typeof body === "string" ? body : JSON.stringify(body),
      }),
    );
  };

  it("downloads the customers asked for, in the template's 52 columns, and the file imports back changing nothing", async () => {
    await importRows([FULL, { name: "Made Up Bare Co" }]);
    await pg.query(`insert into customer_masters (name, code, kyc_stage) values ('Made Up Draft Co', '00930', 'draft')`);
    const ids = await all<{ id: string; name: string }>(`select id, name from customer_masters order by name asc`);
    // The order the screen showed: Bare, Draft, Full. The draft is not a Customer Master record, so it is left out.
    const res = await post({ ids: ids.map((r) => r.id) });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toMatch(/^attachment; filename="customer-master-data-\d{4}-\d{2}-\d{2}\.xlsx"$/);

    const XLSX = await import("xlsx");
    const { readWorkbook, templateRows } = await import("@/lib/forms/client-import-file");
    const file = readWorkbook(XLSX, await res.arrayBuffer());
    if ("error" in file) throw new Error(file.error);
    const mapped = templateRows(file);
    if (!mapped.ok) throw new Error(mapped.problems.join("; "));
    expect(mapped.rows.map((r) => [r.rowNo, r.row.name])).toEqual([[2, "Made Up Bare Co"], [3, FULL.name]]);
    expect(mapped.rows[1]!.row).toMatchObject({
      gstin: "24AAAAA0000A1Z5", salesRep: "Made Up Rep", products: "Made Up Flat Bar", creditDays: "30", creditLimit: "500000",
      contactType: "Purchase Contact", contactFirstName: "Ravi", contactDesignation: "Purchase Manager", contactDepartment: "Purchase",
      addressType: "Billing Address", addressStreet: "1 Test Road", addressCity: "Surat", addressPinCode: "395001",
      bankAccountNo: "000111222333", tcsApplicable: "No", testCertificateNeeded: "Yes", focusedView: "Yes", isActive: "Active",
    });

    // Uploaded again, every row is already saved: Fill blank fields only finds nothing to fill.
    const before = await counts();
    const out = await importRows(mapped.rows.map((r) => r.row), "fill");
    expect(out.map((o) => o.status)).toEqual(["skipped", "skipped"]);
    expect(out[1]!.reason).toContain("no blank field to fill");
    expect(await counts()).toEqual(before);
  });

  it("checks sign-in and Forms access on the server, and refuses a bad body", async () => {
    const id = (await one<{ id: string }>(`insert into customer_masters (name, code) values ('Made Up Quiet Co', '00931') returning id`)).id;
    h.forms = false;
    expect((await post({ ids: [id] })).status).toBe(403);
    h.forms = true;
    h.me = null;
    expect((await post({ ids: [id] })).status).toBe(401);
    h.me = me;
    expect((await post({ ids: [] })).status).toBe(400);
    expect((await post({ ids: ["not-a-uuid"] })).status).toBe(400);
    expect((await post("{not json")).status).toBe(400);
  });
});

describe("the Customer Master rows: primary contact and address", () => {
  it("takes the contact marked primary (else the oldest) and the oldest address; none gives blanks", async () => {
    const id = (await one<{ id: string }>(`insert into customer_masters (name, code) values ('Made Up Rows Co', '00940') returning id`)).id;
    const bare = (await one<{ id: string }>(`insert into customer_masters (name, code) values ('Made Up Bare Rows Co', '00941') returning id`)).id;
    await pg.query(`insert into customer_masters (name, code, kyc_stage) values ('Made Up Draft Rows Co', '00942', 'draft')`);
    await pg.query(
      `insert into customer_contacts (customer_master_id, first_name, contact_no, is_primary, created_at) values
        ($1, 'Older', '9000000001', false, '2026-01-01'), ($1, 'Primary', '9000000002', true, '2026-06-01'), ($1, 'Newest', '9000000003', false, '2026-09-01')`,
      [id],
    );
    await pg.query(
      `insert into customer_addresses (customer_master_id, address_type, line1, line2, city, pin_code, created_at) values
        ($1, 'delivery', 'Newer Road', null, 'Vapi', '396191', '2026-06-01'), ($1, 'billing', '1 First Road', 'Unit 4', 'Surat', '395001', '2026-01-01')`,
      [id],
    );
    const { listClientMasterRows } = await import("@/lib/queries/client-kyc");
    const list = await listClientMasterRows();
    expect(list.map((r) => r.name)).toEqual(["Made Up Bare Rows Co", "Made Up Rows Co"]);
    expect(list[1]).toMatchObject({
      contactFirstName: "Primary", contactNo: "9000000002",
      addressStreet: "1 First Road", addressMoreLines: "Unit 4", addressCity: "Surat", addressPinCode: "395001",
    });
    expect(list[0]).toMatchObject({ id: bare, contactId: null, contactFirstName: null, addressId: null, addressCity: null });
  });
});
