import ExcelJS from "exceljs";
import * as XLSX from "xlsx";
import { beforeAll, describe, expect, it } from "vitest";
import {
  COLUMN_GUIDE_SHEET_NAME,
  TEMPLATE_ROWS,
  TEMPLATE_SHEET_NAME,
  buildClientTemplateWorkbook,
} from "@/lib/forms/client-template-workbook";
import {
  CLIENT_BULK_COLUMNS,
  STANDARD_COLUMN_KEYS,
  matchHeader,
  type ClientBulkOptions,
  type SheetRow,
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
async function build(rows: SheetRow[] = []): Promise<ExcelJS.Workbook> {
  const buffer = await buildClientTemplateWorkbook(options, rows);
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
    expect(TEMPLATE_ROWS).toBe(5000);
    expect(ws.getCell(5001, index).dataValidation?.type).toBe("list");
    expect(ws.getCell(5002, index).dataValidation).toBeUndefined();
  });

  it("writes one range per dropdown column, not 5,000 single cells", async () => {
    const buffer = await buildClientTemplateWorkbook(options);
    const zip = XLSX.CFB.read(buffer, { type: "buffer" });
    const entry = XLSX.CFB.find(zip, "/xl/worksheets/sheet1.xml");
    const xml = Buffer.from(entry!.content as Uint8Array).toString("utf8");
    const refs = [...xml.matchAll(/<dataValidation [^>]*sqref="([^"]+)"/g)].map((m) => m[1]!);
    expect(refs.length).toBeGreaterThan(10);
    for (const ref of refs) expect(ref).toMatch(/^[A-Z]{1,2}2:[A-Z]{1,2}5001$/);
    // One per column: no column letter twice.
    const letters = refs.map((r) => r.split("2:")[0]);
    expect(new Set(letters).size).toBe(letters.length);
    // Small enough to open quickly.
    expect(buffer.length).toBeLessThan(200_000);
  });

  it("leaves a column with no options alone", () => {
    // GSTIN is free text with no master behind it — a dropdown would be a lie.
    expect(validationFor(wb, "GSTIN")).toBeUndefined();
  });

  it("has no sample rows — an unchanged template uploads nothing", () => {
    const ws = wb.getWorksheet(TEMPLATE_SHEET_NAME)!;
    for (let r = 2; r <= 5001; r++) {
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
    expect(what.get("GSTIN")).toBe(
      "15 characters, like 24AAAAA0000A1Z5. Leave blank if the customer has none (Consumer or Unregistered).",
    );
    expect(what.get("Pin Code")).toBe("6 digits (any postcode when Address Country is not India).");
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
    expect(lines).toContain("Customer Master — bulk import template");
    expect(lines).toContain("a file whose 52 headings are not exactly these, in this order, is refused.");
    expect(lines).toContain("Up to 5,000 rows per upload. They are saved in batches of about 200.");
    expect(lines).toContain("is left blank; the row is still imported, and the report lists the value.");
    expect(lines).toContain("Skip it, or Fill blank fields only — a field that has a value is never overwritten.");
    expect(lines).toContain("set GST Registration Type to Consumer or Unregistered");
    expect(lines).toContain("imported and flagged Duplicate GSTIN");
    expect(lines).not.toContain("reported and skipped, never overwritten");
  });

  it("fills customers under the headings for a data download, numbers as numbers", async () => {
    const data = await build([
      { name: "Made Up Traders", gstin: "24AAAAA0000A1Z5", creditLimit: "150000.5", creditDays: "0", isActive: "Active" },
      { name: "Second Test Co" },
    ]);
    const ws = data.getWorksheet(TEMPLATE_SHEET_NAME)!;
    const headers = ws.getRow(1).values as (string | undefined)[];
    const at = (row: number, heading: string) => ws.getCell(row, headers.indexOf(heading)).value;
    expect(at(2, "Company *")).toBe("Made Up Traders");
    expect(at(2, "GSTIN")).toBe("24AAAAA0000A1Z5");
    expect(at(2, "Credit Limit")).toBe(150000.5);
    expect(at(2, "Credit Days")).toBe(0);
    expect(at(2, "Status")).toBe("Active");
    expect(at(3, "Company *")).toBe("Second Test Co");
    expect(at(3, "GSTIN")).toBeNull();
    expect(ws.getRow(4).values).toEqual([]);
    const help = (data.getWorksheet("How to fill this in")!.getColumn(1).values as (string | undefined)[]).join("\n");
    expect(help).toContain("This file holds 2 customers downloaded from the Customer Master");
  });
});
