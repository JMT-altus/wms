/**
 * The Commitments page's "expected payment" periods. Pure; dates are "yyyy-mm-dd" business dates (Asia/Kolkata, as
 * the page's `today`), which compare as text. Calendar arithmetic is done in UTC so no time zone can shift a day.
 *
 *   Tomorrow               the next calendar day
 *   In 3 / 15 / 30 Days    the next N calendar days after today (today not included)
 *   This Week              Monday to Sunday of the current week
 *   This Month             the 1st to the last day of the current month
 *   Custom Date Range      the two chosen dates, both included
 */
export const PERIODS = [
  ["tomorrow", "Tomorrow"],
  ["in3", "In 3 Days"],
  ["week", "This Week"],
  ["in15", "In 15 Days"],
  ["month", "This Month"],
  ["in30", "In 30 Days"],
] as const;

export type PeriodKey = (typeof PERIODS)[number][0];

export interface DateRange {
  from: string;
  to: string;
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function periodRange(key: PeriodKey, today: string): DateRange {
  const tomorrow = addDays(today, 1);
  switch (key) {
    case "tomorrow":
      return { from: tomorrow, to: tomorrow };
    case "in3":
      return { from: tomorrow, to: addDays(today, 3) };
    case "in15":
      return { from: tomorrow, to: addDays(today, 15) };
    case "in30":
      return { from: tomorrow, to: addDays(today, 30) };
    case "week": {
      const monday = addDays(today, -((new Date(`${today}T00:00:00Z`).getUTCDay() + 6) % 7));
      return { from: monday, to: addDays(monday, 6) };
    }
    case "month": {
      const [y, m] = today.split("-").map(Number) as [number, number];
      return { from: `${today.slice(0, 8)}01`, to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) };
    }
  }
}

export const inRange = (date: string | null, r: DateRange): boolean => date !== null && date >= r.from && date <= r.to;
