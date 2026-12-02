import { describe, expect, it } from "vitest";
import { computeDayCode, decideCheckoutNotification } from "@/lib/attendance/status";
import { resolveShiftSettings, scheduleOn, SHIFT_SETTINGS_EARLIEST_DATE, type WorkShifts } from "@/lib/attendance/shift-settings";
import type { PolicyChange } from "@/lib/attendance/policy";
import type { AttendanceSchedule } from "@/lib/attendance/schedule";
import type { DayRow } from "@/lib/queries/attendance-status";
import { applyWaiver } from "@/lib/attendance/waiver";
import { computeOverview } from "@/lib/attendance/overview";
import { computeSalary } from "@/lib/salary/compute";

// Approved rule (2 Dec 2026): a check-in after the configured shift start + check-in grace is LATE, even when the
// employee then completes the configured full-day hours. Late arrival, early departure and the day's credit are
// independent. Every business value below is TEST DATA fed through the real Attendance Settings path (effective-dated
// work shifts and grace, resolveShiftSettings → scheduleOn); nothing is hardcoded in the production calculation.
const POLICY = { start: "10:00", end: "19:00", workingHours: 9, checkInGraceMinutes: 15, checkOutGraceMinutes: 15 } as const;
const EMP = "00000000-0000-4000-8000-000000000001";
const shifts: WorkShifts = {
  shifts: [{ id: "general", name: "General", start: POLICY.start, end: POLICY.end, workingHours: POLICY.workingHours, active: true, isDefault: true, employeeIds: [], departmentIds: [] }],
};
const saved = new Date("2026-03-20T09:00:00Z");
const changes: PolicyChange[] = [
  { key: "work_shifts", value: shifts as unknown as PolicyChange["value"], effectiveFrom: SHIFT_SETTINGS_EARLIEST_DATE, createdAt: saved },
  { key: "check_in_grace", value: { enabled: true, minutes: POLICY.checkInGraceMinutes } as unknown as PolicyChange["value"], effectiveFrom: SHIFT_SETTINGS_EARLIEST_DATE, createdAt: saved },
  { key: "check_out_grace", value: { enabled: true, minutes: POLICY.checkOutGraceMinutes } as unknown as PolicyChange["value"], effectiveFrom: SHIFT_SETTINGS_EARLIEST_DATE, createdAt: saved },
];
/** The company times (org settings) that apply where no shift setting is in force — deliberately different, so it is visible which one graded a day. */
const LEGACY: AttendanceSchedule = { lateAfter: "10:50", earlyBefore: "18:30", fullDayMinutes: 540, halfDayMinutes: 300 };
const employee = { id: EMP, attLateAfter: null as string | null, attEarlyBefore: null as string | null };
const scheduleFor = (date: string, emp = employee) => scheduleOn(resolveShiftSettings(changes, date), LEGACY, emp, []);
const WORKDAY = { isWeeklyOff: false };
const DAY = "2026-04-06"; // a Monday on or after the 1 April 2026 settings
const grade = (inAt: string, outAt: string | null, date = DAY, emp = employee) => computeDayCode({ inAt, outAt }, scheduleFor(date, emp), WORKDAY, "23:59");

describe("the schedule comes from the configured Attendance Settings (effective 1 April 2026)", () => {
  it("late after = shift start + check-in grace; early before = shift end − check-out grace; full day = the shift's working hours", () => {
    expect(scheduleFor(DAY)).toMatchObject({ lateAfter: "10:15", earlyBefore: "18:44", fullDayMinutes: 540, halfDayMinutes: LEGACY.halfDayMinutes });
  });
});

describe("late arrival, early departure and the day's credit are independent (shift 10:00–19:00, 15 min grace each way, 9 h)", () => {
  it.each([
    // check-in, check-out, code, late, left early, why
    ["10:00", "19:00", "P", false, false, "on time, full day"],
    ["10:15", "19:00", "P", false, false, "check-in grace boundary: exactly shift start + grace is on time"],
    ["10:16", "19:00", "P", true, false, "one minute past the grace: late (8 h 44 m worked, still Present)"],
    ["10:30", "19:30", "P", true, false, "late, and the full 9 h worked: STILL late"],
    ["11:00", "20:00", "P", true, false, "late, and the full 9 h worked: STILL late"],
    ["10:00", "18:44", "P", false, true, "one minute before shift end − grace: early departure"],
    ["10:00", "18:45", "P", false, false, "check-out grace boundary: exactly shift end − grace is not early"],
    ["10:30", "18:30", "P", true, true, "late and early, each on its own"],
  ] as const)("in %s, out %s → %s, late %s, early %s (%s)", (inAt, outAt, code, late, leftEarly, _why) => {
    const r = grade(inAt, outAt);
    expect(r).toMatchObject({ code, dayValue: 1, late, leftEarly, lateWaived: false });
  });

  it("completing the configured full-day hours never removes the late mark, and no 'late waived' message is sent", () => {
    for (const [inAt, outAt] of [["10:30", "19:30"], ["11:00", "20:00"], ["10:16", "20:00"]] as const) {
      const r = grade(inAt, outAt);
      expect(r.workedMinutes).toBeGreaterThanOrEqual(scheduleFor(DAY).fullDayMinutes);
      expect(r.late, `${inAt}–${outAt}`).toBe(true);
      expect(r.lateWaived, `${inAt}–${outAt}`).toBe(false);
      expect(decideCheckoutNotification({ inAt, outAt, sched: scheduleFor(DAY) }), `${inAt}–${outAt}`).toBeNull();
    }
  });

  it("an early departure is not affected by being on time or late, and a late arrival is not affected by leaving on time", () => {
    expect(grade("10:00", "18:30")).toMatchObject({ late: false, leftEarly: true });
    expect(grade("10:45", "19:00")).toMatchObject({ late: true, leftEarly: false });
  });

  it("the full-day / half-day credit is unchanged: below the half-day hours is still a half day, late or not", () => {
    expect(grade("10:30", "14:00")).toMatchObject({ code: "H/D", dayValue: 0.5, late: true });
    expect(grade("10:00", "14:00")).toMatchObject({ code: "H/D", dayValue: 0.5, late: false });
  });

  it("a late check-in is already late before check-out", () => {
    expect(grade("10:16", null)).toMatchObject({ code: "incomplete", late: true, lateWaived: false });
  });
});

describe("effective dates and overrides are respected", () => {
  it("from 1 April 2026 the configured shift and grace apply; before it, the earlier company times still grade the day", () => {
    expect(grade("10:30", "19:30", "2026-04-01")).toMatchObject({ late: true });
    expect(scheduleFor("2026-03-31")).toMatchObject({ lateAfter: LEGACY.lateAfter, earlyBefore: LEGACY.earlyBefore });
    expect(grade("10:30", "19:30", "2026-03-31")).toMatchObject({ late: false }); // before 10:50 under the earlier times
    expect(grade("10:51", "20:00", "2026-03-31")).toMatchObject({ late: true, lateWaived: false }); // and late there too, despite 9 h
  });

  it("an employee's own late/early times still win over the shift", () => {
    const own = { ...employee, attLateAfter: "11:00", attEarlyBefore: "17:59" };
    expect(grade("10:30", "18:00", DAY, own)).toMatchObject({ late: false, leftEarly: false });
    expect(grade("11:01", "18:00", DAY, own)).toMatchObject({ late: true });
  });
});

describe("leave, holidays, weekly offs and HR waivers are unchanged", () => {
  const sched = scheduleFor(DAY);
  it("approved leave and comp-off carry no late mark; a non-worked holiday or weekly off is a plain credit", () => {
    expect(computeDayCode({ inAt: "11:00", outAt: "20:00" }, sched, { isWeeklyOff: false, leave: "paid" }, "23:59")).toMatchObject({ code: "PL", late: false });
    expect(computeDayCode({ inAt: null, outAt: null }, sched, { isWeeklyOff: false, compOffRedeemed: true }, "23:59")).toMatchObject({ code: "CO", late: false });
    expect(computeDayCode({ inAt: null, outAt: null }, sched, { isWeeklyOff: true }, "23:59")).toMatchObject({ code: "W/O", dayValue: 1 });
    expect(computeDayCode({ inAt: null, outAt: null }, sched, { isWeeklyOff: false, isHoliday: true }, "23:59")).toMatchObject({ code: "H", dayValue: 1 });
  });

  it("an active HR waiver still excuses a late day completely (WV, no late mark)", () => {
    expect(applyWaiver(grade("11:00", "20:00"))).toMatchObject({ code: "WV", dayValue: 1, late: false, leftEarly: false, lateWaived: false });
  });
});

describe("the existing salary deduction rule consumes the late marks unchanged", () => {
  // Three late, full-day April days — each used to be waived, so they cost nothing; now each is a late mark, and the
  // existing rule (every 3rd late in a month → ½ day) applies to them. The rule itself is not touched.
  const days: DayRow[] = ["2026-04-06", "2026-04-07", "2026-04-08"].map((logDate) => {
    const r = computeDayCode({ inAt: "10:30", outAt: "19:30" }, scheduleFor(logDate), WORKDAY, "23:59");
    return { logDate, weekday: 1, inAt: "10:30", outAt: "19:30", isWeeklyOff: false, code: r.code, dayValue: r.dayValue, late: r.late, leftEarly: r.leftEarly, lateWaived: r.lateWaived, workedMinutes: r.workedMinutes };
  });

  it("the attendance overview counts them toward its late deduction", () => {
    const kpis = computeOverview(days, { start: "2026-04-01", end: "2026-04-30" }, 540);
    expect(kpis.lostBreakdown.lateDeduction).toBe(0.5);
    expect(kpis.graceCondoned).toBe(0);
  });

  it("the salary computation, given the late-mark count the salary run reads (late and not waived), deducts ½ day", () => {
    const lateMarks = days.filter((d) => d.late && !d.lateWaived).length;
    expect(lateMarks).toBe(3);
    const pay = computeSalary({ annualCtc: 360000, payableDays: 30, daysInMonth: 30, ptExempt: true, tdsMonthly: 0, lateMarksInMonth: lateMarks, advances: 0, pendingBalanceIn: 0 });
    expect(pay.lateDeductionDays).toBe(0.5);
  });
});
