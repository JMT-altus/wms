import { describe, expect, it } from "vitest";

// The bulk import's pure rules — heading check, row cleaning, the preview plan and "Fill blank fields only" — with
// invented values and no database.
import { CLIENT_BULK_COLUMNS, type ClientBulkOptions, type SheetRow } from "@/lib/forms/client-bulk-columns";
import { checkHeadings, cleanRow, columnLetter, outcomeWithoutServer, planImport } from "@/lib/forms/client-import-plan";
import { fillAddress, fillBank, fillContact, fillCustomer, pickPrimary, type FillCustomer } from "@/lib/forms/client-import-fill";
import { ClientKycSchema } from "@/lib/validators/client-kyc";
import { companyKey, gstinKey } from "@/lib/masters/customer-keys";

const options = new Proxy({}, { get: () => [] }) as unknown as ClientBulkOptions;
const LABELS = CLIENT_BULK_COLUMNS.map((c) => c.label);

describe("checkHeadings", () => {
  it("accepts the 52 template headings, ignoring case, spaces, Company's * and trailing blank headings", () => {
    expect(LABELS).toHaveLength(52);
    expect(checkHeadings(LABELS)).toEqual([]);
    expect(checkHeadings(["Company *", ...LABELS.slice(1).map((l) => `  ${l.toUpperCase()} `), "", " "])).toEqual([]);
  });

  it("names every wrong, missing or extra column", () => {
    const swapped = [...LABELS];
    [swapped[1], swapped[2]] = [swapped[2]!, swapped[1]!];
    expect(checkHeadings(swapped)).toEqual([
      'Column B (2) should be "GSTIN" — found "Reference".',
      'Column C (3) should be "Reference" — found "GSTIN".',
    ]);
    expect(checkHeadings(LABELS.slice(0, 50))).toEqual([
      'Column AY (51) should be "Focused View" — it is missing.',
      'Column AZ (52) should be "Status" — it is missing.',
    ]);
    expect(checkHeadings([...LABELS, "Remarks"])).toEqual(['Column BA (53): "Remarks" is not a template column.']);
  });

  it("letters columns the way Excel does", () => {
    expect([1, 26, 27, 52, 53, 702, 703].map(columnLetter)).toEqual(["A", "Z", "AA", "AZ", "BA", "ZZ", "AAA"]);
  });
});

describe("cleanRow", () => {
  it("only a missing Company blocks a row", () => {
    expect(cleanRow({ gstin: "24AAAAA0000A1Z5" }, options).blocked).toBe("Company is required.");
    expect(cleanRow({ name: "x".repeat(201) }, options).blocked).toMatch(/200 characters/);
    expect(cleanRow({ name: "Made Up Co", gstin: "junk", panNo: "junk", creditDays: "lots" }, options).blocked).toBeNull();
  });

  it("tidies codes: GSTIN and PAN lose spaces and go to capitals; a spaced pin code is joined up", () => {
    const { values, cleared } = cleanRow(
      { name: "Made Up Co", gstin: " 24 aaaaa0000a1z5 ", panNo: "aaaaa 0000a", addressPinCode: "395 001" },
      options,
    );
    expect(cleared).toEqual([]);
    expect(values).toEqual({ name: "Made Up Co", gstin: "24AAAAA0000A1Z5", panNo: "AAAAA0000A", addressPinCode: "395001" });
  });

  it("checks the full GSTIN pattern, not just its length", () => {
    // 15 characters, but the 14th must be Z.
    const { cleared } = cleanRow({ name: "Made Up Co", gstin: "24AAAAA0000A1X5" }, options);
    expect(cleared.map((c) => c.key)).toEqual(["gstin"]);
  });

  it("keeps 0 credit days, and refuses an amount the database cannot hold", () => {
    expect(cleanRow({ name: "Made Up Co", creditDays: "0" }, options).values.creditDays).toBe("0");
    expect(cleanRow({ name: "Made Up Co", creditLimit: "9999999999999" }, options).cleared[0]!.reason).toMatch(/too large/);
  });

  it("drops only the bad values of a list cell", () => {
    const opts = { ...options, products: ["Made Up Pipe"] } as ClientBulkOptions;
    const { values, cleared } = cleanRow({ name: "Made Up Co", products: "made up pipe, Imaginary Rod" }, opts);
    expect(values.products).toBe("made up pipe");
    expect(cleared).toEqual([expect.objectContaining({ key: "products", value: "Imaginary Rod" })]);
  });
});

describe("planImport", () => {
  const rows: { rowNo: number; row: SheetRow }[] = [
    { rowNo: 2, row: { name: "Made Up Alpha", gstin: "24AAAAA0000A1Z5" } },
    { rowNo: 3, row: { name: "Made Up Beta", gstin: "24aaaaa0000a1z5" } },
    { rowNo: 4, row: { name: "Made Up Gamma", gstin: "27BBBBB0000B1Z5" } },
    { rowNo: 5, row: { name: "Made Up Delta" } },
    { rowNo: 6, row: { name: "made up alpha." } },
    { rowNo: 7, row: { gstin: "27BBBBB0000B1Z5" } },
    { rowNo: 8, row: {} },
  ];

  it("counts new, repeated, blocked, missing and shared GSTINs — a GSTIN shared with another saved customer included", () => {
    const plan = planImport(rows, options, [], [{ gstin: "27BBBBB0000B1Z5", id: "saved-1", name: "Made Up Saved Gamma Twin" }]);
    expect(plan.counts).toEqual({
      total: 6, new: 4, existing: 0, held: 0, repeats: 1, blocked: 1, missingGstin: 1,
      duplicateGstinGroups: 2, duplicateGstinRows: 3, invalidValues: 0, invalidRows: 0,
    });
    expect(plan.gstinGroups).toEqual([
      { gstin: "24AAAAA0000A1Z5", rows: [{ rowNo: 2, name: "Made Up Alpha" }, { rowNo: 3, name: "Made Up Beta" }], existing: [] },
      { gstin: "27BBBBB0000B1Z5", rows: [{ rowNo: 4, name: "Made Up Gamma" }], existing: [{ id: "saved-1", name: "Made Up Saved Gamma Twin" }] },
    ]);
    expect(outcomeWithoutServer(plan.rows[4]!)).toEqual({ rowNo: 6, company: "made up alpha.", status: "skipped", reason: "Same company as row 2 of this file." });
    expect(outcomeWithoutServer(plan.rows[5]!)).toMatchObject({ rowNo: 7, status: "failed", reason: "Company is required." });
  });

  it("a row's own saved GSTIN is not a duplicate; a saved draft holds the row; a complete record wins over a draft", () => {
    const plan = planImport(
      [{ rowNo: 2, row: { name: "Made Up Alpha", gstin: "24AAAAA0000A1Z5" } }, { rowNo: 3, row: { name: "Made Up Held" } }],
      options,
      [
        { key: "madeupalpha", id: "a-draft", name: "Made Up Alpha (old draft)", stage: "draft" },
        { key: "madeupalpha", id: "a", name: "Made Up Alpha", stage: "complete" },
        { key: "madeupheld", id: "h", name: "Made Up Held", stage: "recycled" },
      ],
      [{ gstin: "24AAAAA0000A1Z5", id: "a", name: "Made Up Alpha" }],
    );
    expect(plan.rows.map((r) => [r.action, r.match?.id])).toEqual([["existing", "a"], ["held", "h"]]);
    expect(plan.counts.duplicateGstinGroups).toBe(0);
  });
});

describe("matching keys", () => {
  it("company names match as they always have: case, spaces and punctuation ignored", () => {
    expect(companyKey("ABC Engineering Pvt. Ltd.")).toBe(companyKey("abc engineering pvt ltd"));
    expect(companyKey("ABC Engineering Pvt Ltd")).not.toBe(companyKey("ABC Engineering Private Limited"));
    expect(companyKey(" — ")).toBe("—");
    expect(gstinKey(" 24 aaaaa0000a1z5 ")).toBe("24AAAAA0000A1Z5");
    expect(gstinKey("  ")).toBeNull();
  });
});

describe("Fill blank fields only", () => {
  const blankCustomer: FillCustomer = {
    salesRepId: null, volumeClass: null, exportClient: null, referenceBy: null, customerTypes: [], industryTypes: [], tags: ["Kept"],
    gstin: null, state: "Gujarat", website: "", gstRegistrationType: null, panNo: null, tinNumber: null, msmeUdyamNo: null, iecNumber: null,
    currency: null, country: null, creditLimit: null, creditPeriodDays: 0, paymentTerms: null, freightCharges: null, transporter: null,
    quantityDeviation: null, otherReferences: null, notes: null, city: null,
  };
  const values = ClientKycSchema.parse({
    name: "Made Up Co", gstin: "24AAAAA0000A1Z5", state: "Maharashtra", website: "example.test", creditDays: 45, creditLimit: 1000,
    tags: ["New"], customerTypes: ["OEM"], tcsApplicable: "Yes",
    addresses: [{ addressType: "billing", city: "Surat" }],
  });

  it("fills blanks only: a value, a 0 and a non-empty list stay; Yes/No fields are not even considered", () => {
    const { patch, filled } = fillCustomer(blankCustomer, values);
    expect(patch).toEqual({ gstin: "24AAAAA0000A1Z5", website: "example.test", creditLimit: "1000", customerTypes: ["OEM"], city: "Surat" });
    expect(filled).toEqual(["Customer Type", "GSTIN", "Website", "Credit Limit", "City"]);
    expect(Object.keys(patch)).not.toContain("tcsApplicable");
  });

  const contact = { firstName: "Ravi", lastName: null, contactNo: "9000000000", email: null, designationId: null, departmentId: null, notes: null };
  it("fills the primary contact only when it is the same person, or one of the names is blank", () => {
    expect(fillContact(contact, { ...contact, firstName: "ravi", email: "r@example.test", contactNo: "1" })).toEqual({
      kind: "update", patch: { email: "r@example.test" }, filled: ["Contact Email"],
    });
    expect(fillContact({ ...contact, firstName: null }, { ...contact, firstName: "Asha", email: "a@example.test" })).toMatchObject({ kind: "update" });
    expect(fillContact(contact, { ...contact, firstName: "Asha", email: "a@example.test" })).toEqual({ kind: "different", note: "Contact kept: Ravi is not Asha." });
    expect(fillContact(null, contact)).toEqual({ kind: "insert" });
    expect(fillContact(contact, undefined)).toEqual({ kind: "none" });
  });

  it("fills an address only when it is the same one, and a bank account only when the number matches", () => {
    const address = { addressType: "billing", line1: "1 Test Road", city: null, state: null, country: null, pinCode: null, email: null };
    expect(fillAddress(address, { ...address, pinCode: "395001" })).toMatchObject({ kind: "update", filled: ["Pin Code"] });
    expect(fillAddress(address, { ...address, line1: "9 Other Lane", pinCode: "395001" })).toMatchObject({ kind: "different" });
    expect(fillAddress(address, { ...address, addressType: "delivery", pinCode: "395001" })).toMatchObject({ kind: "different" });
    const bank = { accountName: null, bankName: null, accountNo: "0001 1122", ifscSwift: null, branch: null, accountType: null };
    expect(fillBank(bank, { ...bank, accountNo: "00011122", bankName: "Test Bank" })).toMatchObject({ kind: "update", filled: ["Bank Name"] });
    expect(fillBank(bank, { ...bank, accountNo: "999", bankName: "Test Bank" })).toMatchObject({ kind: "different" });
  });

  it("the primary record is the one marked primary, else the oldest", () => {
    const a = { id: "a", isPrimary: false, createdAt: new Date("2026-02-01"), sortOrder: 0 };
    const b = { id: "b", isPrimary: false, createdAt: new Date("2026-01-01"), sortOrder: 1 };
    const c = { id: "c", isPrimary: false, createdAt: new Date("2026-01-01"), sortOrder: 0 };
    expect(pickPrimary([a, b, c])!.id).toBe("c");
    expect(pickPrimary([a, { ...b, isPrimary: true }])!.id).toBe("b");
    expect(pickPrimary([])).toBeNull();
  });
});
