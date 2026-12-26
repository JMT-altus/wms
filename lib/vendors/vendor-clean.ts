/**
 * One row of the Vendor import file → what is saved: the main fields, the other Tally fields (by heading) and the
 * file's original text wherever it differs from what a main field holds ("As imported", read-only). And back again:
 * a saved vendor → a row of the same 463 columns, for "Download data in template format".
 *
 * The rules, in one place:
 *   - Every cell is cleaned: hidden control characters (also when written as _x0004_), line breaks and extra spaces go.
 *   - A main field is read from its own Tally column(s) only — never from a " 2" repeat — the first filled one winning
 *     (State: $PriorStateName, else $OldLedStateName, else $StateName).
 *   - "Not Applicable" and "Unknown" are blank for State and GST Registration Type. A state is matched to the state
 *     list ("Daman & Diu" is the merged Dadra and Nagar Haveli and Daman and Diu).
 *   - A main value that is not valid (text in the PAN column, say) leaves that field blank; the original text is kept
 *     in "As imported" and listed in the report. An email cell with several addresses gives the first valid one.
 *   - Nothing is lost: a main column's text that differs from what the field now holds is kept in "As imported"; every
 *     other filled column is kept in the other Tally fields. Empty columns store nothing.
 *   - Only Vendor name is required.
 *
 * Pure: no database, safe in the browser and on the server.
 */
import { VENDOR_TALLY_HEADINGS } from "./tally-headings";
import {
  EMAIL_RE,
  IFSC_RE,
  PAN_RE,
  PIN_RE,
  VENDOR_FIELDS,
  FIELD_BY_HEADING,
  MAIN_TALLY_HEADINGS,
  creditDaysText,
  matchGstType,
  matchState,
  parseCreditDays,
  splitEmails,
  type VendorField,
  type VendorValue,
} from "./vendor-fields";
import { isPlausibleGstin } from "@/lib/masters/gstin";

/** A cell's text with hidden characters, line breaks and extra spaces taken out. */
export function cleanCell(v: unknown): string {
  if (v === null || v === undefined) return "";
  return String(v)
    .replace(/_x[0-9A-Fa-f]{4}_/g, " ")
    .replace(/[\u0000-\u001F\u007F-\u009F\u00AD\u200B-\u200F\u2028\u2029\uFEFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const NA = new Set(["not applicable", "unknown", "n/a", "na"]);
const compact = (s: string) => s.replace(/\s+/g, "").toUpperCase();
/** How two texts are compared to decide whether the original must be kept: case and spaces do not count. */
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");

export interface CleanNote {
  heading: string;
  field: string;
  label: string;
  /** The file's text. */
  value: string;
  reason: string;
  /** `blank`: the field was left blank. `note`: saved, with something to know (the first of several emails). */
  kind: "blank" | "note";
}

export interface CleanedVendor {
  /** Main field key → value (null when blank). Every main field is present. */
  values: Record<string, VendorValue>;
  /** The other Tally fields with something in them, by heading. */
  tallyData: Record<string, string>;
  /** The file's original text where it differs from what a main field holds, by heading. */
  asImported: Record<string, string>;
  notes: CleanNote[];
  /** Why this row cannot be imported, or null. Only a blank Vendor name stops a row. */
  blocked: string | null;
}

export interface CleanOptions {
  /** The GST Registration Type list (lookup_items). */
  gstTypes: readonly string[];
}

/** What a main field writes under its first Tally heading. */
export function exportText(field: VendorField, value: VendorValue): string {
  if (value === null || value === undefined) return "";
  if (field.kind === "int") return creditDaysText(typeof value === "number" ? value : null);
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return String(value);
}

/**
 * Clean one row. `cells` is the row by heading; headings that are not in the template are ignored (the heading check
 * refuses such a file before it gets here).
 */
export function cleanVendorCells(cells: Readonly<Record<string, unknown>>, opts: CleanOptions): CleanedVendor {
  const text = new Map<string, string>();
  for (const [h, v] of Object.entries(cells)) {
    const t = cleanCell(v);
    if (t) text.set(h, t);
  }
  const values: Record<string, VendorValue> = {};
  const asImported: Record<string, string> = {};
  const notes: CleanNote[] = [];
  const blank = (field: VendorField, heading: string, value: string, reason: string) => {
    notes.push({ heading, field: field.key, label: field.label, value, reason, kind: "blank" });
    return null;
  };

  // Country first: whether a pin code must be 6 digits depends on it.
  const order = [...VENDOR_FIELDS].sort((a, b) => (a.key === "country" ? -1 : b.key === "country" ? 1 : 0));
  for (const field of order) {
    const sources = field.tally ?? [];
    if (sources.length === 0) {
      values[field.key] = field.kind === "bool" ? true : null;
      continue;
    }
    let heading = sources[0]!;
    let raw = "";
    for (const h of sources) {
      const t = text.get(h) ?? "";
      if (!t || (field.naBlank && NA.has(t.toLowerCase()))) continue;
      heading = h;
      raw = t;
      break;
    }
    let value: VendorValue = null;
    if (raw) {
      switch (field.format ?? field.kind) {
        case "gstin": {
          const g = compact(raw);
          if (field.key === "otherGstin" && g === compact(text.get("$_PartyGSTIN") ?? "")) value = null;
          else value = isPlausibleGstin(g) ? g : blank(field, heading, raw, "is not a valid GSTIN");
          break;
        }
        case "pan": {
          const p = compact(raw);
          value = PAN_RE.test(p) ? p : blank(field, heading, raw, "is not a valid PAN");
          break;
        }
        case "ifsc": {
          const c = compact(raw);
          value = IFSC_RE.test(c) ? c : blank(field, heading, raw, "is not a valid IFSC");
          break;
        }
        case "email": {
          const parts = splitEmails(raw);
          const good = parts.filter((e) => EMAIL_RE.test(e));
          if (good.length === 0) value = blank(field, heading, raw, "has no valid email address");
          else {
            value = good[0]!;
            if (good.length > 1 || parts.length > good.length) {
              notes.push({ heading, field: field.key, label: field.label, value: raw, reason: `has several entries; ${value} was used`, kind: "note" });
            }
          }
          break;
        }
        case "emails": {
          const good = splitEmails(raw).filter((e) => EMAIL_RE.test(e));
          value = good.length > 0 ? good.join(", ") : blank(field, heading, raw, "has no valid email address");
          break;
        }
        case "pin": {
          const p = raw.replace(/\s+/g, "");
          const country = values.country;
          const india = country === null || country === undefined || String(country).toLowerCase() === "india";
          value = !india || PIN_RE.test(p) ? p : blank(field, heading, raw, "is not a 6-digit pin code");
          break;
        }
        case "state":
          value = matchState(raw) ?? blank(field, heading, raw, "is not on the state list");
          break;
        case "gstType":
          value = matchGstType(raw, opts.gstTypes) ?? blank(field, heading, raw, "is not on the GST Registration Type list");
          break;
        case "int": {
          const n = parseCreditDays(raw);
          value = n !== null && n <= 99_999 ? n : blank(field, heading, raw, "is not a number of days");
          break;
        }
        default:
          value = raw.length > field.max ? blank(field, heading, raw, `is longer than ${field.max} characters`) : raw;
      }
    }
    values[field.key] = value;

    // Keep every main column's text that is not what the field now holds.
    const now = norm(exportText(field, value));
    for (const h of sources) {
      const original = text.get(h);
      if (!original || norm(original) === now) continue;
      if (field.key === "otherGstin" && norm(original) === norm(text.get("$_PartyGSTIN") ?? "")) continue;
      asImported[h] = original;
    }
  }

  const tallyData: Record<string, string> = {};
  for (const [h, t] of text) {
    if (!MAIN_TALLY_HEADINGS.has(h) && TEMPLATE_HEADINGS.has(h)) tallyData[h] = t;
  }

  const name = typeof values.name === "string" ? values.name : "";
  const blocked = name ? null : (text.get("$Name") ?? "").length > 200 ? "Vendor name is longer than 200 characters." : "Vendor name ($Name) is blank.";
  return { values, tallyData, asImported, notes, blocked };
}

const TEMPLATE_HEADINGS: ReadonlySet<string> = new Set(VENDOR_TALLY_HEADINGS);

/** A file row in heading order → by heading. */
export function cellsByHeading(cells: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  VENDOR_TALLY_HEADINGS.forEach((h, i) => {
    const v = cells[i];
    if (v !== undefined && v !== "") out[h] = v;
  });
  return out;
}

/** A saved vendor → its 463 cells in template order: main fields under their first heading, other Tally fields by heading. */
export function vendorTallyRow(values: Readonly<Record<string, VendorValue>>, tallyData: Readonly<Record<string, string>>): string[] {
  return VENDOR_TALLY_HEADINGS.map((h) => {
    const field = FIELD_BY_HEADING.get(h);
    if (field) return field.tally![0] === h ? exportText(field, values[field.key] ?? null) : "";
    return tallyData[h] ?? "";
  });
}
