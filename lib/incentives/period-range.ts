/**
 * A period chosen on an Incentive Tracker screen: one MONTH (as before — unchanged), or a custom DATE RANGE (From and
 * To, inclusive). Pure.
 *
 * Every incentive category is calculated per CALENDAR MONTH (Incentive Rules: "Calculation period — calendar month",
 * the only choice): thresholds, slabs, minimums and limits apply to a month's total, and a month is calculated,
 * approved, released and paid as one record. A date range is therefore never a new period and never splits a month:
 * it selects the calendar months it touches, and each month is shown exactly as calculated — once — with how much of it
 * the range covers. Nothing is prorated. Rules versions take effect on the first day of a month (publication refuses
 * any other day), so one version applies to every day of a month: the version in force for each month is the version
 * for each of its dates.
 *
 * Dates are plain calendar dates in the business's own timezone (India): "yyyy-mm-dd", compared as such — no time of
 * day, so no timezone shift.
 */

export interface DateRange {
  /** First day, inclusive (yyyy-mm-dd). */
  from: string;
  /** Last day, inclusive (yyyy-mm-dd). */
  to: string;
  /** Every calendar month the range touches, oldest first (yyyy-mm-01). */
  months: string[];
}

/** What a screen shows: a month (the existing behaviour), a valid range, or a range that can't be used (with the month shown instead). */
export type PeriodSelection =
  | { kind: "month"; month: string }
  | { kind: "range"; range: DateRange }
  | { kind: "invalid"; error: string; month: string };

/** The most calendar months one range may touch (each is read and shown in full). */
export const MAX_RANGE_MONTHS = 12;

/** A real calendar date (yyyy-mm-dd): 2028-02-29 is one, 2027-02-29 and 2026-11-31 aren't. */
export function isCalendarDay(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split("-").map(Number) as [number, number, number];
  if (m < 1 || m > 12 || d < 1) return false;
  return d <= daysInMonth(y, m);
}

/** Days in a calendar month (leap years included: February 2028 has 29). */
export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

const monthStart = (day: string) => `${day.slice(0, 7)}-01`;
const nextMonth = (m: string) => {
  const [y, mo] = m.split("-").map(Number) as [number, number];
  return mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, "0")}-01`;
};
/** The last day of a month (yyyy-mm-dd), from any day of it. */
export function monthEndOf(day: string): string {
  const [y, m] = day.split("-").map(Number) as [number, number];
  return `${day.slice(0, 7)}-${String(daysInMonth(y, m)).padStart(2, "0")}`;
}

/** Every calendar month an inclusive range touches, oldest first (yyyy-mm-01). */
export function monthsTouched(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = monthStart(from); m <= monthStart(to); m = nextMonth(m)) out.push(m);
  return out;
}

/** Why a range can't be used, or the range. */
export function readRange(from: string | undefined, to: string | undefined): { ok: true; range: DateRange } | { ok: false; error: string } {
  const f = (from ?? "").trim();
  const t = (to ?? "").trim();
  if (!f || !t) return { ok: false, error: "Choose both a From date and a To date for a date range." };
  if (!isCalendarDay(f)) return { ok: false, error: `The From date (${f}) isn't a calendar date.` };
  if (!isCalendarDay(t)) return { ok: false, error: `The To date (${t}) isn't a calendar date.` };
  if (f > t) return { ok: false, error: "The From date must be on or before the To date." };
  const months = monthsTouched(f, t);
  if (months.length > MAX_RANGE_MONTHS) return { ok: false, error: `A date range can touch at most ${MAX_RANGE_MONTHS} calendar months (this one touches ${months.length}).` };
  return { ok: true, range: { from: f, to: t, months } };
}

const MONTH = /^\d{4}-\d{2}$/;

/**
 * The period a screen shows, from its address: `period=range&from=&to=` for a date range, otherwise `month=yyyy-mm`
 * exactly as before (the current month when absent or malformed — the existing default).
 */
export function readPeriod(p: { period?: string; month?: string; from?: string; to?: string }, today: string): PeriodSelection {
  const month = p.month && MONTH.test(p.month) ? `${p.month}-01` : `${today.slice(0, 7)}-01`;
  if (p.period !== "range") return { kind: "month", month };
  const r = readRange(p.from, p.to);
  return r.ok ? { kind: "range", range: r.range } : { kind: "invalid", error: r.error, month };
}

/** The same for a screen whose month is optional (blank: every month): null when no period is chosen. */
export function readOptionalPeriod(p: { period?: string; month?: string; from?: string; to?: string }): PeriodSelection | null {
  if (p.period === "range") {
    const r = readRange(p.from, p.to);
    const month = p.month && MONTH.test(p.month) ? `${p.month}-01` : null;
    return r.ok ? { kind: "range", range: r.range } : month ? { kind: "invalid", error: r.error, month } : { kind: "invalid", error: r.error, month: "" };
  }
  return p.month && MONTH.test(p.month) ? { kind: "month", month: `${p.month}-01` } : null;
}

/** The part of a month a range covers (inclusive), and whether that is the whole month. */
export function coverage(month: string, range: Pick<DateRange, "from" | "to">): { from: string; to: string; whole: boolean } {
  const first = monthStart(month);
  const last = monthEndOf(first);
  const from = range.from > first ? range.from : first;
  const to = range.to < last ? range.to : last;
  return { from, to, whole: from === first && to === last };
}

/** Whether a month (any day of it) is one the period shows: the month itself, or one a range touches. */
export function inPeriod(month: string, p: { month?: string | null; range?: DateRange | null }): boolean {
  if (p.range) return p.range.months.includes(monthStart(month));
  if (p.month) return monthStart(month) === monthStart(p.month);
  return true;
}

const DAY = new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
const MON = new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });
export const fmtDate = (day: string) => DAY.format(new Date(`${day}T00:00:00Z`));
export const fmtMonthLong = (month: string) => MON.format(new Date(`${monthStart(month)}T00:00:00Z`));
/** "01 Nov 2026 – 15 Nov 2026" (one day: "01 Nov 2026"). */
export const rangeLabel = (r: Pick<DateRange, "from" | "to">) => (r.from === r.to ? fmtDate(r.from) : `${fmtDate(r.from)} – ${fmtDate(r.to)}`);
/** How much of a month a range covers, in words: "the whole month" or "01 Nov 2026 – 15 Nov 2026 of it". */
export function coverageLabel(month: string, r: Pick<DateRange, "from" | "to">): string {
  const c = coverage(month, r);
  return c.whole ? "the whole month" : `${rangeLabel(c)} of it`;
}

/** The address of a screen for a range (the existing month parameter left as it was, for the Month mode). */
export function rangeQuery(r: Pick<DateRange, "from" | "to">): string {
  return `period=range&from=${r.from}&to=${r.to}`;
}
