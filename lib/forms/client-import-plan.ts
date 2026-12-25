/**
 * The Customer Master bulk import, before anything is saved: does the file
 * have the template's headings, what does each row hold once its invalid
 * values are taken out, and what will Import do with it.
 *
 * Pure — no database, no React — so the browser (the preview) and the server
 * (the import itself) clean a row with the same code, and a test can pin down
 * every rule without either.
 *
 * The rules, as agreed:
 * - Only Company is required. A blank cell never stops a row.
 * - An invalid optional value is left blank, and the row still imports; the
 *   value and the reason are reported (`cleared`).
 * - A repeated GSTIN never stops a row. It imports, and is flagged.
 * - Company names match the way they always have (case, spaces and
 *   punctuation ignored — `companyKey`), and a company is never created twice.
 */
import {
  CLIENT_BULK_COLUMNS,
  COLUMN_BY_KEY,
  isBlankRow,
  matchOption,
  optionsFor,
  splitMulti,
  validateCell,
  type ClientBulkOptions,
  type SheetRow,
} from "./client-bulk-columns";
import { companyKey, gstinKey } from "@/lib/masters/customer-keys";

/** The most rows one import takes. */
export const IMPORT_MAX_ROWS = 5000;
/** Rows sent to the server per call; the progress bar moves once per batch. */
export const IMPORT_BATCH_SIZE = 200;
/** The most rows the server accepts in one call — the batch size, with room to spare. */
export const IMPORT_SERVER_MAX_ROWS = 250;
/** The Excel row number of a file's first customer (row 1 is the headings). */
export const FIRST_FILE_ROW = 2;

/** At most this many items in a list column (the KYC form's own limit). */
const MAX_LIST_ITEMS = 20;
/** `credit_limit` is numeric(14,2). */
const MAX_CREDIT_LIMIT = 999_999_999_999.99;
/** `credit_period_days` is an integer; nobody gives a hundred thousand days. */
const MAX_CREDIT_DAYS = 99_999;

/* ── Headings ────────────────────────────────────────────────────────────── */

/** "A", "B", … "Z", "AA" — the column letter Excel shows. */
export function columnLetter(n: number): string {
  let s = "";
  let x = n;
  while (x > 0) {
    const r = (x - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

const headingKey = (h: string): string =>
  h
    .trim()
    .replace(/\s*\*\s*$/, "")
    .replace(/\s+/g, " ")
    .toLowerCase();

/**
 * Does an uploaded file have exactly the template's 52 headings, in order?
 *
 * Case, extra spaces and the "*" the template puts after Company don't count.
 * Empty headings after the last column are ignored (Excel often keeps a few).
 * Returns what is wrong, column by column — an empty list means the file is
 * fine. A file that fails is refused whole: a column in the wrong place would
 * put every value under the wrong field.
 */
export function checkHeadings(headers: readonly string[]): string[] {
  const found = [...headers];
  while (found.length > 0 && !found[found.length - 1]!.trim()) found.pop();
  const expected = CLIENT_BULK_COLUMNS.map((c) => c.label);
  const problems: string[] = [];
  const n = Math.max(found.length, expected.length);
  for (let i = 0; i < n; i++) {
    const at = `Column ${columnLetter(i + 1)} (${i + 1})`;
    const want = expected[i];
    const got = found[i];
    if (want === undefined) {
      problems.push(`${at}: "${got!.trim()}" is not a template column.`);
    } else if (got === undefined || !got.trim()) {
      problems.push(`${at} should be "${want}" — it is missing.`);
    } else if (headingKey(got) !== headingKey(want)) {
      problems.push(`${at} should be "${want}" — found "${got.trim()}".`);
    }
  }
  return problems;
}

/* ── One row ─────────────────────────────────────────────────────────────── */

/** A value the import left blank because it was not valid. */
export interface ClearedCell {
  key: string;
  label: string;
  /** What the file had in the cell. */
  value: string;
  reason: string;
}

export interface CleanedRow {
  /** The row as it will be saved: tidied, and without its invalid values. */
  values: SheetRow;
  cleared: ClearedCell[];
  /** Why the row cannot be imported at all (only ever about Company), or null. */
  blocked: string | null;
}

/** Cells whose spaces mean nothing: taken out, and letters capitalised where they are codes. */
function tidy(key: string, value: string): string {
  if (key === "gstin" || key === "panNo") return value.replace(/\s+/g, "").toUpperCase();
  // "395 001" is the pin code 395001; a foreign postcode ("SW1A 1AA") keeps its space.
  if (key === "addressPinCode") {
    const compact = value.replace(/\s+/g, "");
    return /^[0-9]{6}$/.test(compact) ? compact : value;
  }
  return value;
}

/**
 * One row, cleaned: every invalid optional value cleared and reported, and the
 * rest kept. The same rules the sheet shows its warnings with
 * (`validateCell`), plus the limits the database itself has.
 */
export function cleanRow(row: SheetRow, options: ClientBulkOptions): CleanedRow {
  const values: SheetRow = {};
  const cleared: ClearedCell[] = [];
  let blocked: string | null = null;

  const clear = (key: string, label: string, value: string, reason: string) =>
    cleared.push({ key, label, value, reason });

  for (const [key, raw] of Object.entries(row)) {
    const column = COLUMN_BY_KEY.get(key);
    if (!column || typeof raw !== "string") continue;
    const original = raw.trim();
    if (!original) continue;
    const value = tidy(key, original);

    if (key === "name") {
      const problem = validateCell(column, value, options, row);
      if (problem) blocked = problem;
      else values.name = value;
      continue;
    }

    // A list cell keeps the values that are fine and drops only the others.
    if (column.kind === "multi") {
      const list = column.optionKey ? optionsFor(column, options) : undefined;
      const kept: string[] = [];
      const dropped: string[] = [];
      for (const part of splitMulti(value)) {
        if (column.maxLength && part.length > column.maxLength) dropped.push(part);
        else if (list && !column.freeText && !matchOption(part, list)) dropped.push(part);
        else if (kept.length >= MAX_LIST_ITEMS) dropped.push(part);
        else kept.push(part);
      }
      if (kept.length > 0) values[key] = kept.join(", ");
      if (dropped.length > 0) {
        const reason =
          list && !column.freeText
            ? `Not in ${column.label}: add it to the master first.`
            : `Over ${column.maxLength ?? ""} characters, or more than ${MAX_LIST_ITEMS} values.`;
        clear(key, column.label, dropped.join(", "), reason);
      }
      continue;
    }

    const problem = validateCell(column, value, options, row);
    if (problem) {
      clear(key, column.label, original, problem);
      continue;
    }

    if (column.kind === "number") {
      const n = Number(value.replace(/,/g, ""));
      const max = key === "creditLimit" ? MAX_CREDIT_LIMIT : MAX_CREDIT_DAYS;
      if (n > max) {
        clear(key, column.label, original, `${column.label} is too large.`);
        continue;
      }
    }

    values[key] = value;
  }

  if (!blocked && !values.name) blocked = "Company is required.";
  return { values, cleared, blocked };
}

/* ── The preview ─────────────────────────────────────────────────────────── */

/** An existing Customer Master record whose name matches a row's. */
export interface ExistingMatch {
  key: string;
  id: string;
  name: string;
  stage: "complete" | "draft" | "recycled";
}

/** An existing customer that already has a GSTIN a row carries. */
export interface GstinOwner {
  gstin: string;
  id: string;
  name: string;
}

/**
 * What Import will do with a row:
 * - `new`       creates a customer;
 * - `existing`  the company is already in the Customer Master — skipped, or
 *               its blank fields filled, as chosen;
 * - `held`      the company exists as a KYC draft or in the Recycle Bin —
 *               skipped either way, never created a second time;
 * - `repeat`    an earlier row in this file is the same company — skipped;
 * - `blocked`   no Company — cannot be imported.
 */
export type PlannedAction = "new" | "existing" | "held" | "repeat" | "blocked";

export interface PlannedRow extends CleanedRow {
  /** Excel's row number, or the sheet's for typed and pasted rows. */
  rowNo: number;
  action: PlannedAction;
  /** The company's match key (`companyKey`). */
  key: string;
  gstin: string | null;
  match?: ExistingMatch;
  /** For `repeat`: the row number of the first row with this company. */
  repeatOf?: number;
}

export interface GstinGroup {
  gstin: string;
  rows: { rowNo: number; name: string }[];
  /** Customers already saved with this GSTIN, other than the rows' own companies. */
  existing: { id: string; name: string }[];
}

export interface ImportPlan {
  rows: PlannedRow[];
  counts: {
    total: number;
    new: number;
    existing: number;
    held: number;
    repeats: number;
    blocked: number;
    /** Rows that will import with no GSTIN (blank, or cleared as invalid). */
    missingGstin: number;
    duplicateGstinGroups: number;
    duplicateGstinRows: number;
    /** Values that will be left blank, and the rows they are on. */
    invalidValues: number;
    invalidRows: number;
  };
  /** Rows whose company is already saved (or held), with both names. */
  nameMatches: { rowNo: number; name: string; match: ExistingMatch }[];
  gstinGroups: GstinGroup[];
}

/** Which of several saved records with one name a row is matched to: a complete one first. */
const STAGE_RANK: Record<ExistingMatch["stage"], number> = { complete: 0, draft: 1, recycled: 2 };

/**
 * Put the cleaned rows against what is already saved.
 *
 * `matches` and `owners` come from the server (`previewClientImport`), for
 * just the names and GSTINs the file carries. Nothing here is saved; the
 * import re-checks everything when it runs.
 */
export function planImport(
  input: { rowNo: number; row: SheetRow }[],
  options: ClientBulkOptions,
  matches: readonly ExistingMatch[],
  owners: readonly GstinOwner[],
): ImportPlan {
  const byKey = new Map<string, ExistingMatch>();
  for (const m of [...matches].sort((a, b) => STAGE_RANK[a.stage] - STAGE_RANK[b.stage])) {
    if (!byKey.has(m.key)) byKey.set(m.key, m);
  }

  const firstRow = new Map<string, number>();
  const rows: PlannedRow[] = [];
  for (const { rowNo, row } of input) {
    if (isBlankRow(row)) continue;
    const cleaned = cleanRow(row, options);
    const key = companyKey(cleaned.values.name ?? "");
    const gstin = gstinKey(cleaned.values.gstin);
    let action: PlannedAction;
    let match: ExistingMatch | undefined;
    let repeatOf: number | undefined;
    if (cleaned.blocked) {
      action = "blocked";
    } else if (firstRow.has(key)) {
      action = "repeat";
      repeatOf = firstRow.get(key);
    } else {
      firstRow.set(key, rowNo);
      match = byKey.get(key);
      action = !match ? "new" : match.stage === "complete" ? "existing" : "held";
    }
    rows.push({ ...cleaned, rowNo, action, key, gstin, match, repeatOf });
  }

  /* GSTINs shared by two or more rows, or by a row and another saved customer. */
  const live = rows.filter((r) => r.action !== "blocked" && r.action !== "repeat");
  const byGstin = new Map<string, PlannedRow[]>();
  for (const r of live) {
    if (!r.gstin) continue;
    const list = byGstin.get(r.gstin) ?? [];
    list.push(r);
    byGstin.set(r.gstin, list);
  }
  const ownersBy = new Map<string, GstinOwner[]>();
  for (const o of owners) {
    const k = gstinKey(o.gstin);
    if (!k) continue;
    const list = ownersBy.get(k) ?? [];
    list.push(o);
    ownersBy.set(k, list);
  }
  const gstinGroups: GstinGroup[] = [];
  for (const [gstin, list] of byGstin) {
    const ownIds = new Set(list.map((r) => r.match?.id).filter(Boolean));
    const ownKeys = new Set(list.map((r) => r.key));
    const others = (ownersBy.get(gstin) ?? []).filter(
      (o) => !ownIds.has(o.id) && !ownKeys.has(companyKey(o.name)),
    );
    if (list.length + others.length < 2) continue;
    gstinGroups.push({
      gstin,
      rows: list.map((r) => ({ rowNo: r.rowNo, name: r.values.name ?? "" })),
      existing: others.map((o) => ({ id: o.id, name: o.name })),
    });
  }
  gstinGroups.sort((a, b) => a.rows[0]!.rowNo - b.rows[0]!.rowNo);

  const count = (a: PlannedAction) => rows.filter((r) => r.action === a).length;
  const counts: ImportPlan["counts"] = {
    total: rows.length,
    new: count("new"),
    existing: count("existing"),
    held: count("held"),
    repeats: count("repeat"),
    blocked: count("blocked"),
    missingGstin: live.filter((r) => !r.gstin).length,
    duplicateGstinGroups: gstinGroups.length,
    duplicateGstinRows: gstinGroups.reduce((n, g) => n + g.rows.length, 0),
    invalidValues: rows.reduce((n, r) => n + r.cleared.length, 0),
    invalidRows: rows.filter((r) => r.cleared.length > 0).length,
  };

  const nameMatches = rows
    .filter((r) => r.match && (r.action === "existing" || r.action === "held"))
    .map((r) => ({ rowNo: r.rowNo, name: r.values.name ?? "", match: r.match! }));

  return { rows, counts, nameMatches, gstinGroups };
}

/* ── The report ──────────────────────────────────────────────────────────── */

export type RowStatus = "imported" | "updated" | "skipped" | "failed";

/** What happened to one row, as the import reports it. */
export interface RowOutcome {
  rowNo: number;
  company: string;
  status: RowStatus;
  /** Why it was skipped or failed, or what an update did. */
  reason?: string;
  /** The customer it created or updated. */
  id?: string;
  /** Fields "Fill blank fields only" filled. */
  filled?: string[];
  /** Values left blank because they were not valid. */
  cleared?: ClearedCell[];
}

/** The outcome a planned row gets without reaching the server. */
export function outcomeWithoutServer(r: PlannedRow): RowOutcome | null {
  const company = r.values.name ?? "";
  if (r.action === "blocked") {
    return { rowNo: r.rowNo, company, status: "failed", reason: r.blocked ?? "Cannot be imported." };
  }
  if (r.action === "repeat") {
    return {
      rowNo: r.rowNo,
      company,
      status: "skipped",
      reason: `Same company as row ${r.repeatOf} of this file.`,
    };
  }
  return null;
}
