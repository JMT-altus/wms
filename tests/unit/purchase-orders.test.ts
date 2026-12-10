import { describe, expect, it } from "vitest";

// Purchase Orders as a Tally import category and a Forms section: what the category understands, where the section
// sits, how a Tally Purchase Order export maps itself, and how rows become orders (lines, repeats, bad rows, identity).
// Pure: no database. The import, the pages and access are proved on a real database in
// tests/integration/purchase-orders.db.test.ts.
import { TALLY_CATEGORIES, TALLY_CATEGORY_KEYS, requiredFields } from "@/lib/tally/categories";
import { DOCUMENT_SECTIONS, TALLY_DOCUMENT_TYPES, isDocumentType, recordHref, sectionForCategory } from "@/lib/tally/sections";
import { checkMapping, mappingIsUsable, suggestMapping } from "@/lib/tally/mapping";
import { documentIdentity, planRows, type RawRow } from "@/lib/tally/plan";

const today = "2026-12-09";
const rows = (...r: string[][]): RawRow[] => r.map((cells, i) => ({ rowNo: i + 2, cells }));

describe("the category and the section", () => {
  it("is a vendor-side document category of its own: no reference to another ledger, the four voucher basics required", () => {
    const def = TALLY_CATEGORIES["purchase-orders"];
    expect(def).toMatchObject({ key: "purchase-orders", label: "Purchase Orders", kind: "document", party: "vendor", destination: "Tally ledger (Purchase Orders)" });
    expect(def.refersTo).toBeUndefined();
    expect(requiredFields("purchase-orders").map((f) => f.key).sort()).toEqual(["amount", "documentDate", "documentNo", "partyName"]);
    expect(def.fields.map((f) => f.key)).toEqual(["documentNo", "documentDate", "partyName", "amount", "gstin", "taxableValue", "taxAmount", "adjustmentType", "referenceNo", "itemName", "quantity", "rate", "lineAmount", "dueDate", "narration"]);
    // Nothing a payment or a note carries.
    expect(def.fields.some((f) => ["paymentMode", "refDocumentNo"].includes(f.key))).toBe(false);
  });

  it("sits beside Purchase Invoices in the import list and the Forms sections, and opens its own ledger", () => {
    expect(TALLY_CATEGORY_KEYS.indexOf("purchase-orders")).toBe(TALLY_CATEGORY_KEYS.indexOf("purchase-invoices") - 1);
    expect(TALLY_DOCUMENT_TYPES.indexOf("purchase-orders")).toBe(TALLY_DOCUMENT_TYPES.indexOf("purchase-invoices") - 1);
    expect(isDocumentType("purchase-orders")).toBe(true);
    expect(DOCUMENT_SECTIONS["purchase-orders"]).toEqual({
      type: "purchase-orders",
      label: "Purchase Orders",
      hint: "Orders placed with vendors, from Tally",
      href: "/forms/documents/purchase-orders",
      party: "vendor",
      amountLabel: "Order value",
      refLabel: null,
      settlement: false,
    });
    expect(sectionForCategory("purchase-orders", null)).toEqual({ label: "Purchase Orders", href: "/forms/documents/purchase-orders" });
    expect(recordHref("tally_documents", "abc", { category: "purchase-orders", direction: null })).toBe("/forms/documents/purchase-orders/abc");
  });

  it("no other category refers to Purchase Orders, so nothing else changes how it links", () => {
    for (const k of TALLY_CATEGORY_KEYS) expect(TALLY_CATEGORIES[k].refersTo, k).not.toBe("purchase-orders");
  });
});

describe("mapping a Tally Purchase Order export", () => {
  it("TallyPrime's Purchase Order columns map themselves; the voucher number is the order number, Order No(s) the reference", () => {
    const headers = ["Voucher Date", "Voucher Type Name", "Voucher Number", "Ledger Name", "GSTIN/UIN", "Order No(s)", "Item Name", "Billed Quantity", "Item Rate", "Item Amount", "Item Allocations - Order Due on", "Ledger Amount", "Taxable Value", "Tax Amount", "Voucher Narration"];
    const sample = [["2-Apr-25", "Purchase Order", "PO/24-25/001", "Vendor One", "27AAAAA0000A1Z5", "QTN-77", "Gear Motor", "10", "100", "1000", "30-Apr-25", "1416", "1200", "216", "Urgent"]];
    const m = suggestMapping("purchase-orders", headers, sample);
    expect(m).toEqual({ documentDate: 0, adjustmentType: 1, documentNo: 2, partyName: 3, gstin: 4, referenceNo: 5, itemName: 6, quantity: 7, rate: 8, lineAmount: 9, dueDate: 10, amount: 11, taxableValue: 12, taxAmount: 13, narration: 14 });
    expect(mappingIsUsable(checkMapping("purchase-orders", m, headers, sample))).toBe(true);
  });

  it("a register-style export (Date, Particulars, Vch Type, Vch No., Value) maps too", () => {
    const headers = ["Date", "Particulars", "Vch Type", "Vch No.", "Value"];
    const sample = [["2-Apr-25", "Vendor One", "Purchase Order", "1", "1416.00"]];
    expect(suggestMapping("purchase-orders", headers, sample)).toEqual({ documentDate: 0, partyName: 1, adjustmentType: 2, documentNo: 3, amount: 4 });
  });

  it("without a number, date, vendor or value column the mapping is not usable", () => {
    const headers = ["Date", "Particulars", "Value"];
    const sample = [["2-Apr-25", "Vendor One", "1416"]];
    const m = suggestMapping("purchase-orders", headers, sample);
    expect(mappingIsUsable(checkMapping("purchase-orders", m, headers, sample))).toBe(false);
  });
});

describe("rows into orders", () => {
  const M = { documentNo: 0, documentDate: 1, partyName: 2, amount: 3, itemName: 4, quantity: 5, rate: 6, lineAmount: 7, referenceNo: 8, adjustmentType: 9, dueDate: 10, taxableValue: 11, taxAmount: 12, narration: 13 };
  const line = (no: string, item: string, qty: string, rate: string, amt: string, over: Partial<Record<"date" | "party" | "total", string>> = {}) => [no, over.date ?? "2-Apr-25", over.party ?? "Vendor One", over.total ?? "1416", item, qty, rate, amt, "QTN-77", "Purchase Order", "30-Apr-25", "1200", "216", "Urgent"];

  it("an order's item rows become one order with its lines, keeping Tally's values as written", () => {
    const plan = planRows("purchase-orders", rows(line("PO/001", "Gear Motor", "10", "100", "1000"), line("PO/001", "Bearing 6204", "20", "10", "200")), M, { today });
    expect(plan.rows.map((r) => r.state)).toEqual(["valid", "valid"]);
    expect(plan.records).toHaveLength(1);
    expect(plan.records[0]).toMatchObject({
      kind: "document",
      documentType: "purchase-orders",
      documentNo: "PO/001",
      documentDate: "2025-04-02",
      financialYear: "2025-26",
      partyName: "Vendor One",
      totalPaise: 141600,
      taxablePaise: 120000,
      taxPaise: 21600,
      referenceNo: "QTN-77",
      adjustmentType: "Purchase Order",
      dueDate: "2025-04-30",
      narration: "Urgent",
      paymentMode: null,
      refDocumentNo: null,
      lines: [
        { item: "Gear Motor", quantity: 10, ratePaise: 10000, amountPaise: 100000 },
        { item: "Bearing 6204", quantity: 20, ratePaise: 1000, amountPaise: 20000 },
      ],
    });
  });

  it("an exact repeat is a duplicate; the same number with another vendor or value is refused; a bad row says why", () => {
    const plan = planRows(
      "purchase-orders",
      rows(
        line("PO/001", "Gear Motor", "10", "100", "1000"),
        line("PO/001", "Gear Motor", "10", "100", "1000"),
        line("PO/001", "Gear Motor", "10", "100", "1000", { party: "Vendor Two" }),
        line("PO/002", "Gear Motor", "1", "100", "100", { date: "31-Feb-25" }),
        line("", "Gear Motor", "1", "100", "100"),
        line("PO/003", "Gear Motor", "1", "100", "100", { total: "0" }),
      ),
      M,
      { today },
    );
    expect(plan.rows.map((r) => r.state)).toEqual(["valid", "duplicate", "invalid", "invalid", "invalid", "invalid"]);
    expect(plan.rows[2]!.messages.join(" ")).toMatch(/Same document number as row 2 but different details/);
    expect(plan.rows[3]!.messages.join(" ")).toMatch(/can't be read/);
    expect(plan.rows[4]!.messages.join(" ")).toMatch(/document number is missing/);
    expect(plan.rows[5]!.messages.join(" ")).toMatch(/total is zero/);
    expect(plan.records).toHaveLength(1);
  });

  it("identity: type + financial year + the company's own PO number (Tally numbers POs itself), never another type's", () => {
    expect(documentIdentity("purchase-orders", "2025-26", "PO/001", "vendorone")).toBe(documentIdentity("purchase-orders", "2025-26", "po/001", "someoneelse"));
    expect(documentIdentity("purchase-orders", "2025-26", "PO/001", "vendorone")).not.toBe(documentIdentity("purchase-orders", "2026-27", "PO/001", "vendorone"));
    expect(documentIdentity("purchase-orders", "2025-26", "PO/001", "vendorone")).not.toBe(documentIdentity("purchase-invoices", "2025-26", "PO/001", "vendorone"));
    expect(documentIdentity("purchase-orders", "2025-26", "PO/001", "vendorone")).not.toBe(documentIdentity("sales-orders", "2025-26", "PO/001", "vendorone"));
    // Numbering restarts each year: the same number in the next year is another order.
    const plan = planRows("purchase-orders", rows(line("PO/001", "Gear Motor", "1", "100", "100"), line("PO/001", "Gear Motor", "1", "100", "100", { date: "2-Apr-26" })), M, { today });
    expect(plan.records.map((r) => (r as { financialYear: string }).financialYear)).toEqual(["2025-26", "2026-27"]);
  });
});
