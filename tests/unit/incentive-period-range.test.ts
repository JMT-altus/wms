import { describe, expect, it } from "vitest";
import { MAX_RANGE_MONTHS, coverage, coverageLabel, daysInMonth, inPeriod, isCalendarDay, monthEndOf, monthsTouched, rangeLabel, readOptionalPeriod, readPeriod, readRange } from "@/lib/incentives/period-range";
import { monthParam, optionalMonth } from "@/components/incentive/manage/params";

// A custom date range beside the month on Incentive Management's screens — pure. A range never makes a new period: it
// selects the calendar months it touches, each shown whole, as calculated.
const TODAY = "2026-11-23";
const ok = (from: string, to: string) => {
  const r = readRange(from, to);
  if (!r.ok) throw new Error(r.error);
  return r.range;
};

describe("reading a date range (inclusive From and To)", () => {
  it("a single day: one month, that day only", () => {
    const r = ok("2026-11-01", "2026-11-01");
    expect(r).toEqual({ from: "2026-11-01", to: "2026-11-01", months: ["2026-11-01"] });
    expect(coverage("2026-11-01", r)).toEqual({ from: "2026-11-01", to: "2026-11-01", whole: false });
    expect(rangeLabel(r)).toBe("01 Nov 2026");
  });
  it("several days inside one month: that month, the part covered named", () => {
    const r = ok("2026-11-01", "2026-11-15");
    expect(r.months).toEqual(["2026-11-01"]);
    expect(coverageLabel("2026-11-01", r)).toBe("01 Nov 2026 – 15 Nov 2026 of it");
    expect(rangeLabel(r)).toBe("01 Nov 2026 – 15 Nov 2026");
  });
  it("the whole month, first to last day, is the whole month", () => {
    expect(coverage("2026-11-01", ok("2026-11-01", "2026-11-30"))).toEqual({ from: "2026-11-01", to: "2026-11-30", whole: true });
    expect(coverageLabel("2026-02-01", ok("2026-02-01", "2026-02-28"))).toBe("the whole month");
  });
  it("two months: both, each with its own part", () => {
    const r = ok("2026-10-20", "2026-11-10");
    expect(r.months).toEqual(["2026-10-01", "2026-11-01"]);
    expect(coverage("2026-10-01", r)).toEqual({ from: "2026-10-20", to: "2026-10-31", whole: false });
    expect(coverage("2026-11-01", r)).toEqual({ from: "2026-11-01", to: "2026-11-10", whole: false });
  });
  it("three months (and across a year end): the middle one whole", () => {
    const r = ok("2026-11-15", "2027-01-05");
    expect(r.months).toEqual(["2026-11-01", "2026-12-01", "2027-01-01"]);
    expect(coverage("2026-12-01", r).whole).toBe(true);
    expect(coverage("2027-01-01", r)).toEqual({ from: "2027-01-01", to: "2027-01-05", whole: false });
  });
  it("month ends and leap years: 29 February 2028 exists, 29 February 2027 and 31 November don't", () => {
    expect([daysInMonth(2028, 2), daysInMonth(2027, 2), daysInMonth(2026, 11), daysInMonth(2026, 12), daysInMonth(2000, 2), daysInMonth(1900, 2)]).toEqual([29, 28, 30, 31, 29, 28]);
    expect(monthEndOf("2028-02-10")).toBe("2028-02-29");
    expect(isCalendarDay("2028-02-29")).toBe(true);
    for (const bad of ["2027-02-29", "2026-11-31", "2026-13-01", "2026-00-10", "2026-11-00", "26-11-01", "2026/11/01", ""]) expect(isCalendarDay(bad), bad).toBe(false);
    const leap = ok("2028-02-28", "2028-03-01");
    expect(leap.months).toEqual(["2028-02-01", "2028-03-01"]);
    expect(coverage("2028-02-01", leap)).toEqual({ from: "2028-02-28", to: "2028-02-29", whole: false });
    expect(coverage("2028-02-01", ok("2028-02-01", "2028-02-29")).whole).toBe(true);
    expect(readRange("2027-02-29", "2027-03-05")).toEqual({ ok: false, error: "The From date (2027-02-29) isn't a calendar date." });
    expect(coverage("2026-01-01", ok("2026-01-31", "2026-02-01"))).toEqual({ from: "2026-01-31", to: "2026-01-31", whole: false });
  });
  it("From after To, missing dates, malformed dates and too long a range are refused with the reason", () => {
    expect(readRange("2026-11-15", "2026-11-01")).toEqual({ ok: false, error: "The From date must be on or before the To date." });
    expect(readRange(undefined, "2026-11-01")).toEqual({ ok: false, error: "Choose both a From date and a To date for a date range." });
    expect(readRange("2026-11-01", "  ")).toEqual({ ok: false, error: "Choose both a From date and a To date for a date range." });
    expect(readRange("2026-11-01", "2026-11-31")).toEqual({ ok: false, error: "The To date (2026-11-31) isn't a calendar date." });
    expect(readRange("2026-01-01", "2026-12-31").ok).toBe(true); // 12 months
    expect(readRange("2026-01-01", "2027-01-01")).toEqual({ ok: false, error: `A date range can touch at most ${MAX_RANGE_MONTHS} calendar months (this one touches 13).` });
  });
  it("months touched are each listed once, in order", () => {
    expect(monthsTouched("2026-01-31", "2026-03-01")).toEqual(["2026-01-01", "2026-02-01", "2026-03-01"]);
    const all = ok("2026-01-01", "2026-12-31").months;
    expect(new Set(all).size).toBe(12);
  });
});

describe("the month stays exactly as it was", () => {
  it("without period=range a screen reads the month exactly as before (monthParam): the same month, the same default", () => {
    for (const m of [undefined, "2026-11", "2026-01", "2025-12", "2026-1", "bad", "2026-11-05", ""]) {
      expect(readPeriod({ month: m }, TODAY), String(m)).toEqual({ kind: "month", month: monthParam(m, TODAY) });
      expect(readPeriod({ month: m, from: "2026-01-01", to: "2026-02-01" }, TODAY), "range fields alone change nothing").toEqual({ kind: "month", month: monthParam(m, TODAY) });
    }
    for (const m of [undefined, "2026-11", "bad", ""]) {
      const p = readOptionalPeriod({ month: m });
      expect(p && p.kind === "month" ? p.month : p, String(m)).toBe(optionalMonth(m));
    }
  });
  it("period=range with a valid range is the range; with an invalid one, the month is shown instead, with the reason", () => {
    expect(readPeriod({ period: "range", from: "2026-11-01", to: "2026-11-15", month: "2026-10" }, TODAY)).toEqual({ kind: "range", range: { from: "2026-11-01", to: "2026-11-15", months: ["2026-11-01"] } });
    expect(readPeriod({ period: "range", from: "2026-11-15", to: "2026-11-01", month: "2026-10" }, TODAY)).toEqual({ kind: "invalid", error: "The From date must be on or before the To date.", month: "2026-10-01" });
    expect(readPeriod({ period: "range" }, TODAY)).toEqual({ kind: "invalid", error: "Choose both a From date and a To date for a date range.", month: "2026-11-01" });
    expect(readOptionalPeriod({ period: "range", from: "2026-11-01", to: "2026-12-02" })).toEqual({ kind: "range", range: { from: "2026-11-01", to: "2026-12-02", months: ["2026-11-01", "2026-12-01"] } });
  });
  it("which rows a period shows: the month, the months a range touches, or every month", () => {
    const r = ok("2026-10-20", "2026-11-10");
    expect(["2026-09-01", "2026-10-01", "2026-11-01", "2026-12-01"].filter((m) => inPeriod(m, { range: r }))).toEqual(["2026-10-01", "2026-11-01"]);
    expect(inPeriod("2026-11-01", { month: "2026-11-01" })).toBe(true);
    expect(inPeriod("2026-10-01", { month: "2026-11-01" })).toBe(false);
    expect(inPeriod("2020-01-01", {})).toBe(true);
    expect(inPeriod("2026-11-01", { month: null, range: null })).toBe(true);
  });
});
