// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { SlipSheet } from "@/components/salary/slip-sheet";
import { buildSlipModel, type SlipRun } from "@/lib/salary/slip-model";
import { DEFAULT_SLIP_TEMPLATE, type SlipTemplate } from "@/lib/salary/slip-template";
import { layoutSalarySlip, newSlipDocument } from "@/lib/salary/slip-pdf";

// View slip's sheet (components/salary/slip-sheet.tsx) against the PDF (lib/salary/slip-pdf.ts): both are drawn from one
// model, so they show the same header, the same lines in the same order, with the same figures. Invented data only.
const ORG = { orgCompanyName: "JMT Drive Solutions" };
const RUN: SlipRun = {
  employeeName: "Altus Corp", designationName: "Accounts Manager", payingEntityName: null, fy: "FY 26-27", month: "2026-11",
  annualCtc: 500_004, daysInMonth: 30, payableDays: 9, lateMarks: 2, lateDeductionDays: 0.5, gross: 12_500, pt: 200, tds: 0.05, advances: 0, pendingBalanceIn: 150,
  netPayable: 12_449.95, disbursed: false, disbursedAmount: null, source: "generated",
};
afterEach(cleanup);

const pdfRows = (t: SlipTemplate) => {
  const doc = newSlipDocument();
  const ops = layoutSalarySlip(doc, buildSlipModel(RUN, t, ORG)).pages.flat();
  doc.end();
  const labels = ops.filter((o) => o.role === "row-label").map((o) => ("text" in o ? o.text : ""));
  const values = ops.filter((o) => o.role === "row-value").map((o) => ("text" in o ? o.text : ""));
  return labels.map((l, i) => [l, values[i]!.replace(/–/g, "−")]);
};
const sheetRows = () => [...screen.getByTestId("slip-rows").querySelectorAll("[data-row]")].map((r) => [r.querySelector("dt")!.textContent, r.querySelector("dd")!.textContent]);

describe("View slip and the PDF show the same slip", () => {
  it("the same lines, in the same order, with the same figures — under the built-in template and a customised one", () => {
    for (const t of [DEFAULT_SLIP_TEMPLATE, { ...DEFAULT_SLIP_TEMPLATE, rows: [...DEFAULT_SLIP_TEMPLATE.rows].reverse().map((r) => (r.key === "gross" ? { ...r, label: "Gross pay" } : r)) }]) {
      cleanup();
      render(<SlipSheet model={buildSlipModel(RUN, t, ORG)} />);
      expect(sheetRows()).toEqual(pdfRows(t));
    }
    expect(sheetRows().find(([l]) => l === "Gross pay")).toEqual(["Gross pay", "₹12,500.00"]);
    expect(sheetRows()[0]).toEqual(["Payment status", "Payment pending"]); // reversed: the last line is first
  });

  it("shows the header, title, month and employee, and leaves out what the template hides", () => {
    const t: SlipTemplate = structuredClone(DEFAULT_SLIP_TEMPLATE);
    t.header.address = "Plot 14, Peenya\nBengaluru 560058";
    t.title.text = "Payslip";
    t.employee.fields = t.employee.fields.map((f) => (f.key === "calendarDays" ? { ...f, visible: false } : f));
    t.design.showFooter = false;
    render(<SlipSheet model={buildSlipModel(RUN, t, ORG)} />);
    expect(screen.getByTestId("slip-company").textContent).toBe("JMT DRIVE SOLUTIONS");
    expect(screen.getByTestId("slip-header").textContent).toContain("Bengaluru 560058");
    expect(screen.getByTestId("slip-title").textContent).toBe("Payslip");
    expect(screen.getByTestId("slip-period").textContent).toBe("November 2026 · FY 26-27");
    expect(screen.getByTestId("slip-employee").textContent).toBe("Altus Corp");
    const employee = screen.getByRole("region", { name: "Employee" });
    expect(within(employee).getByText("Accounts Manager")).toBeTruthy();
    expect(within(employee).queryByText("Calendar days")).toBeNull();
    expect(screen.queryByTestId("slip-footer")).toBeNull();
  });

  it("a hidden header leaves the slip starting with its title", () => {
    render(<SlipSheet model={buildSlipModel(RUN, { ...DEFAULT_SLIP_TEMPLATE, design: { ...DEFAULT_SLIP_TEMPLATE.design, showHeader: false } }, ORG)} />);
    expect(screen.queryByTestId("slip-header")).toBeNull();
    expect(screen.getByTestId("slip-title")).toBeTruthy();
  });
});
