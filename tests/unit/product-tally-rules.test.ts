import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { extractFromName } from "@/lib/products/extract";
import { parseTallyWorkbook } from "@/lib/products/tally-parse";
import { orderNodes } from "@/lib/products/tally-plan";
import { productFilters } from "@/lib/products/filters";
import { categoryIdsByName } from "@/lib/products/category-names";

describe("attributes read from a Tally item name", () => {
  it("reads motor horsepower, poles, frame and flange", () => {
    expect(extractFromName("EM IE2 HM 10.00F4 B5 FR132", "EM FLP IE2")).toMatchObject({ hp: "10.00", flangeType: "with_flange", brand: null, attributes: { poles: "4", frame: "132" } });
    expect(extractFromName("EM IE1 ABB 1.00P4 B3", "EM IE1")).toMatchObject({ hp: "1.00", flangeType: "without_flange", brand: "ABB" });
  });
  it("leaves a dual rating and two candidates unset", () => {
    expect(extractFromName("EM HM 7.50/12.50P8/4 B3", "EM IE1").hp).toBeNull();
    expect(extractFromName("DRIVE 1HP / 2HP", "VFD").hp).toBeNull();
    expect(extractFromName("ABB MOTOR WITH SIEMENS KIT", null).brand).toBeNull();
  });
  it("does not take STAR DELTA for the maker, or a gear box's input flange for its own", () => {
    expect(extractFromName("SG L&T STAR DELTA STARTER 10HP", "STARTER STAR DELTA").brand).toBeNull();
    expect(extractFromName("PLC DELTA DVP", "PLC").brand).toBe("Delta");
    expect(extractFromName("GB ROTO 40 30:1 63B5", "Worm GB & HeliWorm")).toMatchObject({ flangeType: null, hp: null, attributes: { ratio: "30:1" } });
  });
  it("does not expand abbreviations", () => {
    expect(extractFromName("EM IE2 HM 0.50P4", "EM IE2").brand).toBeNull();
  });
});

describe("parsing", () => {
  const book = () => {
    const wb = XLSX.utils.book_new();
    const add = (name: string, rows: object[]) => XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), name);
    add("any name", [{ $Name: "A  item", $GUID: "g-1", $Parent: "\u0004 Primary", $Category: "\u0004 Not Applicable", $BaseUnits: "NO" }]);
    add("groups", [{ $Name: "G", $GUID: "gg-1", $Parent: "\u0004 Primary", $BaseUnits: "NO" }]);
    add("cats", [{ $Name: "C", $GUID: "c-1", $Parent: "\u0004 Primary" }]);
    return new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }));
  };
  it("finds sheets by their columns, treats Tally's markers as blank and keeps the name exactly", () => {
    const p = parseTallyWorkbook(XLSX, book());
    expect(p.errors).toEqual([]);
    expect(p.items[0]).toMatchObject({ name: "A  item", group: null, category: null, uom: "NO" });
    expect(p.groups).toEqual([{ guid: "gg-1", name: "G", parent: null }]);
    expect(p.categories).toEqual([{ guid: "c-1", name: "C", parent: null }]);
  });
  it("rejects a workbook without stock items", () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ Name: "x" }]), "s");
    expect(parseTallyWorkbook(XLSX, new Uint8Array(XLSX.write(wb, { type: "array", bookType: "xlsx" }))).errors.length).toBe(2);
  });
});

describe("hierarchy and inputs", () => {
  it("puts parents first and breaks loops and missing parents", () => {
    const warned: string[] = [];
    const out = orderNodes(
      [{ guid: "1", name: "child", parent: "root" }, { guid: "2", name: "root", parent: null }, { guid: "3", name: "a", parent: "b" }, { guid: "4", name: "b", parent: "a" }, { guid: "5", name: "lost", parent: "nope" }],
      (n) => warned.push(n),
    );
    expect(out.map((n) => n.name).indexOf("root")).toBeLessThan(out.map((n) => n.name).indexOf("child"));
    expect(out).toHaveLength(5);
    expect(warned).toHaveLength(2);
  });
  it("ignores malformed URL filters", () => {
    expect(productFilters({ category: "1; drop table", page: "-4", sort: "evil", hpMin: "abc" })).toMatchObject({ category: "", page: 1, sort: "name", hpMin: null });
  });
  it("never guesses between two categories of one name", () => {
    expect([...categoryIdsByName([{ id: "1", name: "A" }, { id: "2", name: "a " }, { id: "3", name: "B" }])]).toEqual([["b", "3"]]);
  });
});
