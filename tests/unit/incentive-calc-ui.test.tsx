// @vitest-environment jsdom
import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.setConfig({ testTimeout: 30_000 });

// Admin & Master Setup → Incentive Rules → Calculation, with the server actions MOCKED. Invented data only.
const a = vi.hoisted(() => ({ calc: vi.fn(), lock: vi.fn(), refresh: vi.fn(), push: vi.fn(), toast: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: a.refresh, push: a.push }) }));
vi.mock("@/lib/toast", () => ({ fireToast: a.toast }));
vi.mock("@/app/(masters)/master-setup/incentive-rules/calculation/actions", () => ({
  calculateCategoryAMonth: (...x: unknown[]) => a.calc(...x),
  setCategoryAMonthLocked: (...x: unknown[]) => a.lock(...x),
}));

import { COLUMN_HELP, CategoryACalculation, type CalcProps } from "@/components/admin/master/incentive-rules/calculation";
import { SECTIONS, SETTINGS } from "@/lib/incentives/rules-config/spec";

const PROGRAM = "22222222-2222-4222-8222-222222222222";
const BASE: CalcProps = {
  ready: true,
  canRun: true,
  canLock: true,
  programs: [{ id: PROGRAM, code: "SALES", name: "Sales team" }],
  programId: PROGRAM,
  month: "2026-04-01",
  period: { status: "open", rowVersion: 2 },
  latestProblems: [],
  current: {
    runId: "r1",
    configVersionNo: 1,
    asOf: "2026-09-30",
    computedAt: "2026-10-01T05:00:00Z",
    computedByName: "Runner",
    inputsHash: "a".repeat(64),
    results: [{ employeeName: "Sample Rep", salesPaise: 12_00_00_000_00, qualified: true, earnedPaise: 925_00, payablePaise: 925_00, pendingPaise: 0, projectedPaise: 0, explanation: ["Sales in 2026-04: ₹1,20,00,000; threshold ₹1,00,00,000 — qualifies."] }],
    orders: [],
    receipts: [],
  },
  runs: [{ id: "r1", computedAt: "2026-10-01T05:00:00Z", computedByName: "Runner", status: "computed", adopted: true, outcome: "Adopted: the month's first calculation.", configVersionNo: 1, asOf: "2026-09-30" }],
  adjustmentsIn: [],
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Category A calculation screen", () => {
  it("shows the adopted figures, the version used and the reasons", () => {
    render(<CategoryACalculation {...BASE} />);
    expect(screen.getByText("Sample Rep")).toBeTruthy();
    expect(screen.getAllByText("₹925.00").length).toBeGreaterThan(0);
    expect(screen.getByText(/Configuration version 1/)).toBeTruthy();
    expect(screen.getByText(/qualifies/)).toBeTruthy();
    expect(screen.getByLabelText("Month status").textContent).toBe("Open");
  });
  it("lists every order the calculation didn't count, with its salesperson and reason — none leaves the month silently", () => {
    const notes = [
      { documentNo: "SO/11/1", employeeName: "Altus Corp", message: "Altus Corp isn't included in Salesperson Eligibility on 2026-11-03." },
      { documentNo: "SO/11/2", employeeName: "Altus Corp", message: "Altus Corp isn't included in Salesperson Eligibility on 2026-11-10." },
      { documentNo: "SO/11/3", employeeName: null, message: "Left out: the order is cancelled (Orders left out)." },
    ];
    render(<CategoryACalculation {...BASE} excludedNotes={notes} />);
    expect(screen.getByText(/· 3 not counted — listed under “Orders not counted”/)).toBeTruthy();
    const table = screen.getByRole("table", { name: "Orders not counted" });
    expect([...table.querySelectorAll("tbody tr")].map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent))).toEqual([
      ["SO/11/1", "Altus Corp", "Altus Corp isn't included in Salesperson Eligibility on 2026-11-03."],
      ["SO/11/2", "Altus Corp", "Altus Corp isn't included in Salesperson Eligibility on 2026-11-10."],
      ["SO/11/3", "—", "Left out: the order is cancelled (Orders left out)."],
    ]);
    expect(screen.getByRole("heading", { name: "Orders not counted (3)" })).toBeTruthy();
    expect(screen.getByText(/configuration version 1/)).toBeTruthy();
  });

  it("explains every column in the rules' own words — without renaming any", () => {
    render(<CategoryACalculation {...BASE} />);
    const heads = [...document.querySelectorAll("thead")[0]!.querySelectorAll("th")];
    expect(heads.map((th) => th.textContent)).toEqual(["Salesperson", "Sales", "Qualifies", "Earned", "Payable", "Pending", "Not yet received"]);
    for (const th of heads) expect(th.getAttribute("title"), th.textContent!).toBeTruthy();
    const title = (name: string) => heads.find((th) => th.textContent === name)!.getAttribute("title")!;
    // The reported confusion: with "Amounts not yet received = Pending until it is received" the unpaid part is in
    // "Not yet received", while "Pending" is earned-but-not-payable.
    expect(title("Pending")).toMatch(/Earned but not payable yet \(Earned − Payable\)/);
    expect(title("Pending")).toMatch(/not the “Pending until it is received” choice/);
    expect(title("Not yet received")).toMatch(/“Amounts not yet received” decides how it is shown: “Pending until it is received” shows it here at the full rate/);
    expect(title("Payable")).toMatch(/“When earned incentive becomes payable”/);
    expect(title("Earned")).toMatch(/“How payments earn incentive”/);
    // The same words under the table, for a screen with no hover.
    const legend = screen.getByLabelText("What the columns mean");
    expect(legend.textContent).toContain(title("Not yet received"));
  });

  it("every setting the help quotes is named exactly as Incentive Rules names it", () => {
    const names = new Set<string>([...SETTINGS.flatMap((s) => [s.label, ...(s.choices ?? []).map((c) => c.label)]), ...SECTIONS.map((s) => s.label)]);
    const quoted = [...new Set(Object.values({ ...COLUMN_HELP.A, ...COLUMN_HELP.B }).flatMap((t) => [...t.matchAll(/“([^”]+)”/g)].map((m) => m[1]!)))].filter((q) => q !== "as of");
    expect(quoted.length).toBeGreaterThan(5);
    for (const q of quoted) expect(names.has(q), q).toBe(true);
    for (const section of ["Collection and Payment Delay", "Rounding and Limits", "Salesperson Eligibility"]) expect(names.has(section), section).toBe(true);
  });

  it("says so when every order of the month was counted", () => {
    render(<CategoryACalculation {...BASE} excludedNotes={[]} />);
    expect(screen.getByRole("heading", { name: "Orders not counted (0)" })).toBeTruthy();
    expect(screen.queryByText(/not counted — listed under/)).toBeNull();
  });

  it("offers only what the rights allow", () => {
    render(<CategoryACalculation {...BASE} canRun={false} canLock={false} />);
    expect(screen.queryByRole("button", { name: /Calculate/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Lock month/ })).toBeNull();
  });
  it("never offers to calculate a paid month, or to reopen it", () => {
    render(<CategoryACalculation {...BASE} period={{ status: "paid", rowVersion: 5 }} />);
    expect((screen.getByRole("button", { name: /Calculate/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: /Reopen/ })).toBeNull();
  });
  it("shows why a calculation was blocked", async () => {
    a.calc.mockResolvedValue({ ok: true, runId: "r2", unchanged: false, adopted: false, status: "blocked", outcome: "Blocked", problems: ["No published Category A (Sales Order Received) configuration is in force for 2026-04."] });
    render(<CategoryACalculation {...BASE} current={null} runs={[]} />);
    fireEvent.click(screen.getByRole("button", { name: /Calculate/ }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/No published Category A/));
    expect(a.calc).toHaveBeenCalledWith({ programId: PROGRAM, month: "2026-04-01" });
  });
  it("locks with the row version it read", async () => {
    a.lock.mockResolvedValue({ ok: true, rowVersion: 3, notes: [] });
    render(<CategoryACalculation {...BASE} />);
    fireEvent.click(screen.getByRole("button", { name: /Lock month/ }));
    await waitFor(() => expect(a.lock).toHaveBeenCalledWith({ programId: PROGRAM, month: "2026-04-01", lock: true, rowVersion: 2 }));
  });
  it("says when the database update is still needed", () => {
    render(<CategoryACalculation {...BASE} ready={false} />);
    expect(screen.getByRole("status").textContent).toMatch(/0132/);
  });
});
