/**
 * The Client Master bulk-import template — an .xlsx with the dropdowns baked
 * in, so the lists live in the file rather than only in the app.
 *
 * A CSV cannot carry a dropdown. Opened in Google Sheets or Excel, this
 * workbook gives every option-backed column a real data-validation list built
 * from the live masters: the sales roster, the customer and industry types,
 * the Product Master, the admin-managed State / Payment Terms / Currency
 * lists. Fill it offline, upload it into the sheet, and the values already
 * match what the import expects — which is most of what goes wrong with a
 * hand-typed spreadsheet.
 *
 * Two strengths of dropdown, deliberately:
 *
 *   reject   Sales Co-ordinator, Contact Type, Address Type, Designation,
 *            Department, Grade, Status, Focused View and the Yes/No columns.
 *            These resolve to a row or an enum, so a value off the list is
 *            not a preference, it is a broken row. Sheets and Excel refuse it
 *            at the cell.
 *   suggest  State, Payment Terms, Currency, Country and friends, plus every
 *            multi-value column. The dropdown is there, but typing your own
 *            is allowed — these are stored as free text, and a multi-value
 *            cell has to be able to hold "OEM, Traders", which no single-pick
 *            list can express.
 *
 * Every column the import reads, always — the whole catalogue in
 * lib/forms/client-bulk-columns.ts (`CLIENT_BULK_COLUMNS`), which is the same
 * list the upload matches headings against and the server action validates and
 * writes. Nothing here lists columns by hand, so a column added to the
 * catalogue is in the next template, and the template can never offer one the
 * import would drop.
 *
 * Server-side only (exceljs is a Node dependency), reached through
 * /forms/client-kyc/client-template.xlsx.
 */

import ExcelJS from "exceljs";
import {
  CLIENT_BULK_COLUMNS,
  optionsFor,
  type ClientBulkColumn,
  type ClientBulkOptions,
} from "./client-bulk-columns";

/** The data sheet, and the one an upload reads — it must be the first sheet. */
export const TEMPLATE_SHEET_NAME = "Clients";

/** The visible guide to every column: its section, whether it is required, and what it takes. */
export const COLUMN_GUIDE_SHEET_NAME = "Columns";

/** Rows the dropdowns cover. Matches the import's own 500-row ceiling. */
const TEMPLATE_ROWS = 500;

const HEADER_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF3730A3" },
};
const REQUIRED_FILL: ExcelJS.Fill = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FF1E1B4B" },
};

/**
 * A dropdown that refuses anything else.
 *
 * True only where an off-list value cannot be stored: Sales Co-ordinator and
 * Product Types resolve to rows, Grade and Status to fixed sets. Everything
 * else on this sheet is free text on `customer_masters`, so the list is a
 * suggestion — and a multi-value column has to accept a comma-separated
 * answer no single-pick list can offer.
 */
function rejectsOthers(column: ClientBulkColumn): boolean {
  return column.kind === "select" && !column.freeText;
}

/** Excel column letter for a 1-based index. */
function columnLetter(index: number): string {
  let n = index;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** Our pixel widths are for the browser; Excel counts characters. */
function excelWidth(column: ClientBulkColumn): number {
  return Math.min(46, Math.max(12, Math.round(column.width / 7.5)));
}

/**
 * What a column takes, for the Columns guide — its own hint where it has one,
 * then the rule the sheet checks the cell against. Derived from the catalogue
 * entry, so it says what the import actually enforces.
 */
function columnGuide(column: ClientBulkColumn): string {
  const rule =
    column.kind === "number"
      ? "A number, 0 or more."
      : column.kind === "multi"
        ? column.optionKey && !column.freeText
          ? "Pick from the dropdown; several allowed, separated by commas."
          : "Several allowed, separated by commas."
        : column.kind === "select"
          ? rejectsOthers(column)
            ? "Pick from the dropdown."
            : "Pick from the dropdown, or type your own."
          : column.format === "email"
            ? "An email address."
            : column.key === "gstin"
              ? "15 letters and digits."
              : column.key === "panNo"
                ? "5 letters, 4 digits, 1 letter."
                : column.maxLength
                  ? `Text, up to ${column.maxLength} characters.`
                  : "Text.";
  return column.hint ? `${column.hint}. ${rule}` : rule;
}

/**
 * Build the template: every column the import reads, in catalogue order (the
 * Client Master's own order — the client's fields, then the Contact, Address
 * and Bank Details blocks, then Focused View and Status).
 *
 * All of them every time, not just the columns the Bulk Import sheet happens
 * to be showing: a template is where you find out what can be imported, and
 * one that carried ten of the fifty-odd columns hid the rest. Blank columns
 * cost nothing — an upload adds only the columns your file actually fills.
 */
export async function buildClientTemplateWorkbook(options: ClientBulkOptions): Promise<Buffer> {
  const columns = [...CLIENT_BULK_COLUMNS];

  const wb = new ExcelJS.Workbook();
  wb.creator = "JMT WMS";
  // Deterministic, so two downloads of the same template are byte-identical
  // and a test never has to reason about the clock.
  wb.created = new Date(0);

  /* The data sheet first — an upload reads sheet one, whatever it is called. */
  const ws = wb.addWorksheet(TEMPLATE_SHEET_NAME);
  ws.addRow(columns.map((c) => (c.required ? `${c.label} *` : c.label)));

  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 11 };
  header.fill = HEADER_FILL;
  header.alignment = { vertical: "middle" };
  header.height = 22;
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };

  columns.forEach((column, i) => {
    const col = ws.getColumn(i + 1);
    col.width = excelWidth(column);
    if (column.kind === "number") col.numFmt = "#,##0.##";
    if (column.required) header.getCell(i + 1).fill = REQUIRED_FILL;
  });

  /*
   * The lists, on a hidden sheet, referenced by range.
   *
   * A range rather than an inline `"A,B,C"` formula: the inline form is
   * capped at 255 characters, which the Product Master and the sales roster
   * pass the moment this is used in earnest, and it fails by silently
   * dropping the dropdown rather than by erroring.
   */
  const lists = wb.addWorksheet("_Lookups", { state: "hidden" });
  let listColumn = 0;

  columns.forEach((column, i) => {
    const values = optionsFor(column, options);
    if (values.length === 0) return;

    listColumn += 1;
    const letter = columnLetter(listColumn);
    lists.getCell(1, listColumn).value = column.label;
    values.forEach((v, r) => (lists.getCell(r + 2, listColumn).value = v));
    lists.getColumn(listColumn).width = 28;

    const ref = `_Lookups!$${letter}$2:$${letter}$${values.length + 1}`;
    const strict = rejectsOthers(column);

    for (let row = 2; row <= TEMPLATE_ROWS + 1; row++) {
      ws.getCell(row, i + 1).dataValidation = {
        type: "list",
        allowBlank: true,
        formulae: [ref],
        // A suggestion list stays silent, which is what leaves the cell open
        // to a value of your own — and to the comma-separated answer a
        // multi-value column needs.
        showErrorMessage: strict,
        errorStyle: "stop",
        errorTitle: `${column.label} is a fixed list`,
        error: `Pick ${column.label} from the dropdown. Anything else cannot be imported.`,
      };
    }
  });

  lists.getRow(1).font = { bold: true };

  /* How to fill it in — visible, because a hidden instruction is no instruction. */
  const help = wb.addWorksheet("How to fill this in");
  help.getColumn(1).width = 112;
  const multiValue = columns.filter((c) => c.kind === "multi").map((c) => c.label);
  const strictColumns = columns.filter((c) => rejectsOthers(c)).map((c) => c.label);

  [
    "Client Master — bulk import template",
    "",
    "One row per client. Company is the only column that must be filled in; everything else can be left blank and added later.",
    `Every column the import accepts is in this file — ${columns.length} of them. Required columns are marked * (Company); all the others are optional.`,
    `The ${COLUMN_GUIDE_SHEET_NAME} sheet lists each one: its section, whether it is required, and what it takes.`,
    "There are no sample rows: every row you fill in is imported as a client.",
    "",
    "Dropdowns",
    "  Cells with a dropdown arrow are filled from the live masters — this file was generated with today's lists.",
    strictColumns.length > 0
      ? `  These must come from the list, and anything else is refused: ${strictColumns.join(", ")}.`
      : "",
    "  The rest are suggestions — pick from the list, or type your own value if it is genuinely new.",
    multiValue.length > 0
      ? `  These take more than one value — pick one from the dropdown, then type a comma and add the next: ${multiValue.join(", ")}.`
      : "",
    "",
    "Contact Details, Address Details and Bank Details",
    "  Each of these three is one row in its own master: the Client Contact Master, the Client Address Book and the Client Bank Master.",
    "  Contact Type says which contact it is (Purchase / Accounts / Other); Address Type says which address (Billing / Delivery / Invoice Mailing).",
    "  Leave a block's columns all blank and nothing is created there — an empty Bank Details does not make an empty account.",
    "  One sheet row is one client, so it carries one contact, one address and one bank account. Add the second of any of them in that master afterwards.",
    "",
    "Blank cells",
    "  Focused View blank = No.   Status blank = Active.",
    "  Contact Type blank = Other Contact.   Address Type blank = Billing Address.",
    "  Test Certificate Needed and TCS Applicable blank = No.   Export blank = Domestic.",
    "",
    "Rules",
    "  Do not rename, reorder or delete the headings — the upload matches your file on them.",
    "  Client Code and Created are not in this file. The system fills both when the row is imported.",
    `  Up to ${TEMPLATE_ROWS} rows per upload.`,
    "  A company already in the Client Master is reported and skipped, never overwritten.",
    "",
    "When you are done, open Client Master → Bulk Import → Upload file and choose this workbook.",
    "Your rows land in the sheet, where anything that needs fixing is flagged before it is saved.",
  ]
    .filter((line) => line !== "")
    .forEach((line, i) => {
      const cell = help.getCell(i + 1, 1);
      cell.value = line;
      if (i === 0) cell.font = { bold: true, size: 14 };
      else if (!line.startsWith(" ")) cell.font = { bold: true };
    });

  /* Every column, one per line: what it is, whether it is required, what it takes. */
  const guide = wb.addWorksheet(COLUMN_GUIDE_SHEET_NAME);
  guide.addRow(["Column heading", "Section", "Required", "What to enter"]);
  for (const column of columns) {
    guide.addRow([
      column.required ? `${column.label} *` : column.label,
      column.group,
      column.required ? "Required" : "Optional",
      columnGuide(column),
    ]);
  }
  guide.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  guide.getRow(1).fill = HEADER_FILL;
  guide.views = [{ state: "frozen", ySplit: 1 }];
  [30, 22, 12, 80].forEach((w, i) => (guide.getColumn(i + 1).width = w));

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
