import type { SalaryRunRow } from "@/lib/queries/salary";
import { buildBreakdown, monthTitle, toPaise } from "@/lib/salary/daily-report";
import { PAYMENT_STATUS_LABEL, days, inr2, inrPaise, paymentStatusOf, signedPaise } from "@/lib/salary/money";
import { SLIP_EMPLOYEE_FIELDS, SLIP_ROWS, type Align, type LogoPosition, type SlipRowKey, type SlipTemplate } from "@/lib/salary/slip-template";

/**
 * What a salary slip SHOWS, worked out once from a salary run and a template, and drawn by both View slip
 * (components/salary/slip-sheet.tsx) and Download PDF (lib/salary/slip-pdf.ts). Every figure is the run's own stored
 * value, formatted exactly as the Salary pages format it (lib/salary/money.ts); nothing is calculated here beyond the
 * existing breakdown (lib/salary/daily-report.ts). Pure and browser-safe.
 */
export type SlipRun = Pick<
  SalaryRunRow,
  | "employeeName"
  | "designationName"
  | "payingEntityName"
  | "fy"
  | "month"
  | "annualCtc"
  | "daysInMonth"
  | "payableDays"
  | "lateMarks"
  | "lateDeductionDays"
  | "gross"
  | "pt"
  | "tds"
  | "advances"
  | "pendingBalanceIn"
  | "netPayable"
  | "disbursed"
  | "disbursedAmount"
  | "source"
>;

export type RowTone = "plain" | "deduction" | "addition" | "total" | "status";

export interface SlipModel {
  header: null | {
    company: string;
    address: string[];
    contact: string;
    align: Align;
    fontSize: number;
    spacing: number;
    logo: null | { dataUrl: string; height: number; position: LogoPosition };
  };
  title: string;
  /** "November 2026 · FY 26-27", or null when the template hides it. */
  period: string | null;
  align: Align;
  employeeName: string;
  employee: { label: string; value: string }[];
  rows: { key: SlipRowKey; label: string; value: string; tone: RowTone }[];
  /** Facts the run's figures need said (a partial payment, lines that don't add up to the saved net). */
  notes: string[];
  footer: null | { text: string; source: string };
  design: { fontSize: number; sectionSpacing: number; dividers: boolean; showStripe: boolean; margin: number };
}

export function buildSlipModel(run: SlipRun, template: SlipTemplate, ctx: { orgCompanyName: string }): SlipModel {
  const b = buildBreakdown(run);
  const h = template.header;
  const d = template.design;
  const company = (h.companyName.trim() || run.payingEntityName || ctx.orgCompanyName || "JMT Drive Solutions").trim();
  const status = paymentStatusOf(run);

  const value: Record<SlipRowKey, { value: string; tone: RowTone; zero: boolean }> = {
    monthlyCtc: { value: inrPaise(b.detail.monthlyCtcPaise), tone: "plain", zero: false },
    perDayRate: { value: inrPaise(b.detail.perDayPaise), tone: "plain", zero: false },
    payableDays: { value: `${days(run.payableDays)} of ${run.daysInMonth}`, tone: "plain", zero: false },
    lateDeduction: {
      value: `${days(run.lateDeductionDays)} ${run.lateDeductionDays === 1 ? "day" : "days"}${run.lateMarks > 0 ? ` (${run.lateMarks} late ${run.lateMarks === 1 ? "mark" : "marks"})` : ""}`,
      tone: run.lateDeductionDays > 0 ? "deduction" : "plain",
      zero: run.lateDeductionDays === 0,
    },
    gross: { value: inr2(run.gross), tone: "total", zero: false },
    pt: { value: signedPaise(-toPaise(run.pt)), tone: "deduction", zero: toPaise(run.pt) === 0 },
    tds: { value: signedPaise(-toPaise(run.tds)), tone: "deduction", zero: toPaise(run.tds) === 0 },
    advances: { value: signedPaise(-toPaise(run.advances)), tone: "deduction", zero: toPaise(run.advances) === 0 },
    pendingBalance: { value: signedPaise(toPaise(run.pendingBalanceIn)), tone: toPaise(run.pendingBalanceIn) < 0 ? "deduction" : "addition", zero: toPaise(run.pendingBalanceIn) === 0 },
    netPayable: { value: inr2(run.netPayable), tone: "total", zero: false },
    paymentStatus: { value: PAYMENT_STATUS_LABEL[status], tone: "status", zero: false },
  };

  const rows = template.rows
    .filter((r) => r.visible && !(d.hideZeroRows && SLIP_ROWS[r.key].zeroable && value[r.key].zero))
    .map((r) => ({ key: r.key, label: r.label.trim() || SLIP_ROWS[r.key].label, value: value[r.key].value, tone: value[r.key].tone }));

  const employeeValue: Record<(typeof template.employee.fields)[number]["key"], string | null> = {
    designation: run.designationName,
    salaryPeriod: monthTitle(run.month),
    financialYear: run.fy,
    calendarDays: String(run.daysInMonth),
    payingEntity: run.payingEntityName,
  };
  const employee = template.employee.fields
    .filter((f) => f.visible && employeeValue[f.key])
    .map((f) => ({ label: SLIP_EMPLOYEE_FIELDS[f.key], value: employeeValue[f.key]! }));

  const notes: string[] = [];
  if (run.disbursed && run.disbursedAmount != null && Math.round(run.disbursedAmount * 100) !== Math.round(run.netPayable * 100)) {
    notes.push(`Paid: ${inr2(run.disbursedAmount)}. The remaining ${inr2(run.netPayable - run.disbursedAmount)} is carried into the next month.`);
  }
  if (!b.reconciles) notes.push(`The itemised lines differ from the saved net pay by ${signedPaise(b.differencePaise)}${run.source !== "generated" ? " (this month was imported from an external salary log)." : "."}`);

  const logo = h.showLogo && h.logo ? { dataUrl: h.logo, height: h.logoHeight, position: h.logoPosition } : null;
  return {
    header: d.showHeader
      ? {
          company: h.uppercase ? company.toUpperCase() : company,
          address: h.address
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter(Boolean),
          contact: h.contact.trim(),
          align: h.align,
          fontSize: h.fontSize,
          spacing: h.spacing,
          logo,
        }
      : null,
    title: template.title.text.trim() || "Salary Slip",
    period: template.title.showPeriod ? `${monthTitle(run.month)} · ${run.fy}` : null,
    align: h.align,
    employeeName: run.employeeName,
    employee,
    rows,
    notes,
    footer: d.showFooter ? { text: d.footerText.trim(), source: run.source === "generated" ? "Generated salary run" : "Imported from the salary log" } : null,
    design: { fontSize: d.fontSize, sectionSpacing: d.sectionSpacing, dividers: d.dividers, showStripe: d.showStripe, margin: d.margin },
  };
}

/**
 * Invented figures for the template editor's previews — nobody's salary. Their lines add up to the net, as a
 * generated run's do.
 */
export function sampleSlipRun(month: string): SlipRun {
  return {
    employeeName: "Sample Employee",
    designationName: "Accounts Executive",
    payingEntityName: null,
    fy: fyOf(month),
    month,
    annualCtc: 500_004,
    daysInMonth: daysIn(month),
    payableDays: 28,
    lateMarks: 3,
    lateDeductionDays: 0.5,
    gross: 37_500,
    pt: 200,
    tds: 500,
    advances: 1_000,
    pendingBalanceIn: 250,
    netPayable: 36_050,
    disbursed: false,
    disbursedAmount: null,
    source: "generated",
  };
}
function daysIn(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y!, m!, 0)).getUTCDate();
}
function fyOf(month: string): string {
  const [y, m] = month.split("-").map(Number);
  const start = m! >= 4 ? y! : y! - 1;
  return `FY ${String(start).slice(2)}-${String(start + 1).slice(2)}`;
}
