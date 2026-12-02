import { STATUS_GROUP_LABEL, formatMinutes, type StatusGroup } from "@/lib/attendance/overview";
import type { AttendanceReportRow } from "@/lib/attendance/weekly-report";
import type { ToneColors } from "./theme";

/**
 * What the Monthly Attendance calendar's hover card says about one day.
 *
 * Pure, and built only from the row the Attendance Report already makes for that date
 * (`buildAttendanceReport`): the same graded day, the same label, the same "hours only with
 * both punches" rule and the same late / left-early flags. So the card can never disagree with
 * the report under the calendar or with the HR correction page, and nothing is re-graded here.
 */
export interface DayDetail {
  date: string;
  /** 0 = Sun … 6 = Sat. */
  weekday: number;
  /** The calendar's own word for the status (its legend label); "Upcoming" / "No record" for a day without one. */
  status: string;
  /** The grade's full name when it says more than the calendar's word: "Paid Leave", "Holiday Present"… */
  detail: string | null;
  /** The calendar's colours for this status; null for a day without one. */
  tone: ToneColors | null;
  /** Whether check-in / check-out mean anything for this day (worked, or expected to be). */
  showPunches: boolean;
  checkIn: string | null;
  checkOut: string | null;
  /** "8h 22m" — only when both punches exist, exactly as the Attendance Report shows it. */
  hours: string | null;
  /** A late mark that counts (not waived). */
  late: boolean;
  leftEarly: boolean;
  /** One plain line for a day with nothing to punch: holiday, weekly off, leave, comp off, upcoming. */
  note: string | null;
}

/**
 * Codes on which the day's punches are part of what the grade says: worked, half day, absent (no punch),
 * no check-out, worked on an off day, and a waived day (its punches are kept as they were).
 */
const PUNCH_CODES: ReadonlySet<string> = new Set(["P", "H/D", "A", "incomplete", "HP", "H-H/D", "WV"]);

const NOTE_BY_CODE: Record<string, string> = {
  H: "Holiday — no attendance needed.",
  "W/O": "Weekly off — no attendance needed.",
  PL: "Approved paid leave.",
  LWP: "Approved unpaid leave.",
  CO: "Comp-off day — no attendance needed.",
};

export function dayDetailFrom(row: AttendanceReportRow, toneOf: (g: StatusGroup) => ToneColors): DayDetail {
  const status = row.group ? STATUS_GROUP_LABEL[row.group] : row.label;
  const detail = row.code && row.label.toLowerCase() !== status.toLowerCase() ? row.label : null;
  const hasPunch = row.inAt != null || row.outAt != null;
  const showPunches = hasPunch || (row.code != null && PUNCH_CODES.has(row.code));
  let note: string | null = null;
  if (!showPunches) {
    if (row.code) note = NOTE_BY_CODE[row.code] ?? null;
    else note = row.future ? "Upcoming — not graded yet." : "No attendance record for this day.";
  }
  return {
    date: row.date,
    weekday: row.weekday,
    status,
    detail,
    tone: row.group ? toneOf(row.group) : null,
    showPunches,
    checkIn: row.inAt,
    checkOut: row.outAt,
    hours: row.workedMinutes > 0 ? formatMinutes(row.workedMinutes) : null,
    late: row.late && !row.lateWaived,
    leftEarly: row.leftEarly,
    note,
  };
}
