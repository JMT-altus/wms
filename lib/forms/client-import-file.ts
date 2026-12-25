/**
 * An uploaded Customer Master file → its headings, and its rows numbered the
 * way Excel numbers them (the first customer is row 2).
 *
 * Takes the SheetJS module as an argument rather than importing it, so the
 * browser can load it only when a file is picked, and a script or test can
 * read a file with exactly the same code.
 */
import type * as XLSXModule from "xlsx";
import { parseDelimited } from "@/lib/masters/bulk-parse";
import { CLIENT_BULK_COLUMNS, isBlankRow, type SheetRow } from "./client-bulk-columns";
import { FIRST_FILE_ROW, checkHeadings } from "./client-import-plan";

export interface ReadFile {
  headings: string[];
  /** Raw cells in heading order, with each row's Excel row number. Blank rows are left out. */
  rows: { rowNo: number; cells: string[] }[];
}

/** The first sheet of a workbook. Cells read as the text Excel shows, not as serial numbers. */
export function readWorkbook(XLSX: typeof XLSXModule, data: ArrayBuffer): ReadFile | { error: string } {
  const wb = XLSX.read(data, { type: "array" });
  const name = wb.SheetNames[0];
  const sheet = name ? wb.Sheets[name] : undefined;
  if (!sheet || !sheet["!ref"]) return { error: "That workbook has no sheets." };
  const firstRow = XLSX.utils.decode_range(sheet["!ref"]).s.r + 1;
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    raw: false,
    defval: "",
    blankrows: true,
  });
  const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  const headings = (grid[0] ?? []).map(text);
  const rows: ReadFile["rows"] = [];
  for (let i = 1; i < grid.length; i++) {
    const cells = (grid[i] ?? []).map(text);
    if (cells.some((c) => c.trim() !== "")) rows.push({ rowNo: firstRow + i, cells });
  }
  return { headings, rows };
}

/** A CSV file. Row numbers count from 2, as they would in Excel. */
export function readCsv(text: string): ReadFile {
  const parsed = parseDelimited(text);
  return {
    headings: parsed.headers,
    rows: parsed.rows.map((r, i) => ({
      rowNo: i + FIRST_FILE_ROW,
      cells: parsed.headers.map((h) => r[h] ?? ""),
    })),
  };
}

/**
 * The file's rows, as sheet rows — or the reasons the file is refused.
 *
 * Only a file with the template's exact headings, in order, is accepted
 * (`checkHeadings`), and its columns are then read by position: the template
 * is the contract, so nothing is guessed.
 */
export function templateRows(
  file: ReadFile,
): { ok: true; rows: { rowNo: number; row: SheetRow }[] } | { ok: false; problems: string[] } {
  const problems = checkHeadings(file.headings);
  if (problems.length > 0) return { ok: false, problems };
  const out: { rowNo: number; row: SheetRow }[] = [];
  for (const { rowNo, cells } of file.rows) {
    const row: SheetRow = {};
    CLIENT_BULK_COLUMNS.forEach((c, i) => {
      const v = (cells[i] ?? "").trim();
      if (v) row[c.key] = v;
    });
    if (!isBlankRow(row)) out.push({ rowNo, row });
  }
  return { ok: true, rows: out };
}
