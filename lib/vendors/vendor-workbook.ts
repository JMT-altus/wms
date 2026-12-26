/**
 * The Vendor Master's .xlsx files: the blank import template and "Download data in template format". Both have exactly
 * the 463 Tally headings, in order, on a "Vendors" sheet, and a "How to fill this in" sheet. A file downloaded with data
 * can be uploaded again unchanged and changes nothing: each main field is written as the import reads it (credit days
 * as "30 Days", as Tally writes them), under its first Tally heading.
 */
import ExcelJS from "exceljs";
import { VENDOR_TALLY_HEADINGS } from "./tally-headings";
import { FIELD_BY_HEADING } from "./vendor-fields";

const RED = "FFB91C1C";
const BLUE = "FF1D4ED8";
const GREY = "FF6B7280";

/** What a heading means, for the instructions sheet. */
function meaning(heading: string): { kind: string; text: string } {
  if (heading === "$Name") return { kind: "Required", text: "Vendor name. The only column that must be filled." };
  const field = FIELD_BY_HEADING.get(heading);
  if (field) {
    const first = field.tally![0] === heading;
    if (heading === "$GUID") return { kind: "Main", text: "Tally ID. Leave blank for a new vendor; a re-import finds the vendor by it." };
    if (heading === "$BillCreditPeriod") return { kind: "Main", text: "Credit Days, written like 30 Days." };
    return { kind: "Main", text: first ? field.label : `${field.label}, read when the column before it is blank.` };
  }
  if (heading.endsWith(" 2")) return { kind: "Other", text: "A second copy of a Tally field. Kept as it is; never read as a main field." };
  return { kind: "Other", text: "Another Tally field. Kept as it is." };
}

/** `rows`: each vendor's 463 cells in heading order (vendorTallyRow), or none for the blank template. */
export async function buildVendorWorkbook(rows: readonly (readonly string[])[] = []): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "JMT WMS";
  const ws = wb.addWorksheet("Vendors");
  ws.addRow([...VENDOR_TALLY_HEADINGS]);
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" }, size: 10 };
  VENDOR_TALLY_HEADINGS.forEach((h, i) => {
    const cell = header.getCell(i + 1);
    const color = h === "$Name" ? RED : FIELD_BY_HEADING.has(h) ? BLUE : GREY;
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: color } };
    ws.getColumn(i + 1).width = h === "$Name" ? 36 : Math.min(28, Math.max(12, h.length + 2));
    ws.getColumn(i + 1).numFmt = "@";
  });
  ws.views = [{ state: "frozen", xSplit: 1, ySplit: 1 }];
  for (const r of rows) ws.addRow([...r]);

  const guide = wb.addWorksheet("How to fill this in");
  guide.columns = [
    { header: "Column", key: "column", width: 34 },
    { header: "Kind", key: "kind", width: 12 },
    { header: "What it is", key: "text", width: 80 },
  ];
  const intro = [
    ["Only $Name (red) is required. Every other column can be left blank: an empty column is never an error."],
    ["Blue headings are the main vendor details; grey headings are other Tally fields, kept exactly as they are."],
    ["Do not rename, reorder or delete headings: a file whose headings differ from these is refused, with the reason."],
    ["Fill the Vendors sheet only. Up to 5,000 rows. A vendor already saved (same Tally ID, else same name) is never created twice."],
    ["The vendor code (V00001 …) is given by the system."],
    [""],
  ];
  guide.spliceRows(1, 1);
  for (const line of intro) guide.addRow(line);
  const head = guide.addRow(["Column", "Kind", "What it is"]);
  head.font = { bold: true, color: { argb: "FFFFFFFF" } };
  head.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E293B" } };
  });
  for (const h of VENDOR_TALLY_HEADINGS) {
    const m = meaning(h);
    const row = guide.addRow([h, m.kind, m.text]);
    row.getCell(1).font = { bold: true, color: { argb: h === "$Name" ? RED : FIELD_BY_HEADING.has(h) ? BLUE : GREY } };
  }

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer as ArrayBuffer);
}
