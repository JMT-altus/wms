import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { buildSlipModel, sampleSlipRun, type SlipRun } from "@/lib/salary/slip-model";
import { DEFAULT_SLIP_TEMPLATE, type SlipTemplate } from "@/lib/salary/slip-template";
import { A4, layoutSalarySlip, newSlipDocument, renderSalarySlipPdf, type Placed } from "@/lib/salary/slip-pdf";
import { PAYMENT_STATUS_LABEL, inr2, inrPaise, paymentStatusOf } from "@/lib/salary/money";
import { monthlyCtcPaise } from "@/lib/salary/daily-report";

// The salary slip model and its PDF layout (lib/salary/slip-model.ts, lib/salary/slip-pdf.ts), with pdfkit's real font
// metrics. Invented data only. "No overlap" is checked on the very boxes the PDF is drawn from.
const ORG = { orgCompanyName: "JMT Drive Solutions" };
const REPORTED: SlipRun = {
  employeeName: "Altus Corp", designationName: "Accounts Manager", payingEntityName: null, fy: "FY 26-27", month: "2026-11",
  annualCtc: 500_004, daysInMonth: 30, payableDays: 9, lateMarks: 0, lateDeductionDays: 0, gross: 12_500, pt: 0, tds: 0.05, advances: 0, pendingBalanceIn: 0,
  netPayable: 12_499.95, disbursed: true, disbursedAmount: 12_499.95, source: "generated",
};
const LONG: SlipRun = {
  ...REPORTED,
  employeeName: "Venkata Subramaniam Ramachandran Krishnamurthy Parthasarathy Iyengar of the Southern Region",
  designationName: "Senior Regional Accounts and Treasury Operations Manager (South, West and Central India)",
  payingEntityName: "JMT Drive Solutions and Industrial Automation Private Limited, Bengaluru Branch Office",
  month: "2027-02", daysInMonth: 28, payableDays: 26.5, lateMarks: 4, lateDeductionDays: 1, gross: 123_456.78, pt: 200, tds: 12_345.6, advances: 5_000, pendingBalanceIn: -1_250.5,
  netPayable: 104_660.68, disbursed: true, disbursedAmount: 90_000,
};
const LOGO = `data:image/png;base64,${readFileSync(resolve(__dirname, "../../public/logo.png")).toString("base64")}`;
const T = (f: (t: SlipTemplate) => void): SlipTemplate => {
  const t = structuredClone(DEFAULT_SLIP_TEMPLATE);
  f(t);
  return t;
};
const layout = (run: SlipRun, t: SlipTemplate) => {
  const doc = newSlipDocument();
  const l = layoutSalarySlip(doc, buildSlipModel(run, t, ORG), { downloadedBy: "Sample Admin", downloadedAt: new Date("2026-11-25T06:30:00Z") });
  doc.end();
  return l;
};
const boxes = (ops: Placed[]) => ops.filter((o) => o.kind === "text" || o.kind === "money" || o.kind === "image");
const overlap = (a: Placed, b: Placed) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.h - 0.01 && b.y < a.y + a.h - 0.01;
const first = (ops: Placed[], role: string) => ops.find((o) => o.role === role)!;
const describe1 = (o: Placed) => `${o.role}${o.kind === "text" || o.kind === "money" ? ` "${o.text}"` : ""}`;

const CASES: [string, SlipRun, SlipTemplate][] = [
  ["the reported slip, built-in template", REPORTED, DEFAULT_SLIP_TEMPLATE],
  ["long names, address, logo on the left", LONG, T((t) => Object.assign(t.header, { logo: LOGO, showLogo: true, address: "Plot 14, Phase II, Industrial Estate\nPeenya, Bengaluru 560058\nKarnataka, India", contact: "+91 80 1234 5678 · accounts@example.com" }))],
  ["centred, logo above, largest name", LONG, T((t) => Object.assign(t.header, { logo: LOGO, showLogo: true, logoPosition: "above", align: "center", fontSize: 30, logoHeight: 80 }))],
  ["right-aligned, logo on the right, tight spacing", LONG, T((t) => (Object.assign(t.header, { logo: LOGO, showLogo: true, logoPosition: "right", align: "right", spacing: 2 }), Object.assign(t.design, { margin: 24, sectionSpacing: 6, fontSize: 9 })))],
  ["roomy: widest margins, biggest text, every line shown", LONG, T((t) => Object.assign(t.design, { margin: 72, sectionSpacing: 28, fontSize: 13, hideZeroRows: false }))],
  ["no header, no dividers, no footer", REPORTED, T((t) => Object.assign(t.design, { showHeader: false, dividers: false, showFooter: false }))],
  ["a 31-day month (sample figures)", sampleSlipRun("2026-12"), DEFAULT_SLIP_TEMPLATE],
  ["a February (sample figures)", sampleSlipRun("2028-02"), DEFAULT_SLIP_TEMPLATE],
];

describe("the PDF header and body never overlap", () => {
  for (const [name, run, t] of CASES) {
    it(name, () => {
      const l = layout(run, t);
      const m = t.design.margin;
      for (const page of l.pages) {
        const b = boxes(page);
        for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) expect(overlap(b[i]!, b[j]!), `${describe1(b[i]!)} overlaps ${describe1(b[j]!)}`).toBe(false);
        for (const o of b) {
          // Inside the page's margins.
          expect(o.x).toBeGreaterThanOrEqual(m - 0.01);
          expect(o.x + o.w).toBeLessThanOrEqual(A4.width - m + 0.01);
          expect(o.y).toBeGreaterThanOrEqual(m - 0.01);
          expect(o.y + o.h).toBeLessThanOrEqual(A4.height - m + 0.01);
        }
      }
      const ops = l.pages[0]!;
      // Each part starts below the whole of the part before it.
      const title = first(ops, "title");
      expect(title.y).toBeGreaterThanOrEqual(l.headerBottom);
      if (t.design.showHeader) {
        const company = first(ops, "company");
        expect(title.y).toBeGreaterThanOrEqual(company.y + company.h); // the reported bug: SALARY SLIP was drawn inside the name
        for (const logo of ops.filter((o) => o.role === "logo")) expect(title.y).toBeGreaterThanOrEqual(logo.y + logo.h);
      }
      const period = ops.find((o) => o.role === "period");
      if (period) expect(period.y).toBeGreaterThanOrEqual(title.y + title.h);
      const name = first(ops, "employee-name");
      expect(name.y).toBeGreaterThanOrEqual((period ?? title).y + (period ?? title).h);
      const fields = ops.filter((o) => o.role === "employee-field");
      const firstRow = first(ops, "row-label");
      expect(firstRow.y).toBeGreaterThanOrEqual(Math.max(name.y + name.h, ...fields.map((f) => f.y + f.h)));
      expect(l.pages).toHaveLength(1); // one page, even at the largest settings
    });
  }
});

describe("text too long for one page", () => {
  it("continues on a second page without overlapping; the footer sits at the foot of the last page only", () => {
    const huge: SlipRun = { ...LONG, employeeName: "Very Long Employee Name ".repeat(40).trim(), designationName: "An Exceptionally Long Designation Title ".repeat(30).trim() };
    const l = layout(huge, T((t) => Object.assign(t.design, { margin: 72, sectionSpacing: 28, fontSize: 13, hideZeroRows: false })));
    expect(l.pages.length).toBeGreaterThan(1);
    l.pages.forEach((page, p) => {
      const b = boxes(page);
      for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) expect(overlap(b[i]!, b[j]!)).toBe(false);
      for (const o of b) expect(o.y + o.h).toBeLessThanOrEqual(A4.height - 72 + 0.01);
      expect(page.some((o) => o.role === "footer-meta"), `page ${p + 1}`).toBe(p === l.pages.length - 1);
    });
  });
});

describe("the figures are the run's own", () => {
  it("each line is the stored value as the Salary pages format it — nothing rounded, nothing recalculated", () => {
    const model = buildSlipModel(REPORTED, T((t) => (t.design.hideZeroRows = false)), ORG);
    const v = Object.fromEntries(model.rows.map((r) => [r.key, r.value]));
    expect(v).toEqual({
      monthlyCtc: inrPaise(monthlyCtcPaise(REPORTED.annualCtc)),
      perDayRate: "₹1,388.90",
      payableDays: "9 of 30",
      lateDeduction: "0 days",
      gross: inr2(REPORTED.gross),
      pt: "₹0.00",
      tds: "− ₹0.05",
      advances: "₹0.00",
      pendingBalance: "₹0.00",
      netPayable: inr2(REPORTED.netPayable),
      paymentStatus: PAYMENT_STATUS_LABEL[paymentStatusOf(REPORTED)],
    });
    expect(v.netPayable).toBe("₹12,499.95"); // the old PDF printed ₹12,500 for this run
    expect(v.monthlyCtc).toBe("₹41,667.00");
  });

  it("the same run gives the same figures under any template; the template only chooses, orders and names lines", () => {
    const a = buildSlipModel(LONG, DEFAULT_SLIP_TEMPLATE, ORG);
    const b = buildSlipModel(LONG, T((t) => (t.rows.reverse(), (t.rows[0]!.label = "Take home"), (t.rows.find((r) => r.key === "tds")!.visible = false))), ORG);
    const byKey = (m: typeof a) => Object.fromEntries(m.rows.map((r) => [r.key, r.value]));
    for (const [k, value] of Object.entries(byKey(b))) expect(value, k).toBe(byKey(a)[k]);
    expect(b.rows[0]).toMatchObject({ key: "paymentStatus", label: "Take home" });
    expect(b.rows.some((r) => r.key === "tds")).toBe(false);
  });

  it("zero deductions are hidden only when the template says so", () => {
    expect(buildSlipModel(REPORTED, DEFAULT_SLIP_TEMPLATE, ORG).rows.map((r) => r.key)).toEqual(["monthlyCtc", "perDayRate", "payableDays", "gross", "tds", "netPayable", "paymentStatus"]);
    expect(buildSlipModel(REPORTED, T((t) => (t.design.hideZeroRows = false)), ORG).rows).toHaveLength(11);
  });

  it("the company is the template's name, else the employee's paying entity, else the organisation's", () => {
    expect(buildSlipModel(REPORTED, DEFAULT_SLIP_TEMPLATE, ORG).header!.company).toBe("JMT DRIVE SOLUTIONS");
    expect(buildSlipModel({ ...REPORTED, payingEntityName: "Legacy Creators" }, DEFAULT_SLIP_TEMPLATE, ORG).header!.company).toBe("LEGACY CREATORS");
    expect(buildSlipModel({ ...REPORTED, payingEntityName: "Legacy Creators" }, T((t) => Object.assign(t.header, { companyName: "JMT Group", uppercase: false })), ORG).header!.company).toBe("JMT Group");
  });

  it("a partial payment and lines that don't add up to the saved net are said, as View slip says them", () => {
    const notes = buildSlipModel({ ...REPORTED, disbursedAmount: 10_000, netPayable: 12_499.9 }, DEFAULT_SLIP_TEMPLATE, ORG).notes;
    expect(notes[0]).toBe("Paid: ₹10,000.00. The remaining ₹2,499.90 is carried into the next month.");
    expect(notes[1]).toBe("The itemised lines differ from the saved net pay by − ₹0.05.");
  });
});

describe("the PDF itself", () => {
  it("is a PDF; every rupee sign is drawn as an outline, never through Helvetica, and the minus sign prints as a dash", async () => {
    const buf = await renderSalarySlipPdf(buildSlipModel(LONG, DEFAULT_SLIP_TEMPLATE, ORG));
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    const ops = layout(LONG, DEFAULT_SLIP_TEMPLATE).pages.flat();
    for (const o of ops) if (o.kind === "text") expect(o.text, o.role).not.toMatch(/[₹−]/);
    expect(ops.filter((o) => o.kind === "money" && o.text.includes("₹")).length).toBeGreaterThan(5);
    expect(ops.find((o) => o.role === "row-value" && "text" in o && o.text.startsWith("–"))).toBeTruthy();
  });

  it("a template change shows in the next PDF: a renamed line, a hidden one, a hidden footer, a centred header", () => {
    const before = layout(REPORTED, DEFAULT_SLIP_TEMPLATE).pages.flat();
    const after = layout(REPORTED, T((t) => ((t.rows.find((r) => r.key === "netPayable")!.label = "Take-home pay"), (t.rows.find((r) => r.key === "perDayRate")!.visible = false), (t.design.showFooter = false), (t.header.align = "center")))).pages.flat();
    const labels = (ops: Placed[]) => ops.filter((o) => o.role === "row-label").map((o) => ("text" in o ? o.text : ""));
    expect(labels(before)).toContain("Net payable");
    expect(labels(after)).toContain("Take-home pay");
    expect(labels(after)).not.toContain("Per-day rate");
    expect(before.some((o) => o.role === "footer")).toBe(true);
    expect(after.some((o) => o.role === "footer" || o.role === "footer-meta")).toBe(false);
    expect(first(after, "company")).toMatchObject({ align: "center" });
  });
});
