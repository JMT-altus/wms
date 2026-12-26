import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// The Vendor Master's server actions, end to end, against an in-memory PGlite database: migration 0122's tables, then
// 0146. Every vendor here is made up. Nothing here can reach a shared or production database; only the session, the
// module check and the rate limit are stubbed.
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

import * as schema from "@/db/schema";
import { VENDOR_TALLY_HEADINGS } from "@/lib/vendors/tally-headings";
import { __resetVendor0146ForTests } from "@/lib/vendors/vendor-0146";
import type { VendorRowOutcome } from "@/lib/vendors/vendor-import-plan";
import { createTestDb } from "./_pglite";

const M0122 = readFileSync(resolve(__dirname, "../../db/migrations/0122_tally_import.sql"), "utf8");
const M0146 = readFileSync(resolve(__dirname, "../../db/migrations/0146_vendor_master.sql"), "utf8");

let pg: Awaited<ReturnType<typeof createTestDb>>["pg"];
let actions: typeof import("@/app/(masters)/master-setup/vendor-master/actions");
let queries: typeof import("@/lib/queries/vendor-master");
let admin: Me;
let other: Me;

const one = async <T>(q: string, params: unknown[] = []) => (await pg.query<T>(q, params)).rows[0]!;
const all = async <T>(q: string, params: unknown[] = []) => (await pg.query<T>(q, params)).rows;
const n = async (t: string, where = "true") => (await one<{ n: number }>(`select count(*)::int as n from ${t} where ${where}`)).n;
const counts = async () => ({ vendors: await n("vendor_masters"), contacts: await n("vendor_contacts"), addresses: await n("vendor_addresses"), banks: await n("vendor_bank_accounts"), events: await n("vendor_bank_account_events") });

async function importFile(rows: Record<string, string>[], mode: "skip" | "fill" = "skip", firstRow = 2): Promise<VendorRowOutcome[]> {
  const started = await actions.startVendorImport({ fileName: "made-up.xlsx", mode, totalRows: rows.length });
  if (!started.ok) throw new Error(started.error);
  const res = await actions.importVendorRows({ batchId: started.batchId, rows: rows.map((cells, i) => ({ rowNo: firstRow + i, cells })) });
  if (!res.ok) throw new Error(res.error);
  const done = await actions.finishVendorImport(started.batchId);
  if (!done.ok) throw new Error(done.error);
  return res.outcomes;
}
const vendorId = async (name: string) => (await one<{ id: string }>(`select id from vendor_masters where name = $1`, [name])).id;
async function row(name: string) {
  const [r] = await queries.listVendorMasterRows({ ids: [await vendorId(name)] });
  return r!;
}

const FULL = {
  $Name: "Made Up Steel Traders Pvt Ltd",
  $GUID: "made-up-guid-1",
  $_PartyGSTIN: "24AAAAA0000A1Z5",
  $IncomeTaxNumber: "AAAAA0000A",
  $GSTRegistrationType: "Regular",
  $PriorStateName: "Gujarat",
  $BillCreditPeriod: "30 Days",
  $LedgerContact: "Ravi Madeup",
  $LedgerMobile: "9000000000",
  $EMail: "ravi@example.test",
  $_Address1: "1 Test Road",
  $OldPINCode: "395001",
  $_PartyBank: "Test Bank",
  $_AccountNumber: "000111222333",
  $_PartyBankCode: "TEST0000001",
  $Parent: "Sundry Creditors",
  $IsBillWiseOn: "Yes",
  "$_PartyGSTIN 2": "24AAAAA0000A1Z5",
};

beforeAll(async () => {
  const made = await createTestDb({
    employees: schema.employees,
    customerMasters: schema.customerMasters,
    departments: schema.departments,
    employeeDepartments: schema.employeeDepartments,
    collectionMasterImports: schema.collectionMasterImports,
    collectionMasterCompanies: schema.collectionMasterCompanies,
    lookupItems: schema.lookupItems,
  });
  pg = made.pg;
  h.db = made.db;
  await pg.exec(M0122);
  await pg.exec(M0146);
  __resetVendor0146ForTests();
  const emp = async (name: string, isAdmin: boolean) => (await one<{ id: string }>(`insert into employees (name, email, role, is_admin) values ($1, $2, 'both', $3) returning id`, [name, `${name.replace(/\s/g, "")}@example.test`, isAdmin])).id;
  admin = { id: await emp("Made Up Admin", true), name: "Made Up Admin", isActive: true, isAdmin: true };
  other = { id: await emp("Made Up Second Admin", true), name: "Made Up Second Admin", isActive: true, isAdmin: true };
  await pg.query(`insert into lookup_items (list_key, label, sort_order) values ('gst_registration_type', 'Regular', 10), ('gst_registration_type', 'Unregistered', 30), ('gst_registration_type', 'Consumer', 80)`);
  await pg.query(`insert into customer_masters (name, code, gstin, kyc_stage) values ('Made Up Customer', '00001', '24AAAAA0000A1Z5', 'complete')`);
  actions = await import("@/app/(masters)/master-setup/vendor-master/actions");
  queries = await import("@/lib/queries/vendor-master");
}, 180_000);
afterAll(async () => {
  await pg?.close();
});
beforeEach(() => {
  h.me = admin;
  h.forms = true;
});

describe("access, checked on the server", () => {
  it("refuses anyone but an active admin with the Forms module", async () => {
    h.me = { ...admin, isAdmin: false };
    expect(await actions.createVendor({ values: { name: "X", gstRegistrationType: "Unregistered" } })).toMatchObject({ ok: false, error: expect.stringMatching(/Only admins/) });
    expect(await actions.saveVendorChanges({ id: "00000000-0000-4000-8000-000000000000", changes: { name: "X" } })).toMatchObject({ ok: false, error: expect.stringMatching(/Only admins/) });
    expect(await actions.startVendorImport({ fileName: "f.xlsx", mode: "skip", totalRows: 1 })).toMatchObject({ ok: false, error: expect.stringMatching(/Only admins/) });
    expect(await actions.saveVendorChild({ vendorId: "00000000-0000-4000-8000-000000000000", kind: "bank", id: null, changes: { accountNo: "1" } })).toMatchObject({ ok: false, error: expect.stringMatching(/Only admins/) });
    h.me = admin;
    h.forms = false;
    expect(await actions.createVendor({ values: { name: "X" } })).toMatchObject({ ok: false, error: expect.stringMatching(/access to Forms/) });
    h.forms = true;
    h.me = { ...admin, isActive: false };
    expect(await actions.deleteVendors(["00000000-0000-4000-8000-000000000000"])).toMatchObject({ ok: false, error: expect.stringMatching(/sign in/) });
    expect(await n("vendor_masters")).toBe(0);
  });
});

describe("Bulk Import", () => {
  it("saves new vendors with codes from the series, their contact, address and bank account, other Tally fields and As imported", async () => {
    const out = await importFile([FULL, { $Name: "Made Up Blank Gstin Co" }, { $Name: "Made Up Shared Gstin Co", $_PartyGSTIN: "24AAAAA0000A1Z5", $IncomeTaxNumber: "APPLIED" }, { $Name: "" }]);
    expect(out.map((o) => [o.rowNo, o.outcome, o.code])).toEqual([
      [2, "created", "V00001"],
      [3, "created", "V00002"],
      [4, "created", "V00003"],
      [5, "blocked", null],
    ]);
    expect(await counts()).toEqual({ vendors: 3, contacts: 1, addresses: 1, banks: 1, events: 1 });
    const v = await row(FULL.$Name);
    expect(v).toMatchObject({ code: "V00001", tallyGuid: "made-up-guid-1", gstin: "24AAAAA0000A1Z5", panNo: "AAAAA0000A", state: "Gujarat", creditDays: 30, tallyGroup: "Sundry Creditors", contactName: "Ravi Madeup", mobile: "9000000000", email: "ravi@example.test", line1: "1 Test Road", pinCode: "395001", bankName: "Test Bank", accountNo: "000111222333", ifsc: "TEST0000001", alsoCustomer: true, batchKind: "vendor" });
    const saved = await one<{ tally_data: Record<string, string>; as_imported: Record<string, string> }>(`select tally_data, as_imported from vendor_masters where code = 'V00003'`);
    expect(saved.as_imported).toEqual({ $IncomeTaxNumber: "APPLIED" });
    expect((await one<{ tally_data: Record<string, string> }>(`select tally_data from vendor_masters where code = 'V00001'`)).tally_data).toEqual({ $IsBillWiseOn: "Yes", "$_PartyGSTIN 2": "24AAAAA0000A1Z5" });
    expect(await one(`select action, source, changed_by_id from vendor_bank_account_events`)).toEqual({ action: "added", source: "import", changed_by_id: admin.id });
    expect(await one(`select total_rows, created_rows, completed_at is not null as done from vendor_import_batches`)).toEqual({ total_rows: 4, created_rows: 3, done: true });
  });

  it("importing the same file twice creates nothing extra", async () => {
    const before = await counts();
    const out = await importFile([FULL, { $Name: "Made Up Blank Gstin Co" }, { $Name: "Made Up Shared Gstin Co", $_PartyGSTIN: "24AAAAA0000A1Z5" }]);
    expect(out.map((o) => o.outcome)).toEqual(["skipped", "skipped", "skipped"]);
    expect(await counts()).toEqual(before);
  });

  it("matches by Tally ID first: a renamed vendor is the same vendor, never a second one", async () => {
    const out = await importFile([{ ...FULL, $Name: "Renamed In Tally Ltd" }]);
    expect(out[0]).toMatchObject({ outcome: "skipped", code: "V00001" });
    expect(await n("vendor_masters")).toBe(3);
  });

  it("fill blank fields only: fills what is blank, never overwrites, adds missing Tally fields", async () => {
    const out = await importFile([{ $Name: "made up blank gstin co.", $_PartyGSTIN: "27AAAAA0000A1Z5", $LedgerPhone: "0261 111111", $_AccountNumber: "999", $IsBillWiseOn: "No" }, { ...FULL, $LedgerMobile: "9111111111", $LedgerFax: "0261 222222", $Website: "example.test" }], "fill");
    expect(out.map((o) => o.outcome)).toEqual(["filled", "filled"]);
    const blank = await row("Made Up Blank Gstin Co");
    expect(blank).toMatchObject({ gstin: "27AAAAA0000A1Z5", phone: "0261 111111", accountNo: "999" });
    const full = await row(FULL.$Name);
    expect(full).toMatchObject({ mobile: "9000000000", fax: "0261 222222", website: "example.test" });
    expect((await one<{ tally_data: Record<string, string> }>(`select tally_data from vendor_masters where name = $1`, [FULL.$Name])).tally_data.$IsBillWiseOn).toBe("Yes");
    expect(await n("vendor_masters")).toBe(3);
    // The filled bank account is recorded as added.
    expect(await n("vendor_bank_account_events", `vendor_name = 'Made Up Blank Gstin Co' and action = 'added' and source = 'import'`)).toBe(1);
  });

  it("two rows of one import that are the same vendor: the second is a repeat", async () => {
    const out = await importFile([{ $Name: "Made Up Repeat Co", $GUID: "rep-1" }, { $Name: "MADE UP REPEAT CO." }, { $Name: "Other Name", $GUID: "REP-1" }]);
    expect(out.map((o) => o.outcome)).toEqual(["created", "repeat", "repeat"]);
    expect(await n("vendor_masters", `name_key = 'madeuprepeatco'`)).toBe(1);
  });

  it("refuses a heading that is not in the template, and an import started by someone else", async () => {
    const started = await actions.startVendorImport({ fileName: "f.xlsx", mode: "skip", totalRows: 1 });
    if (!started.ok) throw new Error(started.error);
    expect(await actions.importVendorRows({ batchId: started.batchId, rows: [{ rowNo: 2, cells: { $Name: "A", Wrong: "x" } }] })).toMatchObject({ ok: false, error: expect.stringMatching(/not a template heading/) });
    h.me = other;
    expect(await actions.importVendorRows({ batchId: started.batchId, rows: [{ rowNo: 2, cells: { $Name: "A" } }] })).toMatchObject({ ok: false, error: expect.stringMatching(/someone else/) });
    expect(VENDOR_TALLY_HEADINGS).toContain("$Name");
  });
});

describe("New vendor", () => {
  it("needs a GSTIN unless Unregistered or Consumer; a GSTIN another vendor has needs confirming; the code comes from the series", async () => {
    expect(await actions.createVendor({ values: { name: "Made Up New Co" } })).toMatchObject({ ok: false, field: "gstin" });
    const res = await actions.createVendor({ values: { name: "Made Up Unregistered Co", gstRegistrationType: "Unregistered" } });
    expect(res).toMatchObject({ ok: true, code: "V00005" });
    const ask = await actions.createVendor({ values: { name: "Made Up Twin Co", gstin: "24aaaaa0000a1z5" } });
    expect(ask).toMatchObject({ ok: false, gstinOwners: expect.arrayContaining([{ name: FULL.$Name, code: "V00001" }]) });
    expect(await actions.createVendor({ values: { name: "Made Up Twin Co", gstin: "24AAAAA0000A1Z5" }, confirmGstin: true })).toMatchObject({ ok: true, code: "V00006" });
    expect(await actions.createVendor({ values: { name: "made-up twin co", gstRegistrationType: "Consumer" } })).toMatchObject({ ok: false, field: "name" });
    expect(await actions.createVendor({ values: { name: "Made Up Bad Pan", gstRegistrationType: "Consumer", panNo: "123" } })).toMatchObject({ ok: false, field: "panNo" });
  });
});

describe("saving only what changed", () => {
  it("writes only the changed fields, records the editor, and records a bank change with old and new values", async () => {
    const v = await row(FULL.$Name);
    const res = await actions.saveVendorChanges({ id: v.id, changes: { mobile: "9222222222", accountNo: "000111222444" }, base: { mobile: v.mobile, accountNo: v.accountNo } });
    expect(res).toMatchObject({ ok: true, saved: ["Mobile", "Account No"] });
    const after = await row(FULL.$Name);
    expect(after).toMatchObject({ mobile: "9222222222", accountNo: "000111222444", email: "ravi@example.test", updatedByName: admin.name });
    const ev = await one<{ action: string; old_value: { accountNo: string }; new_value: { accountNo: string }; changed_by_id: string }>(`select action, old_value, new_value, changed_by_id from vendor_bank_account_events where vendor_master_id = $1 order by changed_at desc limit 1`, [v.id]);
    expect(ev).toMatchObject({ action: "changed", old_value: { accountNo: "000111222333" }, new_value: { accountNo: "000111222444" }, changed_by_id: admin.id });
  });

  it("two people editing together: the second save is refused, naming who changed it, and nothing of it is kept", async () => {
    const seen = await row(FULL.$Name);
    h.me = other;
    expect(await actions.saveVendorChanges({ id: seen.id, changes: { phone: "0261 333333" }, base: { phone: seen.phone } })).toMatchObject({ ok: true });
    h.me = admin;
    const res = await actions.saveVendorChanges({ id: seen.id, changes: { phone: "0261 444444", city: "Surat" }, base: { phone: seen.phone, city: seen.city } });
    expect(res).toMatchObject({ ok: false, conflict: true, error: expect.stringMatching(/^Made Up Second Admin changed Phone \(now 0261 333333\)/) });
    const now = await row(FULL.$Name);
    expect(now).toMatchObject({ phone: "0261 333333", city: null });
  });

  it("edits one of the other Tally fields by heading; a main field's heading cannot be edited that way", async () => {
    const v = await row(FULL.$Name);
    expect(await actions.saveVendorChanges({ id: v.id, changes: { "tally:$Website 2": "  mirror.example.test " }, base: { "tally:$Website 2": "" } })).toMatchObject({ ok: true });
    expect((await one<{ tally_data: Record<string, string> }>(`select tally_data from vendor_masters where id = $1`, [v.id])).tally_data["$Website 2"]).toBe("mirror.example.test");
    expect(await actions.saveVendorChanges({ id: v.id, changes: { "tally:$IsBillWiseOn": "" }, base: { "tally:$IsBillWiseOn": "Yes" } })).toMatchObject({ ok: true });
    expect((await one<{ tally_data: Record<string, string> }>(`select tally_data from vendor_masters where id = $1`, [v.id])).tally_data.$IsBillWiseOn).toBeUndefined();
    expect(await actions.saveVendorChanges({ id: v.id, changes: { "tally:$Name": "X" } })).toMatchObject({ ok: false });
    expect(await actions.saveVendorChanges({ id: v.id, changes: { tallyGuid: "x" } })).toMatchObject({ ok: false });
  });

  it("any field but Vendor name can be blank; a format is checked only when a value is entered", async () => {
    const v = await row(FULL.$Name);
    expect(await actions.saveVendorChanges({ id: v.id, changes: { panNo: "" }, base: { panNo: v.panNo } })).toMatchObject({ ok: true });
    expect(await actions.saveVendorChanges({ id: v.id, changes: { name: "" } })).toMatchObject({ ok: false, field: "name" });
    expect(await actions.saveVendorChanges({ id: v.id, changes: { pinCode: "12" } })).toMatchObject({ ok: false, field: "pinCode" });
    expect(await actions.saveVendorChanges({ id: v.id, changes: { country: "Germany", pinCode: "12" } })).toMatchObject({ ok: true });
  });
});

describe("contacts, addresses and bank accounts one by one", () => {
  it("adds, makes primary and removes, recording each bank change", async () => {
    const id = await vendorId(FULL.$Name);
    const added = await actions.saveVendorChild({ vendorId: id, kind: "bank", id: null, changes: { bankName: "Second Bank", accountNo: "555", ifsc: "SECO0000001" }, makePrimary: true });
    if (!added.ok) throw new Error(added.error);
    expect(added.detail.banks.map((b) => [b.bankName, b.isPrimary])).toEqual([
      ["Second Bank", true],
      ["Test Bank", false],
    ]);
    expect(added.detail.row.bankName).toBe("Second Bank");
    const old = added.detail.banks.find((b) => b.bankName === "Test Bank")!;
    const gone = await actions.removeVendorChild({ vendorId: id, kind: "bank", id: old.id });
    if (!gone.ok) throw new Error(gone.error);
    expect(gone.detail.banks).toHaveLength(1);
    expect(gone.detail.bankHistory.map((e) => e.action)).toContain("removed");
    expect(await actions.saveVendorChild({ vendorId: id, kind: "contact", id: null, changes: {} })).toMatchObject({ ok: false });
    expect(await actions.saveVendorChild({ vendorId: id, kind: "address", id: null, changes: { pinCode: "1" } })).toMatchObject({ ok: false, field: "pinCode" });
  });

  it("the view-only detail hides account numbers and the bank history", async () => {
    const id = await vendorId(FULL.$Name);
    h.me = { ...admin, isAdmin: false };
    const res = await actions.viewVendorDetails(id);
    if (!res.ok) throw new Error(res.error);
    expect(res.detail.banks[0]!.accountNo).toBe("••••");
    expect(res.detail.row.accountNoHidden).toBe(true);
    expect(res.detail.bankHistory).toEqual([]);
    const masked = await queries.listVendorMasterRows({ maskBank: true });
    expect(masked.find((r) => r.id === id)!.accountNo).toBe("••••");
  });
});

describe("activate, delete, duplicates", () => {
  it("deactivates and activates", async () => {
    const id = await vendorId("Made Up Repeat Co");
    expect(await actions.setVendorsActive({ ids: [id], active: false })).toMatchObject({ ok: true, count: 1 });
    expect((await row("Made Up Repeat Co")).isActive).toBe(false);
    expect(await actions.setVendorsActive({ ids: [id], active: true })).toMatchObject({ ok: true, count: 1 });
  });

  it("deletes only vendors that no document or balance uses; a used one can only be deactivated", async () => {
    const used = await vendorId("Made Up Shared Gstin Co");
    const batch = await one<{ id: string }>(`insert into tally_import_batches (category, file_name, file_hash) values ('purchase-invoices', 'p.csv', 'h') returning id`);
    await pg.query(
      `insert into tally_documents (identity, document_type, document_no, document_no_key, document_date, financial_year, party_name, party_key, total_paise, import_batch_id, source_row, vendor_master_id)
       values ('i1', 'purchase-invoices', 'P-1', 'p1', '2026-12-01', '2026-27', 'Made Up Shared Gstin Co', 'madeupsharedgstinco', 100, $1, 2, $2)`,
      [batch.id, used],
    );
    expect(await actions.deleteVendors([used, await vendorId("Made Up Repeat Co")])).toMatchObject({ ok: false, error: expect.stringMatching(/can only be deactivated\. Nothing was deleted/) });
    expect(await n("vendor_masters", `name = 'Made Up Repeat Co'`)).toBe(1);
    const blank = await vendorId("Made Up Blank Gstin Co");
    expect(await actions.deleteVendors([blank])).toMatchObject({ ok: true, count: 1 });
    expect(await n("vendor_bank_account_events", `vendor_name = 'Made Up Blank Gstin Co' and action = 'removed' and vendor_master_id is null`)).toBe(1);
  });

  it("marks a group as not a duplicate, and undoes it", async () => {
    const ids = (await all<{ id: string }>(`select id from vendor_masters where upper(gstin) = '24AAAAA0000A1Z5' order by name`)).map((r) => r.id);
    expect(ids.length).toBeGreaterThanOrEqual(2);
    const res = await actions.markVendorNotDuplicate({ kind: "gstin", memberIds: ids });
    if (!res.ok) throw new Error(res.error);
    expect((await queries.listVendorDuplicateReviews()).map((r) => r.id)).toEqual([res.review.id]);
    expect(await actions.undoVendorNotDuplicate(res.review.id)).toEqual({ ok: true });
    expect(await queries.listVendorDuplicateReviews()).toEqual([]);
    expect(await actions.markVendorNotDuplicate({ kind: "name", memberIds: ids })).toMatchObject({ ok: false });
  });

  it("a GSTIN another vendor has is saved, with a warning naming them", async () => {
    const v = await row("Made Up Repeat Co");
    const res = await actions.saveVendorChanges({ id: v.id, changes: { gstin: "24AAAAA0000A1Z5" }, base: { gstin: v.gstin } });
    expect(res).toMatchObject({ ok: true, warnings: expect.arrayContaining([expect.stringMatching(/also on Made Up Steel Traders Pvt Ltd \(V00001\)/)]) });
  });
});
