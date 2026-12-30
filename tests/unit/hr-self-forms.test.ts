import { describe, expect, it } from "vitest";
import { kpiAttainment, kpiPercent, overallScore, DIMENSIONS, quarterOf, unscored } from "@/lib/hr/self/scoring";
import { copyPermanentAddress, onboardingMissing } from "@/lib/hr/self/onboarding-spec";

describe("appraisal scoring", () => {
  it("weights total 100", () => {
    expect(DIMENSIONS.reduce((s, d) => s + d.weight, 0)).toBe(100);
  });

  it("caps each KPI at 100% and weights them", () => {
    expect(kpiPercent({ target: 10, actual: 20, weight: 1 })).toBe(100);
    expect(kpiPercent({ target: 10, actual: null, weight: 1 })).toBe(0);
    expect(kpiAttainment([{ target: 10, actual: 10, weight: 30 }, { target: 10, actual: 0, weight: 10 }])).toBe(75);
    expect(kpiAttainment([])).toBe(0);
  });

  it("totals only the management scores plus the computed KPI", () => {
    expect(overallScore({ goals: { self: 100, manager: 100 } }, 0)).toBe(0);
    expect(overallScore({ goals: { management: 50 } }, 100)).toBe(35);
    expect(unscored({})).toHaveLength(7);
  });

  it("uses calendar quarters", () => {
    expect(quarterOf("2026-12-28")).toEqual({ year: 2026, quarter: 4 });
  });
});

describe("onboarding", () => {
  it("copies the permanent address when marked the same", () => {
    expect(copyPermanentAddress({ same_as_permanent: "Yes", perm_city: "Pune" }).cur_city).toBe("Pune");
    expect(copyPermanentAddress({ same_as_permanent: "No", perm_city: "Pune" }).cur_city).toBeUndefined();
  });

  it("needs two complete emergency contacts", () => {
    const missing = onboardingMissing({ emergency: [{ name: "A", relation: "B", mobile: "1" }] });
    expect(missing.filter((m) => m.startsWith("Emergency Contacts"))).toHaveLength(3);
  });
});
