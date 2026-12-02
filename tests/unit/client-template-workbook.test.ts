import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import {
  COLUMN_GUIDE_SHEET_NAME,
  TEMPLATE_SHEET_NAME,
  buildClientTemplateWorkbook,
} from "@/lib/forms/client-template-workbook";
import {
  CLIENT_BULK_COLUMNS,
  STANDARD_COLUMN_KEYS,
  matchHeader,
  type ClientBulkOptions,
} from "@/lib/forms/client-bulk-columns";

const options: ClientBulkOptions = {
  salesPeople: ["Mihir Veera", "Anita Rao"],
  products: ["Flat Bar 40", "Round Rod 12"],
  customerTypes: ["End User", "Traders", "OEM"],
  industryTypes: ["Automotive", "Textile"],
  gstRegistrationTypes: ["Regular", "Composition"],
  states: ["Gujarat", "Maharashtra"],
  countries: ["India"],
  currencies: ["INR", "USD"],
  paymentTerms: ["100% Advance", "Against Delivery"],
  freightCharges: ["To Pay"],
  transporters: ["VRL"],
  quantityDeviations: ["+/- 5%"],
  designations: ["Purchase Manager", "Accountant"],
  departments: ["Purchase", "Accounts"],
  contactTypes: [],
  addressTypes: [],
  grades: [],
  yesNo: [],
  activeStatus: [],
};

/** Load a generated workbook back, the way Sheets or Excel would read it. */
async function build(): Promise<ExcelJS.Workbook> {
  const buffer = await buildClientTemplateWorkbook(options);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as unknown as ExcelJS.Buffer);
  return wb;
}

/** The validation on the first data cell of the column with this heading. */
function validationFor(wb: ExcelJS.Workbook, heading: string) {
  const ws = wb.getWorksheet(TEMPLATE_SHEET_NAME)!;
  const headers = ws.getRow(1).values as (string | undefined)[];
  const index = headers.findIndex((h) => h === heading);
  expect(index, `no column headed "${heading}"`).toBeGreaterThan(0);
  return ws.getCell(2, index).dataValidation as ExcelJS.DataValidation | undefined;
}

describe("buildClientTemplateWorkbook", () => {
  let wb: ExcelJS.Workbook;
  beforeAll(async () => {
    wb = await build();
  });

  it("puts the data sheet first, because an upload reads sheet one", () => {
    expect(wb.worksheets[0]!.name).toBe(TEMPLATE_SHEET_NAME);
  });

  it("writes every heading the import reads, in catalogue order, marking the required one", () => {
    const headers = (wb.getWorksheet(TEMPLATE_SHEET_NAME)!.getRow(1).values as (string | undefined)[]).slice(1);
    expect(headers).toEqual(CLIENT_BULK_COLUMNS.map((c) => (c.required ? `${c.label} *` : c.label)));
    expect(headers).toHaveLength(52);
    expect(headers.slice(0, 4)).toEqual(["Company *", "GSTIN", "Reference", "Sales Co-ordinator"]);
    expect(headers.slice(-2)).toEqual(["Focused View", "Status"]);
    expect(headers.filter((h) => h!.endsWith(" *"))).toEqual(["Company *"]);
  });

  it("is the whole catalogue, not the ten standard columns the Bulk Import sheet opens with", () => {
    const headers = (wb.getWorksheet(TEMPLATE_SHEET_NAME)!.getRow(1).values as string[]).slice(1);
    expect(STANDARD_COLUMN_KEYS).toHaveLength(10);
    expect(headers.length).toBeGreaterThan(STANDARD_COLUMN_KEYS.length);
    for (const block of ["Contact Type", "First Name", "Street Address", "Pin Code", "Account No", "IFSC / SWIFT", "Product Types", "PAN / IT No", "Credit Days"]) {
      expect(headers, block).toContain(block);
    }
  });

  it("every heading is one the upload recognises, as the column it heads — none the import would drop", () => {
    const headers = (wb.getWorksheet(TEMPLATE_SHEET_NAME)!.getRow(1).values as string[]).slice(1);
    expect(headers.map((h) => matchHeader(h)?.key)).toEqual(CLIENT_BULK_COLUMNS.map((c) => c.key));
    // Client Code and Created are the system's, not the importer's: not in the file.
    expect(headers).not.toContain("Client Code");
    expect(headers).not.toContain("Created");
  });

  it("carries the live lists on a hidden sheet", () => {
    const lists = wb.getWorksheet("_Lookups")!;
    expect(lists.state).toBe("hidden");
    const column = lists.getColumn(1).values as (string | undefined)[];
    expect(column[1]).toBe("Sales Co-ordinator");
    expect(column.slice(2)).toEqual(["Mihir Veera", "Anita Rao"]);
  });

  it("gives an option-backed column a dropdown over a range, not an inline list", () => {
    const v = validationFor(wb, "Sales Co-ordinator");
    expect(v?.type).toBe("list");
    expect(v?.allowBlank).toBe(true);
    // A range: an inline "A,B,C" formula silently loses the dropdown past 255
    // characters, which a real roster passes.
    expect(v?.formulae?.[0]).toMatch(/^_Lookups!\$[A-Z]+\$2:\$[A-Z]+\$3$/);
  });

  it("rejects an off-list value where the value must resolve to a row or an enum", () => {
    for (const heading of ["Sales Co-ordinator", "Grade", "Status", "Focused View"]) {
      expect(validationFor(wb, heading)?.showErrorMessage, heading).toBe(true);
    }
  });

  it("only suggests where the column is stored as free text or takes several values", () => {
    const wide = wb;
    for (const heading of [
      "State",
      "Payment Terms",
      "Currency",
      "Customer Type",
      "Product Types",
      "Export",
    ]) {
      const v = validationFor(wide, heading);
      // The dropdown is there…
      expect(v?.type, heading).toBe("list");
      expect(v?.formulae?.[0], heading).toMatch(/^_Lookups!/);
      // …but typing your own value is not blocked. Absent reads as false:
      // exceljs omits the attribute when it writes the XML default.
      expect(v?.showErrorMessage ?? false, heading).toBe(false);
    }
  });

  it("covers every row the import will accept", async () => {
    const ws = wb.getWorksheet(TEMPLATE_SHEET_NAME)!;
    const headers = ws.getRow(1).values as (string | undefined)[];
    const index = headers.findIndex((h) => h === "Grade");
    expect(ws.getCell(501, index).dataValidation?.type).toBe("list");
    expect(ws.getCell(502, index).dataValidation).toBeUndefined();
  });

  it("leaves a column with no options alone", () => {
    // GSTIN is free text with no master behind it — a dropdown would be a lie.
    expect(validationFor(wb, "GSTIN")).toBeUndefined();
  });

  it("has no sample rows — an unchanged template uploads nothing", () => {
    const ws = wb.getWorksheet(TEMPLATE_SHEET_NAME)!;
    for (let r = 2; r <= 501; r++) {
      const values = (ws.getRow(r).values as unknown[]).filter((v) => v !== undefined && v !== null && v !== "");
      expect(values, `row ${r}`).toEqual([]);
    }
  });

  it("lists every column on a visible guide: section, Required or Optional, and what it takes", () => {
    const guide = wb.getWorksheet(COLUMN_GUIDE_SHEET_NAME)!;
    expect(guide.state).toBe("visible");
    const rows = guide.getSheetValues().slice(1).map((r) => (r as unknown[]).slice(1));
    expect(rows[0]).toEqual(["Column heading", "Section", "Required", "What to enter"]);
    const body = rows.slice(1);
    expect(body.map((r) => r[0])).toEqual(CLIENT_BULK_COLUMNS.map((c) => (c.required ? `${c.label} *` : c.label)));
    expect(body.filter((r) => r[2] === "Required").map((r) => r[0])).toEqual(["Company *"]);
    expect(body.filter((r) => r[2] === "Optional")).toHaveLength(51);
    const what = new Map(body.map((r) => [r[0], r[3]]));
    expect(what.get("Sales Co-ordinator")).toBe("Must match someone on the roster. Pick from the dropdown.");
    expect(what.get("State")).toBe("Pick from the dropdown, or type your own.");
    expect(what.get("GSTIN")).toBe("15 letters and digits.");
    expect(what.get("Contact Email")).toBe("An email address.");
    expect(what.get("Credit Limit")).toBe("A number, 0 or more.");
    expect(what.get("Product Types")).toBe("Must match Product Master names. Pick from the dropdown; several allowed, separated by commas.");
    expect(body.find((r) => r[0] === "Account No")?.[1]).toBe("Bank Details");
  });

  it("ships the instructions visible — a hidden instruction is no instruction", () => {
    const help = wb.getWorksheet("How to fill this in")!;
    expect(help.state).toBe("visible");
    const lines = (help.getColumn(1).values as (string | undefined)[]).filter(Boolean).join("\n");
    expect(lines).toContain("Company is the only column that must be filled in");
    expect(lines).toContain("type a comma and add the next");
    expect(lines).toContain("Status blank = Active");
    expect(lines).toContain("Every column the import accepts is in this file — 52 of them. Required columns are marked * (Company); all the others are optional.");
    expect(lines).toContain("There are no sample rows: every row you fill in is imported as a client.");
    expect(lines).toContain("A company already in the Client Master is reported and skipped, never overwritten.");
  });
});
