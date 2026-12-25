import { describe, expect, it } from "vitest";
import { gstinKey, possibleDuplicateKey } from "@/lib/masters/customer-keys";
import { findDuplicateGroups, isFlagged, type DuplicateReview } from "@/lib/masters/customer-duplicates";

// Every company here is made up.
const row = (id: string, name: string, gstin: string | null = null) => ({ id, name, gstin });

describe("possibleDuplicateKey", () => {
  it("ignores case, spaces, punctuation and bracketed text", () => {
    const k = possibleDuplicateKey("Made Up Steel");
    expect(possibleDuplicateKey("MADE-UP  steel.")).toBe(k);
    expect(possibleDuplicateKey("Made Up Steel (Surat)")).toBe(k);
    expect(possibleDuplicateKey("Made Up Steel [old account]")).toBe(k);
    expect(possibleDuplicateKey("Made Up (Surat) Steel")).toBe(k);
    expect(possibleDuplicateKey("Made Up Steel (unclosed")).toBe(k);
  });

  it("ignores a leading or trailing XXX", () => {
    const k = possibleDuplicateKey("Made Up Steel");
    expect(possibleDuplicateKey("XXX Made Up Steel")).toBe(k);
    expect(possibleDuplicateKey("Made Up Steel XXX")).toBe(k);
    expect(possibleDuplicateKey("xxx - Made Up Steel - xxx")).toBe(k);
    // Only at the ends: a word in the middle is part of the name.
    expect(possibleDuplicateKey("Made XXX Up Steel")).not.toBe(k);
  });

  it("ignores Pvt / Private / P. and Ltd / Limited", () => {
    const k = possibleDuplicateKey("Made Up Steel");
    for (const n of [
      "Made Up Steel Pvt Ltd",
      "Made Up Steel Pvt. Ltd.",
      "Made Up Steel Private Limited",
      "Made Up Steel P. Ltd",
      "Made Up Steel P Ltd",
      "Made Up Steel Limited",
      "Made Up Steel Pvt.Ltd",
      "XXX Made Up Steel Pvt Ltd (Old)",
    ]) {
      expect(possibleDuplicateKey(n), n).toBe(k);
    }
    // A different company is still different.
    expect(possibleDuplicateKey("Made Up Steels Pvt Ltd")).not.toBe(k);
  });

  it("returns null when nothing is left to compare", () => {
    expect(possibleDuplicateKey("")).toBeNull();
    expect(possibleDuplicateKey("XXX")).toBeNull();
    expect(possibleDuplicateKey("(nothing)")).toBeNull();
    expect(possibleDuplicateKey("Limited")).toBe("limited");
  });
});

describe("findDuplicateGroups", () => {
  it("groups GSTINs ignoring blanks, case and spaces", () => {
    const scan = findDuplicateGroups([
      row("a", "Made Up One", "24AAAAA0000A1Z5"),
      row("b", "Made Up Two", "24 aaaaa0000a1z5"),
      row("c", "Made Up Three", null),
      row("d", "Made Up Four", "  "),
      row("e", "Made Up Five", "27BBBBB1111B1Z5"),
    ]);
    expect(scan.groups).toEqual([{ kind: "gstin", key: gstinKey("24AAAAA0000A1Z5"), memberIds: ["a", "b"], review: null }]);
    expect(isFlagged(scan.byId.get("a"), "gstin")).toBe(true);
    expect(scan.byId.has("c")).toBe(false);
    expect(scan.byId.has("d")).toBe(false);
  });

  it("groups possible duplicate names", () => {
    const scan = findDuplicateGroups([
      row("a", "Made Up Steel Pvt Ltd"),
      row("b", "XXX MADE UP STEEL (Surat)"),
      row("c", "Made Up Iron"),
    ]);
    expect(scan.groups.map((g) => [g.kind, g.memberIds])).toEqual([["name", ["a", "b"]]]);
    expect(isFlagged(scan.byId.get("b"), "name")).toBe(true);
    expect(isFlagged(scan.byId.get("b"), "gstin")).toBe(false);
  });

  it("clears once the data is corrected — computed from the rows, never stored", () => {
    const before = findDuplicateGroups([row("a", "Made Up A", "24AAAAA0000A1Z5"), row("b", "Made Up B", "24AAAAA0000A1Z5")]);
    expect(before.groups).toHaveLength(1);
    const after = findDuplicateGroups([row("a", "Made Up A", "24AAAAA0000A1Z5"), row("b", "Made Up B", "27BBBBB1111B1Z5")]);
    expect(after.groups).toHaveLength(0);
  });

  it("a Not a duplicate covers its customers, and the group is flagged again when a new one joins", () => {
    const key = gstinKey("24AAAAA0000A1Z5")!;
    const review: DuplicateReview = { id: "r1", kind: "gstin", groupKey: key, memberIds: ["a", "b"], markedByName: "Made Up Checker", markedAt: "2026-12-01T00:00:00.000Z" };
    const two = findDuplicateGroups([row("a", "Made Up A", key), row("b", "Made Up B", key)], [review]);
    expect(two.groups[0]!.review).toEqual(review);
    expect(isFlagged(two.byId.get("a"))).toBe(false);

    const three = findDuplicateGroups([row("a", "Made Up A", key), row("b", "Made Up B", key), row("c", "Made Up C", key)], [review]);
    expect(three.groups[0]!.review).toBeNull();
    expect(isFlagged(three.byId.get("a"))).toBe(true);

    // A review of the other kind, or another key, covers nothing here.
    const other = findDuplicateGroups([row("a", "Made Up A", key), row("b", "Made Up B", key)], [{ ...review, kind: "name" }, { ...review, groupKey: "27BBBBB1111B1Z5" }]);
    expect(other.groups[0]!.review).toBeNull();
  });
});
