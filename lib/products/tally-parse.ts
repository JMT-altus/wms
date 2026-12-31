/**
 * Reads a Tally Stock Item Master export (stock items, stock groups, stock
 * categories) into plain records. Pure: no database, no file system.
 *
 * Sheets are recognised by their columns, not their names, so a renamed sheet
 * still imports.
 */
import type * as XLSXNS from "xlsx";

export interface TallyNode {
  guid: string;
  name: string;
  /** Name of the parent node; null at the top ("Primary"). */
  parent: string | null;
}

export interface TallyItem {
  row: number;
  guid: string;
  name: string;
  group: string | null;
  category: string | null;
  description: string | null;
  alias: string | null;
  mailingName: string | null;
  hsnCode: string | null;
  hsnDescription: string | null;
  uom: string | null;
  gstApplicable: boolean | null;
  gstSupplyType: string | null;
  /** Every non-empty column of the source row. */
  raw: Record<string, unknown>;
}

export interface TallyWorkbook {
  items: TallyItem[];
  groups: TallyNode[];
  categories: TallyNode[];
  sheets: { name: string; rows: number; kind: "items" | "groups" | "categories" | "ignored" }[];
  errors: string[];
}

/** Tally writes its built-in values with a leading control character ("\u0004 Primary"). */
const unmark = (v: unknown): string => String(v ?? "").replace(/[\u0000-\u001f]+/g, "").trim();

function value(v: unknown): string | null {
  const s = String(v ?? "");
  if (/^[\u0000-\u001f]/.test(s) && /^(not applicable|primary)$/i.test(unmark(s))) return null;
  const t = unmark(s);
  return t === "" ? null : t;
}

const parentName = (v: unknown): string | null => {
  const t = value(v);
  return t === null || /^primary$/i.test(t) ? null : t;
};

export function parseTallyWorkbook(XLSX: typeof XLSXNS, data: ArrayBuffer | Uint8Array): TallyWorkbook {
  const out: TallyWorkbook = { items: [], groups: [], categories: [], sheets: [], errors: [] };
  const wb = XLSX.read(data, { type: "array" });
  for (const sheetName of wb.SheetNames) {
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[sheetName]!, { defval: "", raw: false });
    const head = new Set(Object.keys(rows[0] ?? {}));
    const has = (...c: string[]) => c.every((x) => head.has(x));
    let kind: TallyWorkbook["sheets"][number]["kind"] = "ignored";
    if (has("$Name", "$GUID", "$Parent")) {
      // Stock items carry a $Category (which category they belong to); of the two
      // master lists only Stock Groups carry units.
      if (has("$Category")) kind = "items";
      else if (has("$BaseUnits")) kind = "groups";
      else kind = "categories";
    }
    out.sheets.push({ name: sheetName, rows: rows.length, kind });
    if (kind === "ignored") continue;
    if (kind === "items") {
      rows.forEach((r, i) => {
        const raw = Object.fromEntries(Object.entries(r).filter(([, v]) => String(v).trim() !== ""));
        const gst = value(r["$GSTApplicable"]);
        out.items.push({
          row: i + 2,
          guid: unmark(r["$GUID"]),
          // The item name is kept exactly as Tally has it: Sales Order imports match on it.
          name: String(r["$Name"] ?? ""),
          group: parentName(r["$Parent"]),
          category: value(r["$Category"]),
          description: value(r["$Description"]),
          alias: value(r["$_FirstAlias"]),
          mailingName: value(r["$MailingName"]),
          hsnCode: value(r["$_HSNCode"]),
          hsnDescription: value(r["$_HSNDescription"]),
          uom: value(r["$BaseUnits"]),
          gstApplicable: gst === null ? null : /^applicable$/i.test(gst),
          gstSupplyType: value(r["$GSTTypeofSupply"]),
          raw,
        });
      });
    } else {
      const list = kind === "groups" ? out.groups : out.categories;
      for (const r of rows) list.push({ guid: unmark(r["$GUID"]), name: unmark(r["$Name"]), parent: parentName(r["$Parent"]) });
    }
  }
  if (!out.items.length) out.errors.push("No stock item sheet found (needs the columns $Name, $GUID, $Parent and $Category).");
  if (!out.groups.length) out.errors.push("No stock group sheet found (needs the columns $Name, $GUID, $Parent and $BaseUnits).");
  return out;
}
