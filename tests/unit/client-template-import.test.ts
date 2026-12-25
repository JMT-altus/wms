import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import { beforeAll, describe, expect, it } from "vitest";

// The Customer Master bulk-upload template, end to end, with invented data and NO database: the downloaded workbook is
// filled in, read back exactly the way Bulk Import → Upload file reads it (lib/forms/client-import-file.ts), then
// cleaned and planned the way the preview does (lib/forms/client-import-plan.ts). What the import then writes is
// tested against an in-memory database in tests/integration/client-bulk-import.db.test.ts.
import { buildClientTemplateWorkbook, TEMPLATE_SHEET_NAME } from "@/lib/forms/client-template-workbook";
import { CLIENT_BULK_COLUMNS, COLUMN_BY_KEY, type ClientBulkOptions } from "@/lib/forms/client-bulk-columns";
import { readWorkbook, templateRows } from "@/lib/forms/client-import-file";
import { checkHeadings, cleanRow, planImport } from "@/lib/forms/client-import-plan";

const options: ClientBulkOptions = {
  salesPeople: ["Mihir Veera"], products: ["Flat Bar 40"], customerTypes: ["OEM"], industryTypes: ["Automotive"], gstRegistrationTypes: ["Regular"],
  states: ["Gujarat"], countries: ["India"], currencies: ["USD"], paymentTerms: ["100% Advance"], freightCharges: ["To Pay"], transporters: ["VRL"],
  quantityDeviations: ["+/- 5%"], designations: ["Purchase Manager"], departments: ["Purchase"], contactTypes: [], addressTypes: [], grades: [], yesNo: [], activeStatus: [],
};

/** One invented client filling EVERY column of the template (numbers typed as numbers, the way Excel stores them). */
const FULL: Record<string, string | number> = {
  name: "Template Test Engineering Pvt Ltd", gstin: "24AAAAA0000A1Z5", reference: "Trade fair", salesRep: "Mihir Veera", grade: "B", tags: "Repeat, Priority",
  customerTypes: "OEM, Traders", industryTypes: "Automotive", products: "Flat Bar 40", panNo: "AAAAA0000A", msmeUdyamNo: "UDYAM-GJ-01-0000001",
  gstRegistrationType: "Regular", state: "Gujarat", tinNumber: "24000000000", testCertificateNeeded: "Yes", website: "example.test", tcsApplicable: "No",
  paymentTerms: "100% Advance", freightCharges: "To Pay", creditDays: 30, creditLimit: 500000, transporter: "VRL", quantityDeviation: "+/- 5%",
  otherReferences: "PO 123", notes: "Invented test row", exportClient: "Yes", iecNumber: "0000000000", currency: "USD", country: "India",
  contactType: "Purchase Contact", contactFirstName: "Ravi", contactLastName: "Test", contactNo: "9000000000", contactEmail: "ravi@example.test",
  contactDesignation: "Purchase Manager", contactDepartment: "Purchase", contactNotes: "After 4pm",
  addressType: "Billing Address", addressStreet: "1 Test Road", addressCity: "Surat", addressState: "Gujarat", addressCountry: "India", addressPinCode: "395001",
  addressEmail: "billing@example.test",
  bankAccountName: "Template Test Engineering", bankName: "Test Bank", bankAccountNo: "000111222333", bankIfscSwift: "TEST0000001", bankBranch: "Ring Road",
  bankAccountType: "Current", focusedView: "Yes", isActive: "Active",
};

/** Fill the downloaded template like a person would, then read it back like Upload file does. */
async function fillAndUpload(rows: Record<string, string | number>[], edit?: (ws: ExcelJS.Worksheet) => void) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load((await buildClientTemplateWorkbook(options)) as unknown as ExcelJS.Buffer);
  const ws = wb.getWorksheet(TEMPLATE_SHEET_NAME)!;
  const headings = (ws.getRow(1).values as string[]).slice(1);
  rows.forEach((row, r) => {
    for (const [key, value] of Object.entries(row)) {
      const label = COLUMN_BY_KEY.get(key)!.label;
      const c = headings.findIndex((x) => x === label || x === `${label} *`);
      expect(c, key).toBeGreaterThanOrEqual(0);
      ws.getCell(r + 2, c + 1).value = value;
    }
  });
  edit?.(ws);
  const file = new Uint8Array(await wb.xlsx.writeBuffer());
  const read = readWorkbook(XLSX, file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
  if ("error" in read) throw new Error(read.error);
  return { headings, read, mapped: templateRows(read) };
}

describe("the downloaded template, filled in and uploaded", () => {
  let upload: Awaited<ReturnType<typeof fillAndUpload>>;
  beforeAll(async () => {
    upload = await fillAndUpload([FULL, { name: "Only A Name Co" }]);
  });

  it("has exactly the 52 template headings, which the strict heading check accepts", () => {
    expect(upload.headings).toHaveLength(CLIENT_BULK_COLUMNS.length);
    expect(upload.headings).toHaveLength(52);
    expect(checkHeadings(upload.headings)).toEqual([]);
  });

  it("reads every column by position, with Excel's row numbers (the first customer is row 2)", () => {
    if (!upload.mapped.ok) throw new Error(upload.mapped.problems.join("; "));
    expect(upload.mapped.rows.map((r) => r.rowNo)).toEqual([2, 3]);
    const full = upload.mapped.rows[0]!.row;
    expect(Object.keys(full).sort()).toEqual(CLIENT_BULK_COLUMNS.map((c) => c.key).sort());
    // The template keeps Excel's General format, so the cell shows — and the
    // upload reads — "30", not "30." or "30.00".
    expect(full.creditDays).toBe("30");
    expect(full.contactEmail).toBe("ravi@example.test");
    expect(upload.mapped.rows[1]!.row).toEqual({ name: "Only A Name Co" });
  });

  it("a full row and a Company-only row both clean with nothing left blank", () => {
    if (!upload.mapped.ok) throw new Error("refused");
    for (const { row } of upload.mapped.rows) {
      const cleaned = cleanRow(row, options);
      expect(cleaned.blocked).toBeNull();
      expect(cleaned.cleared).toEqual([]);
    }
  });

  it("an unchanged template uploads nothing — it has no sample rows", async () => {
    const { mapped } = await fillAndUpload([]);
    expect(mapped).toEqual({ ok: true, rows: [] });
  });
});

describe("the preview, through the template", () => {
  it("a saved company, a repeat in the file and a value off a fixed list: only the bad value is left blank", async () => {
    const { mapped } = await fillAndUpload([
      { name: "Fresh Test Co" },
      { name: "already on record ltd." }, // case and punctuation blind, as before
      { name: "Fresh Test Co" },
      { name: "Bad Rep Test Co", salesRep: "Nobody Called This" },
    ]);
    if (!mapped.ok) throw new Error("refused");
    const plan = planImport(mapped.rows, options, [{ key: "alreadyonrecordltd", id: "x", name: "Already On Record Ltd", stage: "complete" }], []);
    expect(plan.rows.map((r) => [r.rowNo, r.action])).toEqual([
      [2, "new"],
      [3, "existing"],
      [4, "repeat"],
      [5, "new"],
    ]);
    expect(plan.rows[2]!.repeatOf).toBe(2);
    expect(plan.nameMatches).toEqual([
      { rowNo: 3, name: "already on record ltd.", match: { key: "alreadyonrecordltd", id: "x", name: "Already On Record Ltd", stage: "complete" } },
    ]);
    expect(plan.rows[3]!.cleared).toEqual([
      { key: "salesRep", label: "Sales Co-ordinator", value: "Nobody Called This", reason: "Nobody Called This — not in Sales Co-ordinator." },
    ]);
    expect(plan.rows[3]!.values).toEqual({ name: "Bad Rep Test Co" });
    expect(plan.counts).toMatchObject({ total: 4, new: 2, existing: 1, repeats: 1, blocked: 0, invalidValues: 1, invalidRows: 1 });
  });

  it("a file whose headings are not the template's is refused, naming the wrong columns", async () => {
    const { mapped } = await fillAndUpload([{ name: "Made Up Co" }], (ws) => {
      ws.getCell(1, 2).value = "GST Number"; // B: GSTIN renamed
      ws.getCell(1, 5).value = "Sales Co-ordinator"; // E: Grade replaced by a column from elsewhere
    });
    expect(mapped.ok).toBe(false);
    if (mapped.ok) return;
    expect(mapped.problems).toEqual([
      'Column B (2) should be "GSTIN" — found "GST Number".',
      'Column E (5) should be "Grade" — found "Sales Co-ordinator".',
    ]);
  });
});
