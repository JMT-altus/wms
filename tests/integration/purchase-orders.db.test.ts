import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// REAL-POSTGRES tests (in-memory PGlite running migrations 0122 and 0127's own SQL — no new migration) of the Forms
// Purchase Orders section: Purchase Order files go through the REAL Tally Data Import actions (validate, start, import,
// finish), land in tally_documents as their own type, and show in the real pages and queries. Access goes through the
// real module-access resolver and the real `tally.import` permission over real grant rows. Only "who is signed in" is
// mocked. Invented data only; nothing here can reach a shared database.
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
vi.mock("@/lib/auth/current", () => ({
  getCurrentEmployee: async () => h.me,
  requireUser: async () => h.me,
  requireAdmin: async () => {
    if (!h.me?.isActive || !h.me.isAdmin) throw new Error("Forbidden");
    return h.me;
  },
}));

import * as schema from "@/db/schema";
import { createTestDb } from "./_pglite";
import type { TallyCategoryKey } from "@/lib/tally/categories";
import { suggestMapping } from "@/lib/tally/mapping";
import { chunkRows, planRows, type RawRow } from "@/lib/tally/plan";
import { readListParams, type SearchParams } from "@/lib/tally/list-params";

type Pg = Awaited<ReturnType<typeof createTestDb>>["pg"];
let pg: Pg;
let actions: typeof import("@/app/(forms-module)/forms/tally-import/actions");
let ledger: typeof import("@/lib/queries/tally-ledger");
let access: typeof import("@/lib/auth/forms-access");
let pages: {
  overview: (typeof import("@/app/(forms-module)/forms/page"))["default"];
  documents: (typeof import("@/app/(forms-module)/forms/documents/[type]/page"))["default"];
  document: (typeof import("@/app/(forms-module)/forms/documents/[type]/[id]/page"))["default"];
};
const E = { admin: "", staff: "", importer: "" };
let vendorOne = "";

const sp = (o: SearchParams = {}) => Promise.resolve(o);
const html = async (el: Promise<unknown>) => renderToStaticMarkup((await el) as React.ReactElement);
const signIn = (who: keyof typeof E, isAdmin: boolean) => (h.me = { id: E[who], email: `${who}@example.test`, name: who, isActive: true, isAdmin, departmentId: null });
const grantForms = (id: string, allowed = true) => pg.query(`insert into module_access_grants (module_id, subject_type, subject_id, allowed) values ('forms', 'employee', $1, $2)`, [id, allowed]);
const outcome = async (p: Promise<unknown>) => {
  try {
    await p;
    return "opens";
  } catch (err) {
    const e = err as { digest?: string; message?: string };
    if (e.digest?.startsWith("NEXT_REDIRECT")) return e.digest.split(";")[2];
    if (e.digest?.startsWith("NEXT_HTTP_ERROR_FALLBACK")) return "not found";
    return e.message;
  }
};
const viewer = () => access.requireFormsViewer();
const list = (type: "purchase-orders" | "purchase-invoices" | "sales-orders", q: SearchParams = {}) => viewer().then((v) => ledger.listDocuments(v, type, readListParams(q, ledger.DOCUMENT_SORTS, { sort: "documentNo", dir: "asc" })));
const rows = (...r: string[][]): RawRow[] => r.map((cells, i) => ({ rowNo: i + 2, cells }));

// TallyPrime's Purchase Order columns; the mapping below is what the import screen suggests for them.
const PO_HEADERS = ["Voucher Date", "Voucher Type Name", "Voucher Number", "Ledger Name", "GSTIN/UIN", "Order No(s)", "Item Name", "Billed Quantity", "Item Rate", "Item Amount", "Item Allocations - Order Due on", "Ledger Amount", "Taxable Value", "Tax Amount", "Voucher Narration"];
const po = (no: string, date: string, party: string, total: string, item: string, qty: string, rate: string, amount: string, ref = "QTN-77", gstin = "") => [date, "Purchase Order", no, party, gstin, ref, item, qty, rate, amount, "30-Apr-25", total, "1200", "216", "Urgent - site work"];
const PO_FILE = rows(
  po("PO/24-25/001", "2-Apr-25", "Vendor One", "1416", "Gear Motor", "10", "100", "1000", "QTN-77", "27AAAAA0000A1Z5"),
  po("PO/24-25/001", "2-Apr-25", "Vendor One", "1416", "Bearing 6204", "20", "10", "200", "QTN-77", "27AAAAA0000A1Z5"),
  po("PO/24-25/002", "5-Apr-25", "Unknown Supplier Pvt Ltd", "1416", "Gear Motor", "12", "100", "1200", ""),
  po("PO/24-25/002", "5-Apr-25", "Unknown Supplier Pvt Ltd", "1416", "Gear Motor", "12", "100", "1200", ""), // an exact repeat
  po("PO/24-25/003", "31-Feb-25", "Vendor One", "1416", "Gear Motor", "1", "100", "100"), // no such date
);
const PO_MAPPING = suggestMapping("purchase-orders", PO_HEADERS, PO_FILE.map((r) => r.cells));

let seq = 0;
const hash = () => String(++seq).padStart(64, "0");
async function start(category: TallyCategoryKey, data: RawRow[], mapping: Record<string, number>, headers: string[]) {
  return actions.startTallyImport({ category, fileName: `${category}-${seq + 1}.xlsx`, fileHash: hash(), sheetName: "S", headers, sample: data.slice(0, 20), mapping, totalRows: data.length, asOfDate: null, direction: null, includeAttention: true, confirm: true });
}
async function run(category: TallyCategoryKey, data: RawRow[], mapping: Record<string, number>, headers: string[]) {
  const started = await start(category, data, mapping, headers);
  if (!started.ok) throw new Error(`start refused: ${started.error}`);
  const plan = planRows(category, data, mapping, { today: "2026-12-09", asOfDate: null, direction: null });
  for (const c of chunkRows(data.filter((r) => !started.doneRowNos.includes(r.rowNo)), plan.rows)) {
    const res = await actions.importTallyChunk({ batchId: started.batchId, rows: c });
    if (!res.ok) throw new Error(`chunk refused: ${res.error}`);
  }
  const done = await actions.finishTallyImport(started.batchId);
  if (!done.ok) throw new Error("finish refused");
  return done.batch.id;
}
const rowStatuses = async (batchId: string) =>
  (await pg.query<{ row_no: number; status: string; reason: string | null }>(`select row_no, status, reason from tally_import_rows where batch_id = $1 order by row_no`, [batchId])).rows;
const poRows = async () =>
  (await pg.query<Record<string, unknown>>(`select document_no, document_type, document_date::text, financial_year, party_name, party_gstin, vendor_master_id, customer_master_id, total_paise::int, taxable_paise::int, tax_paise::int, adjustment_type, reference_no, payment_mode, ref_document_no, due_date::text, narration, lines from tally_documents where document_type = 'purchase-orders' order by document_no, financial_year`)).rows;
const counts = async () =>
  (await pg.query<{ docs: number; po: number; out: number; vendors: number; customers: number }>(
    `select (select count(*)::int from tally_documents) docs, (select count(*)::int from tally_documents where document_type = 'purchase-orders') po, (select count(*)::int from tally_outstanding_lines) out, (select count(*)::int from vendor_masters) vendors, (select count(*)::int from customer_masters) customers`,
  )).rows[0]!;

beforeAll(async () => {
  const made = await createTestDb({
    employees: schema.employees,
    customerMasters: schema.customerMasters,
    departments: schema.departments,
    employeeDepartments: schema.employeeDepartments,
    fieldPermissionGrants: schema.fieldPermissionGrants,
    collectionMasterImports: schema.collectionMasterImports,
    collectionMasterCompanies: schema.collectionMasterCompanies,
    products: schema.products,
    lookupItems: schema.lookupItems,
    productSkus: schema.productSkus,
  });
  pg = made.pg;
  h.db = made.db;
  await pg.exec("create sequence if not exists customer_masters_code_seq start 1");
  await pg.exec(readFileSync(resolve(__dirname, "../../db/migrations/0122_tally_import.sql"), "utf8"));
  await pg.exec(readFileSync(resolve(__dirname, "../../db/migrations/0127_sales_order_details.sql"), "utf8"));
  const emp = async (name: string, isAdmin: boolean) => (await pg.query<{ id: string }>(`insert into employees (name, email, role, is_admin) values ($1, $2, 'both', $3) returning id`, [name, `${name}@example.test`, isAdmin])).rows[0]!.id;
  E.admin = await emp("admin", true);
  E.staff = await emp("staff", false);
  E.importer = await emp("importer", false);
  // The import permission is sensitive: granted per person in Field Permissions, never implied by Forms or admin.
  for (const id of [E.admin, E.importer]) await pg.query(`insert into field_permission_grants (field_key, subject_type, subject_id, allowed) values ('tally.import', 'employee', $1, true)`, [id]);
  await grantForms(E.importer);
  await pg.query(`insert into customer_masters (name, gstin) values ('Alpha Traders', '27ABCDE1234F1Z5')`);
  actions = await import("@/app/(forms-module)/forms/tally-import/actions");
  ledger = await import("@/lib/queries/tally-ledger");
  access = await import("@/lib/auth/forms-access");
  pages = {
    overview: (await import("@/app/(forms-module)/forms/page")).default,
    documents: (await import("@/app/(forms-module)/forms/documents/[type]/page")).default,
    document: (await import("@/app/(forms-module)/forms/documents/[type]/[id]/page")).default,
  };
  signIn("admin", true);
  await run("vendor-master", rows(["Vendor One", "27AAAAA0000A1Z5", "Maharashtra"]), { name: 0, gstin: 1, state: 2 }, ["Name", "GSTIN", "State"]);
  vendorOne = (await pg.query<{ id: string }>(`select id from vendor_masters where name = 'Vendor One'`)).rows[0]!.id;
}, 180_000);
beforeEach(() => {
  signIn("admin", true);
});
afterAll(async () => {
  await pg?.close();
});

describe("before any Purchase Order is imported", () => {
  it("the overview has a Purchase Orders tile beside Purchase Invoices, counting zero, opening its own section", async () => {
    const out = await html(pages.overview());
    const tile = out.match(/<a[^>]*href="\/forms\/documents\/purchase-orders"[^>]*>[\s\S]*?<\/a>/)?.[0] ?? "";
    expect(tile).toContain("Purchase Orders");
    expect(tile).toContain("Orders placed with vendors, from Tally");
    expect(tile).toContain("0 documents");
    expect(out.indexOf('href="/forms/documents/purchase-orders"')).toBeLessThan(out.indexOf('href="/forms/documents/purchase-invoices"'));
    expect(out.indexOf('href="/forms/documents/sales-invoices"')).toBeLessThan(out.indexOf('href="/forms/documents/purchase-orders"'));
  });

  it("the section says it is empty and points an importer at Tally Data Import", async () => {
    const out = await html(pages.documents({ params: Promise.resolve({ type: "purchase-orders" }), searchParams: sp() }));
    expect(out).toContain("No purchase orders yet.");
    expect(out).toContain("Open Tally Data Import");
    expect(out).toContain("each document links to its vendor");
  });
});

describe("importing a Purchase Order file through the real actions", () => {
  let batchId = "";

  it("validation previews every row and writes nothing", async () => {
    expect(PO_MAPPING).toMatchObject({ documentNo: 2, documentDate: 0, partyName: 3, amount: 11, referenceNo: 5, adjustmentType: 1, itemName: 6, dueDate: 10 });
    const before = await counts();
    const res = await actions.checkTallyChunk({ category: "purchase-orders", mapping: PO_MAPPING, rows: PO_FILE, asOfDate: null, direction: null });
    if (!res.ok) throw new Error(res.error);
    expect(res.rows.map((r) => r.state)).toEqual(["valid", "valid", "attention", "duplicate", "invalid"]);
    expect(res.rows[2]!.messages.join(" ")).toMatch(/"Unknown Supplier Pvt Ltd" isn't in the Vendor Master; it will be stored unlinked/);
    expect(res.rows[3]!.messages.join(" ")).toMatch(/Repeats row 4/);
    expect(res.rows[4]!.messages.join(" ")).toMatch(/can't be read/);
    expect(await counts()).toEqual(before);
  });

  it("imports the valid orders whole — Tally's values as written, linked to the Vendor Master — and accounts for every row", async () => {
    batchId = await run("purchase-orders", PO_FILE, PO_MAPPING, PO_HEADERS);
    expect(await rowStatuses(batchId)).toEqual([
      { row_no: 2, status: "imported", reason: null },
      { row_no: 3, status: "imported", reason: null },
      { row_no: 4, status: "imported", reason: null },
      { row_no: 5, status: "skipped", reason: expect.stringMatching(/Repeats row 4/) },
      { row_no: 6, status: "rejected", reason: expect.stringMatching(/can't be read/) },
    ]);
    expect(await poRows()).toEqual([
      {
        document_no: "PO/24-25/001", document_type: "purchase-orders", document_date: "2025-04-02", financial_year: "2025-26",
        party_name: "Vendor One", party_gstin: "27AAAAA0000A1Z5", vendor_master_id: vendorOne, customer_master_id: null,
        total_paise: 141600, taxable_paise: 120000, tax_paise: 21600, adjustment_type: "Purchase Order", reference_no: "QTN-77",
        payment_mode: null, ref_document_no: null, due_date: "2025-04-30", narration: "Urgent - site work",
        lines: [
          { item: "Gear Motor", quantity: 10, ratePaise: 10000, amountPaise: 100000 },
          { item: "Bearing 6204", quantity: 20, ratePaise: 1000, amountPaise: 20000 },
        ],
      },
      {
        document_no: "PO/24-25/002", document_type: "purchase-orders", document_date: "2025-04-05", financial_year: "2025-26",
        party_name: "Unknown Supplier Pvt Ltd", party_gstin: null, vendor_master_id: null, customer_master_id: null,
        total_paise: 141600, taxable_paise: 120000, tax_paise: 21600, adjustment_type: "Purchase Order", reference_no: null,
        payment_mode: null, ref_document_no: null, due_date: "2025-04-30", narration: "Urgent - site work",
        lines: [{ item: "Gear Motor", quantity: 12, ratePaise: 10000, amountPaise: 120000 }],
      },
    ]);
    // An order is not a bill, a payment or a balance; the masters are not changed.
    expect(await counts()).toEqual({ docs: 2, po: 2, out: 0, vendors: 1, customers: 1 });
  });

  it("the same file again creates nothing; a changed order is refused and the stored one is kept; the next year's PO/001 is a new order", async () => {
    const again = await run("purchase-orders", PO_FILE, PO_MAPPING, PO_HEADERS);
    expect((await rowStatuses(again)).map((r) => r.status)).toEqual(["skipped", "skipped", "skipped", "skipped", "rejected"]);
    expect((await rowStatuses(again))[0]!.reason).toMatch(/Already imported; skipped\./);
    const changed = await run("purchase-orders", rows(po("PO/24-25/001", "2-Apr-25", "Vendor One", "9999", "Gear Motor", "10", "100", "1000")), PO_MAPPING, PO_HEADERS);
    expect(await rowStatuses(changed)).toEqual([{ row_no: 2, status: "rejected", reason: expect.stringMatching(/Already imported with different details .* never overwritten/) }]);
    expect((await poRows()).find((r) => r.document_no === "PO/24-25/001")!.total_paise).toBe(141600);
    expect((await counts()).po).toBe(2);
    await run("purchase-orders", rows(po("PO/24-25/001", "2-Apr-26", "Vendor One", "500", "Gear Motor", "5", "100", "500")), PO_MAPPING, PO_HEADERS);
    expect((await poRows()).filter((r) => r.document_no === "PO/24-25/001").map((r) => r.financial_year)).toEqual(["2025-26", "2026-27"]);
    expect((await counts()).po).toBe(3);
  });

  it("a Purchase Invoice with the same number is a different document in a different ledger", async () => {
    await run("purchase-invoices", rows(["PO/24-25/001", "2-Apr-25", "Vendor One", "1416"]), { documentNo: 0, documentDate: 1, partyName: 2, amount: 3 }, ["Voucher No.", "Date", "Party", "Amount"]);
    expect((await counts()).po).toBe(3);
    expect((await list("purchase-invoices")).rows.map((r) => `${r.documentType}:${r.documentNo}`)).toEqual(["purchase-invoices:PO/24-25/001"]);
    expect(new Set((await list("purchase-orders")).rows.map((r) => r.documentType))).toEqual(new Set(["purchase-orders"]));
  });
});

describe("the Purchase Orders section shows what was imported", () => {
  it("the ledger lists only Purchase Orders, with the count and the vendor", async () => {
    const page = await list("purchase-orders");
    expect(page.total).toBe(3);
    expect(page.rows.map((r) => `${r.documentNo} ${r.financialYear}`).sort()).toEqual(["PO/24-25/001 2025-26", "PO/24-25/001 2026-27", "PO/24-25/002 2025-26"]);
    const out = await html(pages.documents({ params: Promise.resolve({ type: "purchase-orders" }), searchParams: sp() }));
    expect(out).toContain("Purchase Orders");
    expect(out).toContain("PO/24-25/002");
    expect(out).toContain("Unknown Supplier Pvt Ltd");
    expect(out).toContain("unlinked");
    expect(out).toContain("Order value");
    expect(out).toContain(`/forms/vendor-master/${vendorOne}`);
    expect(await html(pages.documents({ params: Promise.resolve({ type: "purchase-invoices" }), searchParams: sp() }))).not.toContain("PO/24-25/002");
  });

  it("an order's page shows its whole record; it can't be opened as a purchase invoice", async () => {
    const v = await viewer();
    const id = (await list("purchase-orders", { q: "PO/24-25/001", fy: "2025-26" })).rows[0]!.id;
    const out = await html(pages.document({ params: Promise.resolve({ type: "purchase-orders", id }) }));
    for (const text of ["PO/24-25/001", "Purchase Orders", "Voucher type", "Purchase Order", "Order / supplier reference", "QTN-77", "Gear Motor", "Bearing 6204", "Urgent - site work", "(Vendor Master)"]) expect(out, text).toContain(text);
    expect(await ledger.getDocument(v, "purchase-invoices", id)).toBeNull();
    expect(await outcome(pages.document({ params: Promise.resolve({ type: "purchase-invoices", id }) }))).toBe("not found");
    expect((await ledger.getDocument(v, "purchase-orders", id))?.party).toMatchObject({ kind: "vendor", id: vendorOne });
  });

  it("the overview tile and the vendor count them", async () => {
    const tile = (await html(pages.overview())).match(/<a[^>]*href="\/forms\/documents\/purchase-orders"[^>]*>[\s\S]*?<\/a>/)?.[0] ?? "";
    expect(tile).toContain("3 documents");
    const vendor = (await ledger.getVendor(await viewer(), vendorOne))!;
    expect(Object.fromEntries(vendor.documents.map((d) => [d.type, d.n]))).toEqual({ "purchase-orders": 2, "purchase-invoices": 1 });
  });
});

describe("access, through the real resolver and real grant rows", () => {
  const poFile = () => rows(po("PO/24-25/050", "9-Apr-25", "Vendor One", "1416", "Gear Motor", "1", "100", "100"));

  it("without Forms, a member of staff is turned away from the section and the overview", async () => {
    signIn("staff", false);
    expect(await outcome(pages.documents({ params: Promise.resolve({ type: "purchase-orders" }), searchParams: sp() }))).toBe("/hub?denied=forms");
    expect(await outcome(pages.overview())).toBe("/hub?denied=forms");
  });

  it("Forms alone shows the orders but no way to import, and the server refuses to validate or import", async () => {
    await grantForms(E.staff);
    signIn("staff", false);
    const out = await html(pages.documents({ params: Promise.resolve({ type: "purchase-orders" }), searchParams: sp() }));
    expect(out).toContain("PO/24-25/002");
    expect(out).not.toContain("Open Tally Data Import");
    const before = await counts();
    await expect(actions.checkTallyChunk({ category: "purchase-orders", mapping: PO_MAPPING, rows: poFile(), asOfDate: null, direction: null })).rejects.toThrow("Forbidden");
    await expect(start("purchase-orders", poFile(), PO_MAPPING, PO_HEADERS)).rejects.toThrow("Forbidden");
    expect(await counts()).toEqual(before);
    expect(await pg.query(`select count(*)::int n from tally_import_batches where created_by_id = $1`, [E.staff])).toMatchObject({ rows: [{ n: 0 }] });
  });

  it("someone who is not an admin, with Forms and the import permission, imports Purchase Orders", async () => {
    signIn("importer", false);
    await run("purchase-orders", poFile(), PO_MAPPING, PO_HEADERS);
    expect((await poRows()).map((r) => r.document_no)).toContain("PO/24-25/050");
  });

  it("an admin denied Forms loses the section and the import, grant or no grant", async () => {
    await grantForms(E.admin, false);
    expect(await outcome(pages.documents({ params: Promise.resolve({ type: "purchase-orders" }), searchParams: sp() }))).toBe("/hub?denied=forms");
    await expect(start("purchase-orders", poFile(), PO_MAPPING, PO_HEADERS)).rejects.toThrow("Forbidden");
    await pg.query(`delete from module_access_grants where subject_id = $1`, [E.admin]);
  });
});
