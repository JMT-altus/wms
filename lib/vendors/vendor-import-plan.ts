/**
 * The Vendor Master bulk import, before anything is saved: read the file, check its headings, clean every row, find the
 * vendors already saved, and count what the preview shows. The server does the same cleaning again on Import — it
 * never trusts the browser's — and matches again under a lock, so two imports cannot create one vendor twice.
 *
 * Matching: Tally ID ($GUID) first, then the name with case, spaces and punctuation ignored. A row matching a saved
 * vendor is never saved as a second one: Import either skips it or fills only that vendor's blank fields. Two rows of
 * one file with the same Tally ID or name are one vendor: the later is a repeat. A blank or repeated GSTIN never stops a
 * row; it is imported and flagged.
 *
 * Pure: no database. Takes the SheetJS module as an argument so the browser loads it only when a file is picked.
 */
import type * as XLSXModule from "xlsx";
import { VENDOR_TALLY_HEADINGS } from "./tally-headings";
import { cellsByHeading, cleanVendorCells, type CleanNote, type CleanedVendor } from "./vendor-clean";
import { gstinKey, tallyIdKey, vendorNameKey, vendorPossibleKey } from "./vendor-keys";
import { gstinNotExpected } from "./vendor-fields";

export const VENDOR_IMPORT_MAX_ROWS = 5000;
/** Rows per Import call. A row can carry 463 columns, so batches are smaller than the Customer Master's. */
export const VENDOR_IMPORT_BATCH_SIZE = 100;
/** The most rows one server call accepts. */
export const VENDOR_SERVER_MAX_ROWS = 150;
/** Excel numbers the first data row 2. */
export const FIRST_FILE_ROW = 2;

/** 1 → A, 27 → AA. */
export function columnLetter(n: number): string {
  let s = "";
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
}

export interface VendorFileRow {
  /** Excel's row number. */
  rowNo: number;
  /** Cells in heading order. */
  cells: string[];
}

export interface VendorFile {
  headings: string[];
  rows: VendorFileRow[];
}

/** The "Vendors" sheet (else the first). Cells read as the text Excel shows. Blank rows are left out. */
export function readVendorWorkbook(XLSX: typeof XLSXModule, data: ArrayBuffer): VendorFile | { error: string } {
  const wb = XLSX.read(data, { type: "array" });
  const name = wb.SheetNames.find((n) => n.trim().toLowerCase() === "vendors") ?? wb.SheetNames[0];
  const sheet = name ? wb.Sheets[name] : undefined;
  if (!sheet || !sheet["!ref"]) return { error: "That workbook has no sheets." };
  const firstRow = XLSX.utils.decode_range(sheet["!ref"]).s.r + 1;
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false, defval: "", blankrows: true });
  const text = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  const headings = (grid[0] ?? []).map(text);
  const rows: VendorFileRow[] = [];
  for (let i = 1; i < grid.length; i++) {
    const cells = (grid[i] ?? []).map(text);
    if (cells.some((c) => c.trim() !== "")) rows.push({ rowNo: firstRow + i, cells });
  }
  return { headings, rows };
}

/**
 * Why a file's headings are refused, or [] when they are exactly the template's 463, in order. Blank headings at the
 * end (a sheet's unused columns) are ignored.
 */
export function checkVendorHeadings(raw: readonly string[]): string[] {
  const headings = raw.map((h) => h.trim());
  while (headings.length > 0 && headings[headings.length - 1] === "") headings.pop();
  const want = VENDOR_TALLY_HEADINGS;
  if (headings.length === want.length && headings.every((h, i) => h === want[i])) return [];

  const problems: string[] = [];
  const have = new Set(headings);
  const known = new Set(want);
  const seen = new Map<string, number>();
  headings.forEach((h, i) => {
    if (h === "") problems.push(`Column ${columnLetter(i + 1)} has no heading.`);
    else if (!known.has(h)) problems.push(`Column ${columnLetter(i + 1)} "${h}" is not a template heading.`);
    else if (seen.has(h)) problems.push(`"${h}" appears twice (columns ${columnLetter(seen.get(h)! + 1)} and ${columnLetter(i + 1)}).`);
    if (h && !seen.has(h)) seen.set(h, i);
  });
  for (const h of want) if (!have.has(h)) problems.push(`Missing heading "${h}" (column ${columnLetter(want.indexOf(h) + 1)} in the template).`);
  if (problems.length === 0) {
    headings.forEach((h, i) => {
      if (want[i] !== h) problems.push(`"${h}" is in column ${columnLetter(i + 1)}; the template has it in column ${columnLetter(want.indexOf(h) + 1)}.`);
    });
  }
  return problems;
}

/** A saved vendor, as the preview needs it. */
export interface SavedVendor {
  id: string;
  name: string;
  code: string | null;
  tallyGuid: string | null;
  gstin: string | null;
}

export type VendorAction = "new" | "existing" | "repeat" | "blocked";

export interface PlannedVendor {
  rowNo: number;
  name: string;
  action: VendorAction;
  cleaned: CleanedVendor;
  /** The saved vendor this row is, for `existing`. */
  match: { id: string; name: string; code: string | null; by: "tally" | "name"; note: string | null } | null;
  /** The earlier row this one repeats, for `repeat`. */
  repeatOf: number | null;
  /** Why the row is a repeat or cannot be imported. */
  reason: string | null;
  /** Flags shown beside the row. */
  dupGstin: boolean;
  possibleDuplicate: boolean;
  alsoCustomer: boolean;
}

export interface VendorGroup {
  key: string;
  rows: { rowNo: number; name: string }[];
  saved: { id: string; name: string; code: string | null }[];
}

export interface VendorPlanCounts {
  rows: number;
  new: number;
  existing: number;
  repeats: number;
  blocked: number;
  columns: number;
  columnsWithData: number;
  withGstin: number;
  withoutGstin: number;
  gstinPending: number;
  dupGstinGroups: number;
  dupGstinVendors: number;
  possibleGroups: number;
  possibleVendors: number;
  validPan: number;
  panOtherText: number;
  state: number;
  creditDays: number;
  address: number;
  pinValid: number;
  pinInvalid: number;
  contactName: number;
  mobile: number;
  phone: number;
  fax: number;
  emailValid: number;
  emailFilled: number;
  emailNoValid: number;
  bankAccount: number;
  bankName: number;
  tallyId: number;
  tallyIdDistinct: number;
  alsoCustomer: number;
  leftBlank: number;
}

export interface VendorImportPlan {
  rows: PlannedVendor[];
  counts: VendorPlanCounts;
  /** Headings with something in at least one row, in template order. */
  filledHeadings: string[];
  gstinGroups: VendorGroup[];
  nameGroups: VendorGroup[];
  /** Values left blank and other notes, row by row. */
  notes: { rowNo: number; name: string; note: CleanNote }[];
}

export interface PlanContext {
  gstTypes: readonly string[];
  /** Every saved vendor. */
  saved: readonly SavedVendor[];
  /** Customer GSTINs (cleaned) that appear among the file's — for the "Also a customer" label. */
  customerGstins: ReadonlySet<string>;
}

export function planVendorImport(fileRows: readonly VendorFileRow[], ctx: PlanContext): VendorImportPlan {
  const byTally = new Map<string, SavedVendor>();
  const byName = new Map<string, SavedVendor>();
  for (const s of ctx.saved) {
    const tk = tallyIdKey(s.tallyGuid);
    if (tk) byTally.set(tk, s);
    byName.set(vendorNameKey(s.name), s);
  }
  const seenTally = new Map<string, number>();
  const seenName = new Map<string, number>();
  const filled = new Set<string>();
  const rows: PlannedVendor[] = [];

  for (const fr of fileRows) {
    fr.cells.forEach((c, i) => {
      if (c.trim() !== "" && i < VENDOR_TALLY_HEADINGS.length) filled.add(VENDOR_TALLY_HEADINGS[i]!);
    });
    const cleaned = cleanVendorCells(cellsByHeading(fr.cells), { gstTypes: ctx.gstTypes });
    const name = typeof cleaned.values.name === "string" ? cleaned.values.name : "";
    const row: PlannedVendor = { rowNo: fr.rowNo, name, action: "new", cleaned, match: null, repeatOf: null, reason: null, dupGstin: false, possibleDuplicate: false, alsoCustomer: false };
    if (cleaned.blocked) {
      row.action = "blocked";
      row.reason = cleaned.blocked;
      rows.push(row);
      continue;
    }
    const tk = tallyIdKey(typeof cleaned.values.tallyGuid === "string" ? cleaned.values.tallyGuid : null);
    const nk = vendorNameKey(name);
    const earlier = (tk && seenTally.get(tk)) || seenName.get(nk);
    if (earlier) {
      row.action = "repeat";
      row.repeatOf = earlier;
      row.reason = tk && seenTally.get(tk) ? `Same Tally ID as row ${earlier}.` : `Same vendor name as row ${earlier}.`;
    } else {
      const byId = tk ? byTally.get(tk) : undefined;
      const saved = byId ?? byName.get(nk);
      if (saved) {
        const theirs = tallyIdKey(saved.tallyGuid);
        row.action = "existing";
        row.match = {
          id: saved.id,
          name: saved.name,
          code: saved.code,
          by: byId ? "tally" : "name",
          note: !byId && tk && theirs && theirs !== tk ? "The saved vendor has a different Tally ID; it is left as it is." : null,
        };
      }
      if (tk) seenTally.set(tk, fr.rowNo);
      seenName.set(nk, fr.rowNo);
    }
    rows.push(row);
  }

  // Groups among vendors: the saved ones, plus the rows that would become new vendors.
  type Member = { kind: "row"; row: PlannedVendor } | { kind: "saved"; saved: SavedVendor };
  const members: Member[] = [...ctx.saved.map((saved) => ({ kind: "saved" as const, saved })), ...rows.filter((r) => r.action === "new").map((row) => ({ kind: "row" as const, row }))];
  const group = (keyOf: (m: Member) => string | null): VendorGroup[] => {
    const buckets = new Map<string, Member[]>();
    for (const m of members) {
      const k = keyOf(m);
      if (!k) continue;
      const list = buckets.get(k);
      if (list) list.push(m);
      else buckets.set(k, [m]);
    }
    const out: VendorGroup[] = [];
    for (const [key, list] of buckets) {
      if (list.length < 2 || !list.some((m) => m.kind === "row")) continue;
      out.push({
        key,
        rows: list.flatMap((m) => (m.kind === "row" ? [{ rowNo: m.row.rowNo, name: m.row.name }] : [])),
        saved: list.flatMap((m) => (m.kind === "saved" ? [{ id: m.saved.id, name: m.saved.name, code: m.saved.code }] : [])),
      });
    }
    return out;
  };
  const rowGstin = (r: PlannedVendor) => gstinKey(typeof r.cleaned.values.gstin === "string" ? r.cleaned.values.gstin : null);
  const gstinGroups = group((m) => (m.kind === "row" ? rowGstin(m.row) : gstinKey(m.saved.gstin)));
  const nameGroups = group((m) => vendorPossibleKey(m.kind === "row" ? m.row.name : m.saved.name));
  const inGstin = new Set(gstinGroups.flatMap((g) => g.rows.map((r) => r.rowNo)));
  const inName = new Set(nameGroups.flatMap((g) => g.rows.map((r) => r.rowNo)));

  const counts: VendorPlanCounts = {
    rows: rows.length,
    new: 0,
    existing: 0,
    repeats: 0,
    blocked: 0,
    columns: VENDOR_TALLY_HEADINGS.length,
    columnsWithData: filled.size,
    withGstin: 0,
    withoutGstin: 0,
    gstinPending: 0,
    dupGstinGroups: gstinGroups.length,
    dupGstinVendors: gstinGroups.reduce((n, g) => n + g.rows.length + g.saved.length, 0),
    possibleGroups: nameGroups.length,
    possibleVendors: nameGroups.reduce((n, g) => n + g.rows.length + g.saved.length, 0),
    validPan: 0,
    panOtherText: 0,
    state: 0,
    creditDays: 0,
    address: 0,
    pinValid: 0,
    pinInvalid: 0,
    contactName: 0,
    mobile: 0,
    phone: 0,
    fax: 0,
    emailValid: 0,
    emailFilled: 0,
    emailNoValid: 0,
    bankAccount: 0,
    bankName: 0,
    tallyId: 0,
    tallyIdDistinct: 0,
    alsoCustomer: 0,
    leftBlank: 0,
  };
  const tallyIds = new Set<string>();
  const notes: VendorImportPlan["notes"] = [];
  const has = (v: unknown) => v !== null && v !== undefined && v !== "";
  for (const r of rows) {
    if (r.action === "new") counts.new++;
    else if (r.action === "existing") counts.existing++;
    else if (r.action === "repeat") counts.repeats++;
    else counts.blocked++;
    for (const note of r.cleaned.notes) notes.push({ rowNo: r.rowNo, name: r.name, note });
    if (r.action === "blocked") continue;
    const v = r.cleaned.values;
    const blankNote = (field: string) => r.cleaned.notes.some((n) => n.field === field && n.kind === "blank");
    if (has(v.gstin)) counts.withGstin++;
    else {
      counts.withoutGstin++;
      if (!gstinNotExpected(typeof v.gstRegistrationType === "string" ? v.gstRegistrationType : null)) counts.gstinPending++;
    }
    if (has(v.panNo)) counts.validPan++;
    if (blankNote("panNo")) counts.panOtherText++;
    if (has(v.state)) counts.state++;
    if (has(v.creditDays)) counts.creditDays++;
    if (["line1", "line2", "line3", "line4", "line5"].some((k) => has(v[k]))) counts.address++;
    if (has(v.pinCode)) counts.pinValid++;
    if (blankNote("pinCode")) counts.pinInvalid++;
    if (has(v.contactName)) counts.contactName++;
    if (has(v.mobile)) counts.mobile++;
    if (has(v.phone)) counts.phone++;
    if (has(v.fax)) counts.fax++;
    if (has(v.email)) counts.emailValid++;
    if (has(v.email) || blankNote("email")) counts.emailFilled++;
    if (blankNote("email")) counts.emailNoValid++;
    if (has(v.accountNo)) counts.bankAccount++;
    if (has(v.bankName)) counts.bankName++;
    const tk = tallyIdKey(typeof v.tallyGuid === "string" ? v.tallyGuid : null);
    if (tk) {
      counts.tallyId++;
      tallyIds.add(tk);
    }
    counts.leftBlank += r.cleaned.notes.filter((n) => n.kind === "blank").length;
    const g = rowGstin(r);
    r.alsoCustomer = Boolean(g && ctx.customerGstins.has(g));
    if (r.alsoCustomer) counts.alsoCustomer++;
    r.dupGstin = inGstin.has(r.rowNo);
    r.possibleDuplicate = inName.has(r.rowNo);
  }
  counts.tallyIdDistinct = tallyIds.size;

  return {
    rows,
    counts,
    filledHeadings: VENDOR_TALLY_HEADINGS.filter((h) => filled.has(h)),
    gstinGroups,
    nameGroups,
    notes,
  };
}

/** What a row sends to the server on Import: its filled cells by heading (empty columns are not sent). */
export interface OutgoingVendorRow {
  rowNo: number;
  cells: Record<string, string>;
}

export function outgoingRow(fr: VendorFileRow): OutgoingVendorRow {
  return { rowNo: fr.rowNo, cells: cellsByHeading(fr.cells) };
}

/** What the server answers for one row. */
export interface VendorRowOutcome {
  rowNo: number;
  name: string;
  outcome: "created" | "filled" | "skipped" | "repeat" | "blocked" | "failed";
  vendorId: string | null;
  code: string | null;
  detail: string;
}
