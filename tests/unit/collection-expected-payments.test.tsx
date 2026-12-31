// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// The Commitments page's expected-payment periods and inline part payment. Actions are mocked; nothing touches a database.
const h = vi.hoisted(() => ({ record: vi.fn(), refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: h.refresh }) }));
vi.mock("@/app/(collection-module)/collection/commitments/actions", () => ({
  recordPartialPayment: (...x: unknown[]) => h.record(...x),
  closeEscalation: vi.fn(),
  addEscalationComment: vi.fn(),
  editCommitmentComment: vi.fn(),
  deleteCommitmentComment: vi.fn(),
}));
vi.mock("@/lib/toast", () => ({ fireToast: vi.fn() }));
vi.mock("@/app/(collection-module)/collection/actions", () => ({ saveFollowUp: vi.fn() }));

import { CommitmentsTable, type CommitmentView } from "@/components/collections/commitments-table";
import { periodRange } from "@/lib/collections/expected";

// Thursday 10 December 2026.
const TODAY = "2026-12-10";
const view = (n: number, name: string, person: string, amount: string, committedDate: string): CommitmentView => ({
  companyId: `c${n}`, commitmentId: `m${n}`, companyName: name, collectionPerson: person, amount, committedDate, recordedAt: new Date("2026-12-01T06:00:00Z"), comments: [],
});
const paid = (amount: string) => [{ id: amount, amount, recordedAt: new Date("2026-12-02T06:00:00Z"), recordedByName: "MV", collectionPerson: "Asha" }];
const rows: CommitmentView[] = [
  view(1, "Tomorrow Co", "Asha", "1000.00", "2026-12-11"),
  { ...view(2, "Three Co", "Ravi", "50000.00", "2026-12-13"), payments: paid("20000.00") },
  view(3, "Monday Co", "Asha", "400.00", "2026-12-07"),
  view(4, "Fifteen Co", "Ravi", "70.00", "2026-12-25"),
  view(5, "Thirty Co", "Asha", "9.00", "2027-01-09"),
  view(6, "Today Co", "Asha", "5.00", TODAY),
];
const table = () =>
  render(<CommitmentsTable rows={rows} today={TODAY} showEscalations={false} showExpected payment={{ canMark: () => true, onMark: vi.fn(), pending: false, partial: true }} />);
const tile = (label: string) => screen.getByRole("button", { name: new RegExp(`^${label}`) });
const names = () => rows.map((r) => r.companyName).filter((n) => screen.queryByText(n, { selector: "td" }));

beforeEach(() => {
  h.record.mockReset().mockResolvedValue({ ok: true, duplicate: false, completed: false, received: "21000.00", remaining: "29000.00" });
  h.refresh.mockReset();
});
afterEach(cleanup);

describe("period boundaries", () => {
  it("next N days start tomorrow; the week is Monday–Sunday; the month is the calendar month", () => {
    expect(periodRange("tomorrow", TODAY)).toEqual({ from: "2026-12-11", to: "2026-12-11" });
    expect(periodRange("in3", TODAY)).toEqual({ from: "2026-12-11", to: "2026-12-13" });
    expect(periodRange("week", TODAY)).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(periodRange("week", "2026-12-13")).toEqual({ from: "2026-12-07", to: "2026-12-13" });
    expect(periodRange("in15", TODAY)).toEqual({ from: "2026-12-11", to: "2026-12-25" });
    expect(periodRange("month", "2027-02-05")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(periodRange("in30", "2026-12-31")).toEqual({ from: "2027-01-01", to: "2027-01-30" });
  });
});

describe("expected payments", () => {
  it("each period totals the outstanding (not the committed) amounts due in it", () => {
    table();
    for (const [label, total] of [["Tomorrow", "₹1,000"], ["In 3 Days", "₹31,000"], ["This Week", "₹31,405"], ["In 15 Days", "₹31,070"], ["This Month", "₹31,475"], ["In 30 Days", "₹31,079"]])
      expect(tile(label!).textContent).toBe(label + total!);
  });

  it("a period filters the table, works with search and person, and can be cleared", () => {
    table();
    fireEvent.click(tile("In 3 Days"));
    expect(names()).toEqual(["Tomorrow Co", "Three Co"]);
    fireEvent.change(screen.getByLabelText("Collection person"), { target: { value: "Ravi" } });
    expect(names()).toEqual(["Three Co"]);
    expect(tile("Tomorrow").textContent).toBe("Tomorrow₹0");
    fireEvent.change(screen.getByLabelText("Collection person"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Search commitments"), { target: { value: "tomorrow" } });
    expect(names()).toEqual(["Tomorrow Co"]);
    fireEvent.change(screen.getByLabelText("Search commitments"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Clear date filter" }));
    expect(names()).toHaveLength(6);
  });

  it("a custom range includes both ends, and refuses a start after the end", () => {
    table();
    fireEvent.click(tile("Custom Date Range"));
    const type = (label: string, v: string) => {
      const el = screen.getByRole("textbox", { name: label });
      fireEvent.focus(el);
      fireEvent.change(el, { target: { value: v } });
      fireEvent.blur(el);
    };
    type("Start date", "25/12/26");
    type("End date", "11/12/26");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(screen.getByRole("alert").textContent).toMatch(/can't be after/);
    expect(names()).toHaveLength(6);
    type("Start date", "11/12/26");
    type("End date", "25/12/26");
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));
    expect(names()).toEqual(["Tomorrow Co", "Three Co", "Fifteen Co"]);
    expect(tile("Custom Date Range").textContent).toBe("Custom Date Range₹31,070");
  });
});

describe("partial payment, inline", () => {
  const open = () => fireEvent.click(screen.getByRole("button", { name: "Partial payment received from Three Co" }));
  const enter = (v: string) => {
    fireEvent.change(screen.getByLabelText("Amount received from Three Co"), { target: { value: v } });
    return act(async () => fireEvent.click(screen.getByRole("button", { name: "Save" })));
  };

  it("shows committed, received and remaining, and refuses bad amounts before sending", async () => {
    table();
    const r = screen.getByText("Three Co", { selector: "td" }).closest("tr")!;
    expect(within(r).getByText("Partial Payment Received", { selector: "span" })).toBeTruthy();
    expect(within(r).getByText("Payment history (1)")).toBeTruthy();
    expect(r.querySelector("[data-payment-panel]")!.textContent).toMatch(/Committed Amount: ₹50,000.*Total Received: ₹20,000.*Remaining Amount: ₹30,000/);
    open();
    for (const [v, msg] of [["0", /more than zero/], ["-10", /more than zero/], ["30000.01", /remaining ₹30,000/], ["", /Enter the amount received/]] as const) {
      await enter(v);
      expect(within(r).getByRole("alert").textContent).toMatch(msg);
    }
    expect(h.record).not.toHaveBeenCalled();
  });

  it("sends the amount once, with the total the person saw, and refreshes", async () => {
    let finish!: (v: unknown) => void;
    h.record.mockReturnValue(new Promise((res) => (finish = res)));
    table();
    open();
    await enter("1000.50");
    await act(async () => fireEvent.submit(screen.getByLabelText("Amount received from Three Co").closest("form")!));
    expect(h.record).toHaveBeenCalledTimes(1);
    expect(h.record).toHaveBeenCalledWith({ companyId: "c2", commitmentId: "m2", amount: "1000.50", expectedReceived: "20000.00", token: expect.any(String) });
    await act(async () => finish({ ok: true, duplicate: false, completed: false, received: "21000.50", remaining: "28999.50" }));
    await waitFor(() => expect(h.refresh).toHaveBeenCalled());
    expect(screen.getByText("Saved. Remaining ₹28,999.50.")).toBeTruthy();
  });
});
