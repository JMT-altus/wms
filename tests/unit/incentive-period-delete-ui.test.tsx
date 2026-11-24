// @vitest-environment jsdom
import * as React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

vi.setConfig({ testTimeout: 30_000 });

// Incentive Management's Month | Date range period, its range view, and Incentive Rules → Delete programme — rendered
// with INVENTED data. The server actions are mocked: nothing here reads a database or changes anything.
const a = vi.hoisted(() => ({ check: vi.fn(), del: vi.fn(), refresh: vi.fn(), toast: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: a.refresh, push: vi.fn() }), usePathname: () => "/incentive/manage/overview" }));
vi.mock("@/lib/toast", () => ({ fireToast: a.toast }));
vi.mock("@/app/(masters)/master-setup/incentive-rules/actions", () => ({ checkIncentiveProgramDeletion: a.check, deleteIncentiveProgram: a.del, createIncentiveDraft: vi.fn(), createIncentiveProgram: vi.fn() }));

import { FilterBar } from "@/components/incentive/manage/manage-ui";
import { PeriodBanner, RangeMonths, type RangeMonth } from "@/components/incentive/manage/range-months";
import type { OverviewCategory } from "@/components/incentive/manage/overview";
import { DeleteProgrammeButton } from "@/components/admin/master/incentive-rules/delete-programme";
import { IncentiveRulesHome, type HomeProgram } from "@/components/admin/master/incentive-rules/home";
import { readRange } from "@/lib/incentives/period-range";

afterEach(() => cleanup());
beforeEach(() => {
  for (const f of Object.values(a)) f.mockReset();
});

const P = "22222222-2222-4222-8222-222222222222";
const PROGRAMS = [{ id: P, code: "SALES", name: "Sales team" }];
const range = (from: string, to: string) => {
  const r = readRange(from, to);
  if (!r.ok) throw new Error(r.error);
  return r.range;
};

describe("the period: Month (as before) or Date range", () => {
  it("without the date range option the filter is the month field exactly as before", () => {
    render(<FilterBar action="/incentive/manage/overview" programs={PROGRAMS} values={{ program: P, month: "2026-11-01" }} month="required" />);
    expect((screen.getByLabelText("Month") as HTMLInputElement).value).toBe("2026-11");
    expect(screen.queryByRole("group", { name: "Period" })).toBeNull();
  });
  it("Month is the default mode; Date range shows From and To (inclusive), a Clear link, and submits period=range", () => {
    const { container } = render(<FilterBar action="/incentive/manage/overview" programs={PROGRAMS} values={{ program: P, month: "2026-11-01" }} month="required" range />);
    const period = () => (container.querySelector('input[name="period"]') as HTMLInputElement).value;
    expect(period()).toBe("month");
    expect((screen.getByLabelText("Month") as HTMLInputElement).value).toBe("2026-11");
    fireEvent.click(screen.getByRole("button", { name: "Date range" }));
    expect(period()).toBe("range");
    expect(screen.queryByLabelText("Month")).toBeNull();
    expect((screen.getByLabelText("From date") as HTMLInputElement).required).toBe(true);
    expect((screen.getByLabelText("To date") as HTMLInputElement).required).toBe(true);
    expect(screen.getByRole("link", { name: "Clear date range" }).getAttribute("href")).toBe(`/incentive/manage/overview?program=${P}`);
    fireEvent.click(screen.getByRole("button", { name: "Month" }));
    expect(period()).toBe("month");
  });
  it("a range in force opens in Date range mode with its dates", () => {
    render(<FilterBar action="/incentive/manage/history" programs={PROGRAMS} values={{ program: P, range: { from: "2026-11-01", to: "2026-11-15" } }} month="optional" range />);
    expect((screen.getByLabelText("From date") as HTMLInputElement).value).toBe("2026-11-01");
    expect((screen.getByLabelText("To date") as HTMLInputElement).value).toBe("2026-11-15");
  });
  it("the banner names the exact period and every month it touches, and says a month is never split", () => {
    render(<PeriodBanner range={range("2026-10-20", "2026-12-05")} />);
    const note = screen.getByRole("note", { name: "Selected period" }).textContent!;
    expect(note).toContain("Selected period: 20 Oct 2026 – 05 Dec 2026");
    expect(note).toContain("3 calendar months: October 2026 (20 Oct 2026 – 31 Oct 2026 of it), November 2026 (the whole month), December 2026 (01 Dec 2026 – 05 Dec 2026 of it)");
    expect(note).toContain("Nothing is split or prorated");
  });
});

const cat = (category: "A" | "C", month: string, over: Partial<OverviewCategory> = {}): OverviewCategory => ({
  category,
  ready: true,
  rules: { versionNo: month < "2026-11-01" ? 1 : 2, effectiveFrom: month < "2026-11-01" ? "2026-04-01" : "2026-11-01" },
  latest: { status: "computed", computedAt: `${month.slice(0, 7)}-28T10:00:00.000Z`, asOf: `${month.slice(0, 7)}-28`, problems: [], heldForReview: 0 },
  row: {
    key: `${P}|${category}|${month}`, programId: P, programCode: "SALES", category, month, status: "approved",
    run: { configVersionNo: month < "2026-11-01" ? 1 : 2, asOf: `${month.slice(0, 7)}-28`, salespeople: 1, payablePaise: 50_000 },
    approvedTotalPaise: 50_000, submissionNo: 1, submittedByName: "S", submittedAt: null, approvalsRequired: 1, approvalsDone: 1, decisions: [], releaseOn: null, payout: null, voided: null,
    employees: [{ key: "id:e1", name: "Asha", payablePaise: category === "A" ? 40_000 : 10_000 }],
  },
  ...over,
});

describe("the range view (Overview and Calculate Incentives)", () => {
  const r = range("2026-10-20", "2026-11-10");
  const months: RangeMonth[] = [
    { month: "2026-10-01", categories: [cat("A", "2026-10-01"), cat("C", "2026-10-01")] },
    { month: "2026-11-01", categories: [cat("A", "2026-11-01"), cat("C", "2026-11-01", { row: null, latest: null })] },
  ];
  it("one table per month, each category with its own month's rules version, opening that month's Calculation screen", () => {
    render(<RangeMonths range={r} programId={P} months={months} today="2026-11-23" mode="calculate" />);
    const oct = screen.getByRole("region", { name: "October 2026" });
    expect(within(oct).getByText(/the range covers 20 Oct 2026 – 31 Oct 2026 of it/)).toBeTruthy();
    const rulesCell = (region: HTMLElement, name: RegExp) => within(region).getByRole("row", { name }).querySelectorAll("td")[1]!.textContent;
    expect(rulesCell(oct, /Category A, October 2026/)).toMatch(/^version 1in force from/);
    expect(within(oct).getByRole("link", { name: "Open Category A calculation for October 2026" }).getAttribute("href")).toBe(`/incentive/category-a?program=${P}&month=2026-10`);
    const nov = screen.getByRole("region", { name: "November 2026" });
    expect(rulesCell(nov, /Category A, November 2026/)).toMatch(/^version 2in force from/); // November's own version
    expect(within(nov).getByRole("link", { name: "Open Category C calculation for November 2026" }).textContent).toBe("Calculate this month");
    expect(within(within(nov).getByRole("row", { name: /Category C, November 2026/ })).getByText("Not calculated")).toBeTruthy();
  });
  it("salesperson-wise: each month's adopted payable once, and the total across them — no month counted twice", () => {
    render(<RangeMonths range={r} programId={P} months={months} today="2026-11-23" mode="overview" />);
    const table = screen.getByRole("table", { name: "Salesperson-wise payable" });
    const asha = within(table).getByRole("row", { name: /Asha/ });
    expect(within(asha).getAllByRole("cell").map((c) => c.textContent)).toEqual(["Asha", "₹500.00", "₹400.00", "₹900.00"]); // Oct: 400 + 100; Nov: 400 (C not calculated)
  });
});

describe("Incentive Rules → Delete programme", () => {
  const DELETABLE = { ok: true, deletion: { programId: P, code: "TEST1", name: "Old test programme", drafts: [{ id: "v1", versionNo: 1, categoryCode: "A", status: "draft" }, { id: "v2", versionNo: 2, categoryCode: "B", status: "rejected" }], blockers: [] } };
  it("names the programme and every draft going with it, and deletes only once its code is typed back", async () => {
    a.check.mockResolvedValue(DELETABLE);
    a.del.mockResolvedValue({ ok: true, discarded: 2 });
    render(<DeleteProgrammeButton programId={P} code="TEST1" name="Old test programme" />);
    fireEvent.click(screen.getByRole("button", { name: "Delete programme TEST1" }));
    await screen.findByText(/You are deleting/);
    expect(a.check).toHaveBeenCalledWith({ programId: P });
    expect(screen.getByText("Old test programme", { selector: "strong" })).toBeTruthy();
    expect(screen.getByText(/Its 2 draft versions will be deleted with it/)).toBeTruthy();
    expect(screen.getByText(/Version 1 · Category A .* · draft/)).toBeTruthy();
    expect(screen.getByText(/Version 2 · Category B .* · rejected/)).toBeTruthy();
    expect(screen.getByText(/Published rules, calculations, approvals, releases and payments are never deleted/)).toBeTruthy();
    const confirm = screen.getByRole("button", { name: "Delete TEST1 and 2 drafts" }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Programme code to confirm"), { target: { value: "test" } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Programme code to confirm"), { target: { value: "test1" } }); // upper-cased as typed
    expect(confirm.disabled).toBe(false);
    fireEvent.click(confirm);
    await waitFor(() => expect(a.refresh).toHaveBeenCalled());
    expect(a.del).toHaveBeenCalledWith({ programId: P, confirmCode: "TEST1" });
    expect(a.toast).toHaveBeenCalledWith({ message: "Programme TEST1 deleted with 2 draft versions.", type: "success" });
  });
  it("a protected programme can't be confirmed at all: every reason is shown", async () => {
    a.check.mockResolvedValue({ ok: true, deletion: { ...DELETABLE.deletion, blockers: ["It has published rules — version 3 (Category C).", "It has incentive records — 2 calculated months."] } });
    render(<DeleteProgrammeButton programId={P} code="TEST1" name="Old test programme" />);
    fireEvent.click(screen.getByRole("button", { name: "Delete programme TEST1" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("It can't be deleted:");
    expect(alert.textContent).toContain("published rules");
    expect(alert.textContent).toContain("2 calculated months");
    expect(screen.queryByLabelText("Programme code to confirm")).toBeNull();
    expect((screen.getByRole("button", { name: "Delete TEST1 and 2 drafts" }) as HTMLButtonElement).disabled).toBe(true);
    expect(a.del).not.toHaveBeenCalled();
  });
  it("a refusal from the server is shown, and nothing is refreshed", async () => {
    a.check.mockResolvedValue(DELETABLE);
    a.del.mockResolvedValue({ ok: false, error: "The programme changed while it was being deleted. Nothing was deleted; reload and try again." });
    render(<DeleteProgrammeButton programId={P} code="TEST1" name="Old test programme" />);
    fireEvent.click(screen.getByRole("button", { name: "Delete programme TEST1" }));
    await screen.findByText(/You are deleting/);
    fireEvent.change(screen.getByLabelText("Programme code to confirm"), { target: { value: "TEST1" } });
    fireEvent.click(screen.getByRole("button", { name: "Delete TEST1 and 2 drafts" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Nothing was deleted");
    expect(a.refresh).not.toHaveBeenCalled();
    expect(a.toast).toHaveBeenCalledWith({ message: "TEST1 wasn't deleted.", type: "error" });
  });
  it("the programme list offers Delete only to holders of the right, on active programmes; deleted ones sit apart, still readable", () => {
    const programs: HomeProgram[] = [
      { id: P, code: "SALES", name: "Sales team", description: null, isActive: true, versions: [] },
      { id: "33333333-3333-4333-8333-333333333333", code: "OLD", name: "Old test", description: null, isActive: false, versions: [{ id: "v9", categoryCode: "A", versionNo: 1, status: "discarded", effectiveFrom: null, effectiveTo: null, createdByName: "x", approvedByName: null, publishedByName: null, updatedAt: "2026-11-01T00:00:00.000Z" }] },
    ];
    const { rerender } = render(<IncentiveRulesHome programs={programs} ready canEdit currentMonth="2026-11-01" />);
    expect(screen.queryByRole("button", { name: /^Delete programme/ })).toBeNull();
    rerender(<IncentiveRulesHome programs={programs} ready canEdit canDelete currentMonth="2026-11-01" />);
    expect(screen.getByRole("button", { name: "Delete programme SALES" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete programme OLD" })).toBeNull();
    const apart = screen.getByText("Deleted or inactive programmes (1)").closest("details")!;
    expect(within(apart).getByRole("region", { name: "Programme OLD" })).toBeTruthy();
    expect(within(apart).getByRole("link", { name: "Open OLD version 1" })).toBeTruthy();
  });
});
