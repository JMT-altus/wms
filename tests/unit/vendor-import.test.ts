import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";

// The Vendor Master import, without a database: the 463-heading template, the heading check, cleaning, matching and
// counting, and the template export read back. Every vendor here is made up.
import { VENDOR_TALLY_HEADINGS } from "@/lib/vendors/tally-headings";
import { cleanCell, cleanVendorCells, vendorTallyRow } from "@/lib/vendors/vendor-clean";
import { DEFAULT_GST_TYPES, MAIN_TALLY_HEADINGS, VENDOR_FIELDS } from "@/lib/vendors/vendor-fields";
import { checkVendorHeadings, planVendorImport, readVendorWorkbook, type SavedVendor, type VendorFileRow } from "@/lib/vendors/vendor-import-plan";
import { vendorPossibleKey } from "@/lib/vendors/vendor-keys";
import { possibleDuplicateKey } from "@/lib/masters/customer-keys";
import { buildVendorWorkbook } from "@/lib/vendors/vendor-workbook";

const H = VENDOR_TALLY_HEADINGS;
const at = (h: string) => {
  const i = H.indexOf(h);
  if (i < 0) throw new Error(`no heading ${h}`);
  return i;
};
/** A file row from cells by heading; every other column empty. */
const row = (rowNo: number, cells: Record<string, string>): VendorFileRow => {
  const out = new Array<string>(H.length).fill("");
  for (const [h, v] of Object.entries(cells)) out[at(h)] = v;
  return { rowNo, cells: out };
};
const ctx = (saved: SavedVendor[] = [], customerGstins: string[] = []) => ({ gstTypes: DEFAULT_GST_TYPES, saved, customerGstins: new Set(customerGstins) });
const clean = (cells: Record<string, string>) => cleanVendorCells(cells, { gstTypes: DEFAULT_GST_TYPES });

describe("the template's headings", () => {
  it("are 463, $Name first, with 55 ' 2' headings that each repeat a base heading", () => {
    expect(H).toHaveLength(463);
    expect(H[0]).toBe("$Name");
    expect(new Set(H).size).toBe(463);
    const twos = H.filter((h) => h.endsWith(" 2"));
    expect(twos).toHaveLength(55);
    for (const h of twos) expect(H).toContain(h.slice(0, -2));
  });

  it("no ' 2' heading is ever read as a main field", () => {
    for (const h of MAIN_TALLY_HEADINGS) expect(h.endsWith(" 2")).toBe(false);
    for (const f of VENDOR_FIELDS) for (const h of f.tally ?? []) expect(H).toContain(h);
  });

  it("the exact headings pass; trailing blank headings are ignored", () => {
    expect(checkVendorHeadings(H)).toEqual([]);
    expect(checkVendorHeadings([...H, "", " "])).toEqual([]);
  });

  it("a missing, renamed, extra or moved heading is refused, saying which", () => {
    const missing = H.filter((h) => h !== "$EMail");
    expect(checkVendorHeadings(missing).join(" ")).toMatch(/Missing heading "\$EMail"/);
    const renamed = H.map((h) => (h === "$LedgerPhone" ? "$Phone" : h));
    const msg = checkVendorHeadings(renamed).join(" ");
    expect(msg).toMatch(/"\$Phone" is not a template heading/);
    expect(msg).toMatch(/Missing heading "\$LedgerPhone"/);
    expect(checkVendorHeadings([...H, "Extra"]).join(" ")).toMatch(/"Extra" is not a template heading/);
    const moved = [...H];
    [moved[1], moved[2]] = [moved[2]!, moved[1]!];
    expect(checkVendorHeadings(moved).join(" ")).toMatch(/is in column B; the template has it in column C/);
    expect(checkVendorHeadings([...H.slice(0, 5), H[3]!, ...H.slice(5)]).join(" ")).toMatch(/appears twice/);
  });
});

describe("cleaning one row", () => {
  it("takes out hidden characters, _x0004_ escapes, line breaks and extra spaces", () => {
    expect(cleanCell("  Made\u0004Up_x0004_ Traders\r\n Ltd  ")).toBe("Made Up Traders Ltd");
  });

  it("an empty column stores nothing and raises nothing", () => {
    const c = clean({ $Name: "Made Up Steel", $Website: "", $LedgerFax: "   " });
    expect(c.notes).toEqual([]);
    expect(c.tallyData).toEqual({});
    expect(c.values.website).toBeNull();
    expect(c.blocked).toBeNull();
  });

  it("only Vendor name is required", () => {
    expect(clean({ $Name: "" }).blocked).toMatch(/blank/);
    expect(clean({ $Name: "x".repeat(201) }).blocked).toMatch(/longer than 200/);
    expect(clean({ $Name: "Made Up Co" }).blocked).toBeNull();
  });

  it("Not Applicable and Unknown are blank for State and GST type; a later state column is used instead", () => {
    const c = clean({ $Name: "A", $PriorStateName: "Not Applicable", $StateName: "Gujarat", $GSTRegistrationType: "Unknown" });
    expect(c.values.state).toBe("Gujarat");
    expect(c.values.gstRegistrationType).toBeNull();
    expect(c.notes).toEqual([]);
  });

  it("Daman & Diu and the merged UT both match the state list", () => {
    expect(clean({ $Name: "A", $PriorStateName: "Daman & Diu" }).values.state).toBe("Dadra and Nagar Haveli and Daman and Diu");
    expect(clean({ $Name: "A", $PriorStateName: "Dadra & Nagar Haveli and Daman & Diu" }).values.state).toBe("Dadra and Nagar Haveli and Daman and Diu");
  });

  it("an invalid main value is left blank, its text kept in As imported and listed", () => {
    const c = clean({ $Name: "A", $IncomeTaxNumber: "APPLIED FOR", $OldPINCode: "3800", $_PartyBankCode: "BAD" });
    expect(c.values.panNo).toBeNull();
    expect(c.values.pinCode).toBeNull();
    expect(c.values.ifsc).toBeNull();
    expect(c.asImported).toMatchObject({ $IncomeTaxNumber: "APPLIED FOR", $OldPINCode: "3800", $_PartyBankCode: "BAD" });
    expect(c.notes.map((n) => n.field).sort()).toEqual(["ifsc", "panNo", "pinCode"]);
    expect(c.notes.every((n) => n.kind === "blank")).toBe(true);
  });

  it("a cell with several emails gives the first valid one and keeps the full text", () => {
    const c = clean({ $Name: "A", $EMail: "accounts at made-up; a@example.test, b@example.test" });
    expect(c.values.email).toBe("a@example.test");
    expect(c.asImported.$EMail).toBe("accounts at made-up; a@example.test, b@example.test");
    expect(c.notes).toEqual([expect.objectContaining({ field: "email", kind: "note" })]);
  });

  it("credit days read '30 Days'; the export writes them back the same way", () => {
    const c = clean({ $Name: "A", $BillCreditPeriod: "30 Days" });
    expect(c.values.creditDays).toBe(30);
    expect(c.asImported).toEqual({});
    expect(vendorTallyRow(c.values, c.tallyData)[at("$BillCreditPeriod")]).toBe("30 Days");
  });

  it("GSTIN and PAN are kept in capitals without spaces; Other GSTIN equal to GSTIN is not kept twice", () => {
    const c = clean({ $Name: "A", $_PartyGSTIN: "24aaaaa0000a1z5", $PartyGSTIN: "24AAAAA0000A1Z5", $IncomeTaxNumber: "aaaaa0000a" });
    expect(c.values.gstin).toBe("24AAAAA0000A1Z5");
    expect(c.values.otherGstin).toBeNull();
    expect(c.values.panNo).toBe("AAAAA0000A");
  });

  it("every other filled column, the ' 2' repeats included, is kept by heading", () => {
    const c = clean({ $Name: "A", "$_PartyGSTIN 2": "24AAAAA0000A1Z5", $Website: "https://example.test", $IsBillWiseOn: "Yes" });
    expect(c.values.gstin).toBeNull();
    expect(c.tallyData).toEqual({ "$_PartyGSTIN 2": "24AAAAA0000A1Z5", $IsBillWiseOn: "Yes" });
    expect(c.values.website).toBe("https://example.test");
  });
});

describe("planning an import", () => {
  it("a blank or repeated GSTIN never stops a row: it is imported and flagged", () => {
    const plan = planVendorImport(
      [row(2, { $Name: "Made Up One", $_PartyGSTIN: "24AAAAA0000A1Z5" }), row(3, { $Name: "Made Up Two", $_PartyGSTIN: "24AAAAA0000A1Z5" }), row(4, { $Name: "Made Up Three" })],
      ctx(),
    );
    expect(plan.rows.map((r) => r.action)).toEqual(["new", "new", "new"]);
    expect(plan.counts).toMatchObject({ new: 3, withGstin: 2, withoutGstin: 1, gstinPending: 1, dupGstinGroups: 1, dupGstinVendors: 2, blocked: 0 });
    expect(plan.rows[0]!.dupGstin && plan.rows[1]!.dupGstin).toBe(true);
  });

  it("matches a saved vendor by Tally ID first, then by name ignoring case, spaces and punctuation", () => {
    const saved: SavedVendor[] = [
      { id: "v1", name: "Made Up Alpha Pvt Ltd", code: "V00001", tallyGuid: "guid-1", gstin: null },
      { id: "v2", name: "Made Up Beta & Co.", code: "V00002", tallyGuid: null, gstin: null },
    ];
    const plan = planVendorImport([row(2, { $Name: "Renamed In Tally", $GUID: "GUID-1" }), row(3, { $Name: "made up beta and co" }), row(4, { $Name: "MADE-UP BETA & CO" })], ctx(saved));
    expect(plan.rows[0]).toMatchObject({ action: "existing", match: { id: "v1", by: "tally" } });
    expect(plan.rows[1]!.action).toBe("new");
    expect(plan.rows[2]).toMatchObject({ action: "existing", match: { id: "v2", by: "name" } });
  });

  it("two rows of one file that are the same vendor: the later is a repeat", () => {
    const plan = planVendorImport([row(2, { $Name: "Made Up Gamma", $GUID: "g-9" }), row(3, { $Name: "Made Up Gamma Other", $GUID: "G-9" }), row(4, { $Name: "made up gamma" })], ctx());
    expect(plan.rows.map((r) => [r.action, r.repeatOf])).toEqual([
      ["new", null],
      ["repeat", 2],
      ["repeat", 2],
    ]);
  });

  it("possible duplicates ignore a trailing CR or DR and company words; the Customer Master's rule is unchanged", () => {
    expect(vendorPossibleKey("Made Up Metals Pvt Ltd CR")).toBe(vendorPossibleKey("made up metals private limited"));
    expect(possibleDuplicateKey("Made Up Metals CR")).not.toBe(possibleDuplicateKey("Made Up Metals"));
    const plan = planVendorImport([row(2, { $Name: "Made Up Metals CR" }), row(3, { $Name: "Made Up Metals (Surat) Pvt. Ltd." })], ctx());
    expect(plan.counts).toMatchObject({ possibleGroups: 1, possibleVendors: 2 });
  });

  it("counts columns with data and vendors that are also customers", () => {
    const plan = planVendorImport([row(2, { $Name: "A", $_PartyGSTIN: "24AAAAA0000A1Z5", $LedgerFax: "1" }), row(3, { $Name: "B", $LedgerFax: "2" })], ctx([], ["24AAAAA0000A1Z5"]));
    expect(plan.counts.columnsWithData).toBe(3);
    expect(plan.filledHeadings).toEqual(["$Name", "$_PartyGSTIN", "$LedgerFax"].sort((a, b) => H.indexOf(a) - H.indexOf(b)));
    expect(plan.counts.alsoCustomer).toBe(1);
  });
});

describe("template workbook", () => {
  it("Download template: exactly the 463 headings in order, and an instructions sheet", async () => {
    const buf = await buildVendorWorkbook();
    const wb = XLSX.read(buf, { type: "buffer" });
    expect(wb.SheetNames).toEqual(["Vendors", "How to fill this in"]);
    const head = XLSX.utils.sheet_to_json<string[]>(wb.Sheets.Vendors!, { header: 1 })[0];
    expect(head).toEqual([...H]);
  });

  it("export then re-upload: same values, same other Tally fields, no notes, and every row matches its saved vendor", async () => {
    const source = ([
      { $Name: "Made Up Export One", $GUID: "e-1", $_PartyGSTIN: "24AAAAA0000A1Z5", $BillCreditPeriod: "45 Days", $PriorStateName: "Daman & Diu", $EMail: "one@example.test", $_Address1: "1 Test Road", $OldPINCode: "395001", $_AccountNumber: "000111222333", $IsBillWiseOn: "Yes", "$_PartyGSTIN 2": "24AAAAA0000A1Z5" },
      { $Name: "Made Up Export Two", $LedgerMobile: "9000000000", $Website: "example.test" },
    ] as Record<string, string>[]).map(clean);
    const buf = await buildVendorWorkbook(source.map((c) => vendorTallyRow(c.values, c.tallyData)));
    const read = readVendorWorkbook(XLSX, new Uint8Array(buf).buffer);
    if ("error" in read) throw new Error(read.error);
    expect(checkVendorHeadings(read.headings)).toEqual([]);
    const again = read.rows.map((r) => cleanVendorCells(Object.fromEntries(H.map((h, i) => [h, r.cells[i] ?? ""])), { gstTypes: DEFAULT_GST_TYPES }));
    again.forEach((c, i) => {
      expect(c.values).toEqual(source[i]!.values);
      expect(c.tallyData).toEqual(source[i]!.tallyData);
      expect(c.notes).toEqual([]);
      expect(c.asImported).toEqual({});
    });
    const saved: SavedVendor[] = source.map((c, i) => ({ id: `v${i}`, name: String(c.values.name), code: `V0000${i + 1}`, tallyGuid: (c.values.tallyGuid as string) ?? null, gstin: (c.values.gstin as string) ?? null }));
    const plan = planVendorImport(read.rows, ctx(saved));
    expect(plan.counts).toMatchObject({ new: 0, existing: 2, repeats: 0, blocked: 0 });
  });
});

describe("speed with 463 columns", () => {
  it("plans 5,000 rows of 463 columns in a few seconds", () => {
    const filled = H.slice(0, 67);
    const rows: VendorFileRow[] = Array.from({ length: 5000 }, (_, i) => {
      const cells = new Array<string>(H.length).fill("");
      filled.forEach((h, j) => {
        cells[H.indexOf(h)] = `v${i}-${j}`;
      });
      cells[0] = `Made Up Vendor ${i}`;
      return { rowNo: i + 2, cells };
    });
    const t = performance.now();
    const plan = planVendorImport(rows, ctx());
    const ms = performance.now() - t;
    expect(plan.counts.rows).toBe(5000);
    expect(plan.counts.columnsWithData).toBe(67);
    expect(ms).toBeLessThan(15_000);
  });
});
