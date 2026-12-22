/**
 * What one machine punch does to a person's day: FIRST punch is "in", LAST is
 * "out" (attendance_logs holds one of each per day). Only rows the machine made
 * are ever moved; a punch entered in the app or by HR is left as it is.
 */
export const TAP_WINDOW_MS = 60_000;

export interface DayRow {
  loggedAt: Date;
  source: string;
}
export interface DayRows {
  in?: DayRow;
  out?: DayRow;
}
export interface PunchPlan {
  outcome: "recorded" | "duplicate_tap" | "not_needed";
  /** Rows to insert or move, by kind. */
  set: { in?: Date; out?: Date };
}

export function planPunch(day: DayRows, at: Date): PunchPlan {
  const t = at.getTime();
  const near = (row?: DayRow) => !!row && Math.abs(t - row.loggedAt.getTime()) < TAP_WINDOW_MS;
  if (near(day.in) || near(day.out)) return { outcome: "duplicate_tap", set: {} };

  const { in: first, out: last } = day;
  if (!first) {
    // An "out" with no "in" already exists: only an earlier punch can be its "in".
    if (last && t > last.loggedAt.getTime()) {
      return last.source === "device" ? { outcome: "recorded", set: { in: last.loggedAt, out: at } } : { outcome: "not_needed", set: {} };
    }
    return { outcome: "recorded", set: { in: at } };
  }
  if (t < first.loggedAt.getTime()) {
    // A late-arriving earlier punch (the machine was offline).
    if (first.source !== "device") return { outcome: "not_needed", set: {} };
    return { outcome: "recorded", set: last ? { in: at } : { in: at, out: first.loggedAt } };
  }
  if (!last) return { outcome: "recorded", set: { out: at } };
  if (last.source === "device" && t > last.loggedAt.getTime()) return { outcome: "recorded", set: { out: at } };
  return { outcome: "not_needed", set: {} };
}
