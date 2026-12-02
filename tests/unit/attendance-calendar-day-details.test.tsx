// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MonthCalendar } from "@/components/attendance/overview/month-calendar";
import { dayDetailFrom } from "@/components/attendance/overview/day-details-model";
import { buildAttendanceReport } from "@/lib/attendance/weekly-report";
import { formatMinutes } from "@/lib/attendance/overview";
import { TONE } from "@/components/attendance/overview/theme";
import type { DayRow } from "@/lib/queries/attendance-status";

// The Employees Attendance page's Monthly Attendance calendar: pointing at (or tapping) a date shows that day's
// attendance details — built from the Attendance Report's own row for the date, so nothing is graded twice.

beforeAll(() => {
  // jsdom lacks these; the shared Radix popover (floating-ui) and pointer handling need them.
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  if (!("PointerEvent" in window)) {
    class PointerEventShim extends MouseEvent {
      pointerType: string;
      constructor(type: string, init: PointerEventInit = {}) {
        super(type, init);
        this.pointerType = init.pointerType ?? "";
      }
    }
    (window as unknown as { PointerEvent: unknown }).PointerEvent = PointerEventShim;
  }
});
afterEach(cleanup);

function day(logDate: string, over: Partial<DayRow> = {}): DayRow {
  return {
    logDate, weekday: new Date(`${logDate}T00:00:00Z`).getUTCDay(), inAt: "10:00", outAt: "19:00",
    isWeeklyOff: false, code: "P", dayValue: 1, late: false, leftEarly: false, lateWaived: false, workedMinutes: 540, ...over,
  };
}
const none = { inAt: null, outAt: null, workedMinutes: 0 };
const today = "2026-10-20";
const days: DayRow[] = [
  day("2026-10-01"), // on time, full day
  day("2026-10-02", { code: "H", dayValue: 1, ...none }), // holiday
  day("2026-10-04", { code: "W/O", isWeeklyOff: true, ...none }), // Sunday
  day("2026-10-05", { code: "H/D", dayValue: 0.5, inAt: "10:44", outAt: "15:00", workedMinutes: 256, late: true }),
  day("2026-10-06", { code: "A", dayValue: 0, ...none }),
  // No check-out: the grader measured to the end of the day — the card must NOT present that as hours worked.
  day("2026-10-07", { code: "incomplete", dayValue: 0, inAt: "10:30", outAt: null, workedMinutes: 300 }),
  day("2026-10-08", { inAt: "10:00", outAt: "18:30", workedMinutes: 510, leftEarly: true }),
  day("2026-10-09", { inAt: "10:30", outAt: "19:30", workedMinutes: 540, late: true }), // late even after a full day
  day("2026-10-12", { code: "PL", ...none }),
  day("2026-10-13", { code: "LWP", dayValue: 0, ...none }),
  day("2026-10-14", { code: "CO", ...none }),
  day("2026-10-15", { inAt: "10:40", outAt: "19:40", late: true, lateWaived: true }), // an older, waived late
  day("2026-10-16", { code: "HP", dayValue: 2, inAt: "10:05", outAt: "19:05" }), // worked on an off day
];

const calendar = (props: Partial<Parameters<typeof MonthCalendar>[0]> = {}) =>
  render(<MonthCalendar days={days} year={2026} month={10} today={today} prevHref="/a" nextHref="/b" todayHref="/c" dayDetails {...props} />);
const cell = (date: string) => document.querySelector(`button[data-date="${date}"]`) as HTMLButtonElement;
const hover = (el: Element) => fireEvent.pointerEnter(el, { pointerType: "mouse" });
const unhover = (el: Element) => fireEvent.pointerLeave(el, { pointerType: "mouse" });
const tap = (el: Element) => {
  fireEvent.pointerDown(el, { pointerType: "touch" });
  fireEvent.click(el, { detail: 1 });
};
const card = () => screen.queryByTestId("day-details");
const sleep = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));
async function openOn(date: string) {
  hover(cell(date));
  return screen.findByTestId("day-details");
}
const text = (id: string) => within(card()!).queryByTestId(id)?.textContent ?? null;

describe("hover", () => {
  it("pointing at a date shows its details; moving away hides them", async () => {
    calendar();
    expect(card()).toBeNull();
    await openOn("2026-10-01");
    expect(text("day-details-date")).toBe("Thu, 01/10/26");
    expect(text("day-details-status")).toBe("Present");
    unhover(cell("2026-10-01"));
    await waitFor(() => expect(card()).toBeNull());
  });

  it("stays open while the pointer moves from the date onto the card, and closes when it leaves the card", async () => {
    calendar();
    const c = await openOn("2026-10-01");
    unhover(cell("2026-10-01"));
    hover(c); // crossed the gap before the close delay ran out
    await sleep(250);
    expect(card()).not.toBeNull();
    unhover(c);
    await waitFor(() => expect(card()).toBeNull());
  });

  it("a mouse click on the date does not toggle the hover card shut", async () => {
    calendar();
    await openOn("2026-10-01");
    fireEvent.pointerDown(cell("2026-10-01"), { pointerType: "mouse" });
    fireEvent.click(cell("2026-10-01"), { detail: 1 });
    await sleep(50);
    expect(card()).not.toBeNull();
  });
});

describe("touch and keyboard", () => {
  it("a tap opens the details with a close button; tapping another date moves the card there; Close shuts it", async () => {
    calendar();
    tap(cell("2026-10-05"));
    await screen.findByTestId("day-details");
    expect(text("day-details-status")).toBe("Half Day");
    tap(cell("2026-10-06"));
    await waitFor(() => expect(text("day-details-status")).toBe("Absent"));
    expect(screen.getAllByTestId("day-details")).toHaveLength(1);
    fireEvent.click(within(card()!).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(card()).toBeNull());
  });

  it("Enter / Space (a keyboard click) opens it too, and the date has an accessible name", async () => {
    calendar();
    expect(cell("2026-10-05").getAttribute("aria-label")).toBe("Mon 05/10/26 · Half Day");
    fireEvent.click(cell("2026-10-05"), { detail: 0 });
    await screen.findByTestId("day-details");
  });
});

describe("what the card says", () => {
  it("check-in, check-out and total hours for a worked day; no marks on a clean day", async () => {
    calendar();
    await openOn("2026-10-01");
    expect([text("day-details-in"), text("day-details-out"), text("day-details-hours")]).toEqual(["10:00", "19:00", "9h"]);
    expect(text("day-details-marks")).toBeNull();
  });

  it("a half day shows its punches, hours and the late mark — in the calendar's own label and colour", async () => {
    calendar();
    await openOn("2026-10-05");
    expect([text("day-details-in"), text("day-details-out"), text("day-details-hours")]).toEqual(["10:44", "15:00", "4h 16m"]);
    expect(text("day-details-marks")).toBe("Late");
    expect(within(card()!).getByTestId("day-details-status").style.color).toBe("rgb(148, 99, 8)"); // TONE.amber.fg
  });

  it("late and left-early appear only when they apply: late after a full day stays late; a waived late shows no mark", async () => {
    calendar();
    await openOn("2026-10-09");
    expect(text("day-details-marks")).toBe("Late");
    unhover(cell("2026-10-09"));
    await waitFor(() => expect(card()).toBeNull());
    await openOn("2026-10-08");
    expect(text("day-details-marks")).toBe("Left early");
    unhover(cell("2026-10-08"));
    await waitFor(() => expect(card()).toBeNull());
    await openOn("2026-10-15");
    expect(text("day-details-marks")).toBeNull();
  });

  it("a day without a check-out says so, and shows no hours rather than time measured to the end of the day", async () => {
    calendar();
    await openOn("2026-10-07");
    expect(text("day-details-status")).toBe("No check-out");
    expect([text("day-details-in"), text("day-details-out"), text("day-details-hours")]).toEqual(["10:30", "No check-out", "—"]);
  });

  it("absent: both punches read 'No punch', no hours", async () => {
    calendar();
    await openOn("2026-10-06");
    expect(text("day-details-status")).toBe("Absent");
    expect([text("day-details-in"), text("day-details-out"), text("day-details-hours")]).toEqual(["No punch", "No punch", "—"]);
  });

  it.each([
    ["2026-10-02", "Holiday", null, "Holiday — no attendance needed."],
    ["2026-10-04", "Weekly Off", null, "Weekly off — no attendance needed."],
    ["2026-10-12", "Leave", "Paid Leave", "Approved paid leave."],
    ["2026-10-13", "Leave", "Unpaid Leave", "Approved unpaid leave."],
    ["2026-10-14", "Comp Off", null, "Comp-off day — no attendance needed."],
    ["2026-10-28", "Upcoming", null, "Upcoming — not graded yet."],
  ])("%s: %s — no punch rows, just the status (%s) and a plain line", async (date, status, detail, note) => {
    calendar();
    await openOn(date);
    expect(text("day-details-status")).toBe(status);
    expect(text("day-details-detail")).toBe(detail);
    expect(text("day-details-note")).toBe(note);
    expect(text("day-details-in")).toBeNull();
    expect(text("day-details-hours")).toBeNull();
  });

  it("worked on an off day: the calendar's label, the grade's full name, and the punches", async () => {
    calendar();
    await openOn("2026-10-16");
    expect(text("day-details-status")).toBe("Worked on off day");
    expect(text("day-details-detail")).toBe("Holiday Present");
    expect(text("day-details-in")).toBe("10:05");
  });

  it("the card's facts are the Attendance Report's row for the date — the same model, not a second calculation", () => {
    const rows = buildAttendanceReport(days, 2026, 10, today).weeks.flatMap((w) => w.rows);
    for (const r of rows) {
      const d = dayDetailFrom(r, () => TONE.amber);
      expect({ in: d.checkIn, out: d.checkOut, late: d.late, early: d.leftEarly }, r.date).toEqual({ in: r.inAt, out: r.outAt, late: r.late && !r.lateWaived, early: r.leftEarly });
      expect(d.hours, r.date).toBe(r.workedMinutes > 0 ? formatMinutes(r.workedMinutes) : null);
    }
    // The report already withholds hours from a day without a check-out; so does the card.
    expect(rows.find((x) => x.date === "2026-10-07")!.workedMinutes).toBe(0);
  });
});

describe("placement", () => {
  it("is rendered outside the calendar (portalled), so the calendar's scroll container can't clip it", async () => {
    calendar();
    const c = await openOn("2026-10-04"); // a Sunday, the right-most column
    const section = screen.getByRole("region", { name: "Monthly attendance calendar" });
    expect(section.contains(c)).toBe(false);
    expect(document.body.contains(c)).toBe(true);
  });
});

describe("the calendar without details is unchanged", () => {
  it("plain dates (no buttons, the old title tooltip) when dayDetails is off — My Salary and the Salary report", () => {
    calendar({ dayDetails: false });
    expect(document.querySelectorAll("button[data-date]")).toHaveLength(0);
    expect(document.querySelector('[title="2026-10-01 · Present"]')).not.toBeNull();
  });

  it("with details on, every in-month date is a button and the codes, tints and Sunday band are as before", () => {
    calendar();
    expect(document.querySelectorAll("button[data-date]")).toHaveLength(31);
    expect(cell("2026-10-06").textContent).toBe("6A");
    expect(screen.getByTestId("sunday-band")).toBeTruthy();
    expect(cell("2026-10-20").getAttribute("aria-current")).toBe("date");
  });
});
