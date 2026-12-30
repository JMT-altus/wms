import { describe, expect, it } from "vitest";
import { composites, gateSummary, overall, readEvaluation, sectionByKey, sectionScore, suggestion, weightedScore } from "@/lib/hr/candidates/evaluation";
import { heuristicInsights } from "@/lib/hr/candidates/insights";
import { computeAnalytics, type AnalyticsRow } from "@/lib/hr/candidates/analytics";
import { ageOn, spanBetween } from "@/lib/hr/candidates/form";

const rate = (key: "B" | "C", value: number) => Object.fromEntries(sectionByKey(key).items.map((i) => [i.key, value]));

describe("evaluation scoring", () => {
  it("averages numeric ratings and ignores Can't Say", () => {
    const [a, b, c] = sectionByKey("B").items;
    expect(sectionScore({ [a!.key]: 8, [b!.key]: 7, [c!.key]: "cs" }, "B")).toBe(7.5);
    expect(sectionScore({}, "B")).toBeNull();
  });
  it("renormalises weights over rated, applicable sections", () => {
    expect(weightedScore({ B: 8, C: 5 }, "no")).toEqual({ score: 70, rated: 2, of: 10 });
    expect(weightedScore({ B: 10, M: 0 }, "no").score).toBe(100);
    expect(weightedScore({ B: 10, M: 0 }, "yes")).toEqual({ score: 48, rated: 2, of: 11 });
    expect(weightedScore({}, "").score).toBeNull();
  });
  it("flags a critical No until an exception is recorded", () => {
    const critical = sectionByKey("A").items[0]!;
    const e = readEvaluation({ gates: { [critical.key]: "no" }, ratings: rate("B", 9) });
    expect(gateSummary(e).flagged).toBe(true);
    expect(suggestion(e)).toBe("Reject");
    const waived = { ...e, exceptions: "Agreed by management" };
    expect(gateSummary(waived).flagged).toBe(false);
    expect(suggestion(waived)).toBe("Strong Hire");
  });
  it("builds composites and deterministic insights", () => {
    const e = readEvaluation({ ratings: { ...rate("B", 8), ...rate("C", 3) } });
    expect(overall(e).score).toBe(63);
    expect(composites(e).character).toEqual({ average: 3, strength: 0, weakness: 100 });
    const ctx = { position: "Developer", functionName: "", currentSalary: "", now: "2026-01-01T00:00:00Z" };
    const insights = heuristicInsights(e, ctx);
    expect(insights).toEqual(heuristicInsights(e, ctx));
    expect(insights.summary).toBe("Developer: weighted interview score 63/100 with 1 clear strength(s) and 1 concern(s).");
  });
});

describe("hiring analytics", () => {
  const row = (stage: AnalyticsRow["stage"], extra: Partial<AnalyticsRow> = {}): AnalyticsRow => ({
    stage, position: "Developer", formData: {}, formStatus: "draft", evaluation: {}, management: {}, createdAt: new Date("2026-03-05T06:00:00Z"), ...extra,
  });
  it("computes rates from real rows", () => {
    const a = computeAnalytics([
      row("hired", { evaluation: { ratings: rate("B", 8), gut: 6 }, formData: { source: "Other", _startedAt: "2026-03-01T00:00:00Z", _submittedAt: "2026-03-03T00:00:00Z" } }),
      row("rejected", { evaluation: { ratings: rate("B", 4), narrative: { reason: "Weak English" } } }),
      row("shortlisted"),
      row("new", { position: null }),
    ]);
    expect(a).toMatchObject({ total: 4, interviews: 2, hireRate: 50, rejectRate: 50, avgScore: 60, avgGut: 6, inPipeline: 2 });
    expect(a.offer.pct).toBe(50);
    expect(a.completion).toEqual({ days: 2, forms: 1 });
    expect(a.rejections).toEqual([{ reason: "Weak English", count: 1 }]);
    expect(a.trend).toEqual([{ month: "2026-03", count: 2, avg: 60 }]);
  });
  it("handles an empty table", () => {
    expect(computeAnalytics([])).toMatchObject({ total: 0, hireRate: null, avgScore: null, trend: [] });
  });
});

describe("form arithmetic", () => {
  it("works out age and service length", () => {
    expect(ageOn("2000-06-15", "2026-06-14")).toBe("25");
    expect(spanBetween("2024-01-10", "2025-03-09")).toBe("1 yr 1 mo");
    expect(spanBetween("2025-01-01", "2024-01-01")).toBe("—");
  });
});
