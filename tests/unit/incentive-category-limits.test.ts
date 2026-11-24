import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { SHARED_ALL_CATEGORIES_LIMIT, countsTowardsAllCategoriesLimits, hasAllCategoriesLimit, referenceTemplateFor, settingsFor, type CategoryCode } from "@/lib/incentives/rules-config/spec";
import { checkConfig } from "@/lib/incentives/rules-config/validate";
import { completeConfig } from "../fixtures/incentive-config";

// Each category's own limits, as confirmed: Category F has ONE monthly limit of its own (₹750 on F.1–F.4 together) and
// no all-categories limit; the ₹18,250 belongs to Category G alone, entered and approved in G's own version — never a
// template value, a default or a rule of the code, and never applied to Categories A–F. Pure: the catalogue, the
// templates and the source of Incentive Rules and the new calculations (the old engine is reported separately).
const ALL: readonly CategoryCode[] = ["A", "B", "C", "D", "E", "F", "G"];
const EIGHTEEN_250 = /18[,_]?250|1825000/;
const ROOT = resolve(__dirname, "../..");
const walk = (dir: string): string[] =>
  readdirSync(join(ROOT, dir)).flatMap((name) => {
    const rel = join(dir, name);
    return statSync(join(ROOT, rel)).isDirectory() ? walk(rel) : /\.(ts|tsx)$/.test(name) ? [rel] : [];
  });

describe("no shared ₹18,250 limit in Incentive Rules or the new calculations", () => {
  it("no category's template holds an all-categories amount, and no template value is ₹18,250", () => {
    for (const c of ALL) {
      const s = referenceTemplateFor(c).settings;
      expect(s["caps.perEmployeeAllCategoriesMonth"], c).toBeUndefined();
      expect(Object.entries(s).filter(([, v]) => v === 18_250_00), c).toEqual([]);
    }
  });
  it("no setting's label or help states ₹18,250, in any category", () => {
    for (const c of ALL) for (const d of settingsFor(c)) expect(`${d.label} ${d.help ?? ""}`, `${c} ${d.key}`).not.toMatch(EIGHTEEN_250);
  });
  it("the catalogue, its checks, the Incentive Rules and Incentive Management screens and the new engines hold no ₹18,250", () => {
    const files = [
      ...["lib/incentives/rules-config", "lib/incentives/categories", "lib/incentives/category-a", "lib/incentives/category-b", "lib/incentives/shared", "components/admin/master/incentive-rules", "components/incentive/manage", "app/(masters)/master-setup/incentive-rules"].flatMap(walk),
      ...["incentive-calc.ts", "incentive-calc-a.ts", "incentive-calc-b.ts", "incentive-calc-x.ts", "incentive-rules.ts", "incentive-manage.ts", "incentive-f-review.ts"].map((f) => join("lib/queries", f)),
    ];
    expect(files.length).toBeGreaterThan(30);
    expect(files.filter((f) => EIGHTEEN_250.test(readFileSync(join(ROOT, f), "utf8")))).toEqual([]);
  });
  it("a version with no all-categories amount has none: \"No limit\" or the approved amount must be chosen (nothing is assumed)", () => {
    for (const c of ["A", "B", "C", "D", "E"] as const) {
      const { missing } = checkConfig(referenceTemplateFor(c), { roles: ["both"], category: c });
      expect(missing.map((m) => m.where), c).toContain("caps.perEmployeeAllCategoriesMonth");
    }
  });
});

describe("which categories have, share and count towards an all-categories limit", () => {
  it("Categories A–E share one; Categories F and G have none; only A–E's amounts ever count — no limit across the whole tracker", () => {
    expect(ALL.filter(hasAllCategoriesLimit)).toEqual(["A", "B", "C", "D", "E"]);
    expect(SHARED_ALL_CATEGORIES_LIMIT).toEqual(["A", "B", "C", "D", "E"]);
    expect(ALL.filter(countsTowardsAllCategoriesLimits)).toEqual(["A", "B", "C", "D", "E"]);
    for (const k of ["caps.perEmployeeAllCategoriesMonth", "caps.allCategoriesPolicy", "caps.allCategoriesOrder"])
      for (const c of ["F", "G"] as const) expect(settingsFor(c).map((d) => d.key), `${c} ${k}`).not.toContain(k);
  });
  it("every category keeps its own monthly limit — required, configurable; F's template starts at ₹750, G's at nothing", () => {
    for (const c of ALL) expect(settingsFor(c).find((d) => d.key === "caps.perEmployeeCategoryMonth"), c).toMatchObject({ kind: "cap", required: true });
    expect(referenceTemplateFor("F").settings["caps.perEmployeeCategoryMonth"]).toBe(750_00);
    expect(referenceTemplateFor("G").settings["caps.perEmployeeCategoryMonth"]).toBeUndefined();
  });
});

describe("Category G's own monthly limit: unset until confirmed, never published incomplete, independent of A–F", () => {
  const ctxG = { roles: ["both"], category: "G" as const };
  const g = completeConfig({}, undefined, "G");
  const { "caps.perEmployeeCategoryMonth": _limit, ...unset } = g.settings;
  it("left unset (as the template leaves it), the version can be saved but not submitted or published — the reason says what's missing", () => {
    const { problems, missing } = checkConfig({ ...g, settings: unset }, ctxG);
    expect(problems).toEqual([]); // nothing wrong: a draft with it unset can be saved
    expect(missing).toEqual([{ section: "rounding", where: "caps.perEmployeeCategoryMonth", message: "Most a salesperson can earn from Category G in a month (Rounding and Limits) isn't set." }]);
  });
  it("complete once the approved amount (any amount: nothing is preset) or a deliberate \"No limit\" is entered", () => {
    for (const v of [18_250_00, 5_000_00, 1, "none"] as const) expect(checkConfig({ ...g, settings: { ...g.settings, "caps.perEmployeeCategoryMonth": v } }, ctxG), String(v)).toEqual({ problems: [], missing: [] });
    // A negative or fractional amount is refused outright.
    for (const v of [-1, 1.5] as const) expect(checkConfig({ ...g, settings: { ...g.settings, "caps.perEmployeeCategoryMonth": v } }, ctxG).problems.map((p) => p.where), String(v)).toEqual(["caps.perEmployeeCategoryMonth"]);
  });
  it("its help says it applies to Category G alone, that A–F never count towards it, and that no amount is assumed", () => {
    const help = settingsFor("G").find((d) => d.key === "caps.perEmployeeCategoryMonth")!.help!;
    expect(help).toMatch(/its ONLY limit: it applies to Category G's earnings alone; what Categories A–F earn never counts towards it, and Category G's earnings count towards no other category's limit/);
    expect(help).toMatch(/Leave it empty until the amount is confirmed: the version can be saved, but not submitted or published/);
    expect(help).toMatch(/No amount is assumed/);
  });
});
