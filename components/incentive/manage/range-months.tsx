"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { BLUE, BTN, rs } from "@/components/admin/master/incentive-rules/calc-ui";
import { coverageLabel, fmtMonthLong, rangeLabel, type DateRange } from "@/lib/incentives/period-range";
import { CategoryName, MonthStatus, TableCard, calcHref } from "./manage-ui";
import type { OverviewCategory } from "./overview";
import { fmtDay } from "./stages";

/**
 * Incentive Management, for a custom DATE RANGE: the calendar months the range touches, each exactly as it is
 * calculated — once, whole — with how much of it the range covers. Incentives are calculated per calendar month (its
 * thresholds, limits and approval are the month's), so nothing is split or prorated, and each month keeps its own
 * rules version. Every month opens its own screens, where it is calculated and decided as before. Reads only.
 */

export interface RangeMonth {
  month: string;
  categories: OverviewCategory[];
}

/** The period in words, above everything a range shows — so it is never mistaken for a month or a new period. */
export function PeriodBanner({ range }: { range: DateRange }) {
  return (
    <div role="note" aria-label="Selected period" className="mb-3 rounded-lg border border-[#C7D8F8] bg-[#F5F9FF] px-3 py-2 text-[12.5px] text-[#1E3A6E]">
      <p>
        <strong>Selected period: {rangeLabel(range)}</strong> (from and to dates included) · {range.months.length} calendar month{range.months.length === 1 ? "" : "s"}:{" "}
        {range.months.map((m) => `${fmtMonthLong(m)} (${coverageLabel(m, range)})`).join(", ")}.
      </p>
      <p className="mt-0.5 text-[#475569]">
        Incentives are calculated per calendar month — each month&apos;s thresholds, limits, approval and payment are that month&apos;s — so a date range is never a new period: each month it touches is shown once, as calculated, with its own rules version. Nothing is split or prorated.
      </p>
    </div>
  );
}

/** One table per month (category by category), then each salesperson's adopted payable month by month. */
export function RangeMonths({ range, programId, months, today, mode }: { range: DateRange; programId: string; months: RangeMonth[]; today: string; mode: "overview" | "calculate" }) {
  return (
    <div className="grid gap-4">
      {months.map(({ month, categories }) => (
        <section key={month} aria-label={`${fmtMonthLong(month)}`}>
          <h2 className="mb-1.5 text-[13.5px] font-bold text-ink-strong">
            {fmtMonthLong(month)} <span className="font-normal text-ink-muted">· the range covers {coverageLabel(month, range)}</span>
            {month.slice(0, 7) > today.slice(0, 7) && <span className="ml-2 text-[12px] font-normal text-ink-subtle">(a month still to come)</span>}
          </h2>
          <TableCard label={`Categories for ${fmtMonthLong(month)}`} minWidth={980} head={["Category", "Rules in force", "Latest calculation", "Adopted calculation", "Status", ""]}>
            {categories.map((c) => (
              <tr key={c.category} className="border-t border-hairline align-top" aria-label={`Category ${c.category}, ${fmtMonthLong(month)}`}>
                <td className="px-3 py-2"><CategoryName category={c.category} /></td>
                <td className="px-3 py-2">{!c.ready ? <span className="text-ink-subtle">Not available yet</span> : c.rules ? <>version {c.rules.versionNo}<span className="block text-[11.5px] text-ink-subtle">in force from {fmtDay(c.rules.effectiveFrom)}</span></> : <span className="text-ink-subtle">No published rules</span>}</td>
                <td className="px-3 py-2">{c.latest ? <>{c.latest.status === "blocked" ? "Blocked" : "Calculated"}<span className="block text-[11.5px] text-ink-subtle">{fmtDay(c.latest.computedAt)} · as of {fmtDay(c.latest.asOf)}</span></> : <span className="text-ink-subtle">Not calculated</span>}</td>
                <td className="px-3 py-2">{c.row?.run ? <><span className="font-semibold text-ink-strong">{rs(c.row.approvedTotalPaise)}</span> to {c.row.run.salespeople} salesperson{c.row.run.salespeople === 1 ? "" : "s"}<span className="block text-[11.5px] text-ink-subtle">version {c.row.run.configVersionNo}</span></> : <span className="text-ink-subtle">—</span>}</td>
                <td className="px-3 py-2">{c.row ? <MonthStatus status={c.row.status} /> : <span className="text-ink-subtle">—</span>}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right">
                  {c.ready && (
                    <span className="inline-flex flex-col items-end gap-1">
                      <Link href={calcHref(c.category, programId, month) as Route} className={BTN} style={{ background: BLUE }} aria-label={`Open Category ${c.category} calculation for ${fmtMonthLong(month)}`}>
                        {mode === "calculate" ? "Calculate this month" : "Open calculation"}
                      </Link>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </TableCard>
        </section>
      ))}
      <EmployeeWise months={months} />
    </div>
  );
}

/**
 * Each salesperson's payable in each month's ADOPTED calculation (category by category), and the total across the
 * months — every month counted once. Whole months: a range covering part of a month shows that month in full.
 */
export function EmployeeWise({ months }: { months: RangeMonth[] }) {
  const people = new Map<string, { name: string; byMonth: Map<string, number> }>();
  for (const { month, categories } of months)
    for (const c of categories)
      for (const e of c.row?.employees ?? []) {
        const p = people.get(e.key) ?? { name: e.name, byMonth: new Map() };
        p.byMonth.set(month, (p.byMonth.get(month) ?? 0) + e.payablePaise);
        people.set(e.key, p);
      }
  if (!people.size) return <p className="text-[12.5px] text-ink-muted">No adopted calculation in these months yet, so there are no salesperson-wise results.</p>;
  const rows = [...people.entries()].map(([key, p]) => ({ key, ...p })).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <TableCard label="Salesperson-wise payable" minWidth={600} head={["Salesperson", ...months.map((m) => fmtMonthLong(m.month)), "Total"]}>
      {rows.map((p) => (
        <tr key={p.key} className="border-t border-hairline">
          <td className="px-3 py-2 font-semibold text-ink-strong">{p.name}</td>
          {months.map((m) => (
            <td key={m.month} className="px-3 py-2 tabular-nums">{p.byMonth.has(m.month) ? rs(p.byMonth.get(m.month)!) : "—"}</td>
          ))}
          <td className="px-3 py-2 font-semibold tabular-nums">{rs([...p.byMonth.values()].reduce((a, b) => a + b, 0))}</td>
        </tr>
      ))}
    </TableCard>
  );
}
