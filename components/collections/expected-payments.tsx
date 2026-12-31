"use client";

import * as React from "react";
import { DateField } from "@/components/ui/date-field";
import { fmtDate } from "@/lib/dates";
import { inRange, periodRange, PERIODS, type DateRange, type PeriodKey } from "@/lib/collections/expected";
import { formatInrExact } from "@/lib/collections/money";

export interface PeriodSelection extends DateRange {
  key: PeriodKey | "custom";
  label: string;
}

const TILE = "flex min-w-0 flex-col rounded-lg border px-3 py-2 text-left hover:bg-[#F6FAFD] focus-visible:outline-2 focus-visible:outline-[#003669]";
const tileStyle = (on: boolean): React.CSSProperties => (on ? { borderColor: "#0076D9", background: "#ECF4FE" } : { borderColor: "var(--color-hairline-strong)", background: "#fff" });

/**
 * Expected payment per period: the OUTSTANDING amount (committed less received) of the listed commitments due in it.
 * `items` are the rows left by the page's search and collection-person filters. A tile filters the table to its period.
 */
export function ExpectedPayments({
  items,
  today,
  selected,
  onSelect,
}: {
  items: readonly { committedDate: string | null; outstanding: bigint }[];
  today: string;
  selected: PeriodSelection | null;
  onSelect: (s: PeriodSelection | null) => void;
}) {
  const [customOpen, setCustomOpen] = React.useState(false);
  const [from, setFrom] = React.useState("");
  const [to, setTo] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const sum = (r: DateRange) => items.reduce((s, i) => (inRange(i.committedDate, r) ? s + i.outstanding : s), 0n);
  const custom = selected?.key === "custom" ? selected : null;

  function apply(e: React.FormEvent) {
    e.preventDefault();
    if (!from || !to) return setError("Choose a start date and an end date.");
    if (from > to) return setError("The start date can't be after the end date.");
    setError(null);
    onSelect({ key: "custom", label: "Custom Date Range", from, to });
  }
  function clear() {
    setCustomOpen(false);
    setError(null);
    setFrom("");
    setTo("");
    onSelect(null);
  }

  return (
    <section aria-label="Total payment expected" className="mb-4">
      <div className="mb-1.5 flex flex-wrap items-center gap-2">
        <h2 className="text-[11.5px] font-bold uppercase tracking-[0.06em] text-ink-soft">Total payment expected</h2>
        {selected && (
          <>
            <span role="status" className="text-[12.5px] text-ink-subtle">
              Showing {selected.label}: {fmtDate(selected.from)}
              {selected.to !== selected.from && ` – ${fmtDate(selected.to)}`}
            </span>
            <button type="button" onClick={clear} className="h-7 rounded-md border border-hairline-strong bg-white px-2 text-[12px] font-semibold text-ink-strong hover:bg-[#F6FAFD]">
              Clear date filter
            </button>
          </>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
        {PERIODS.map(([key, label]) => {
          const range = periodRange(key, today);
          const on = selected?.key === key;
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              onClick={() => {
                setCustomOpen(false);
                setError(null);
                onSelect(on ? null : { key, label, ...range });
              }}
              className={TILE}
              style={tileStyle(on)}
            >
              <span className="text-[12px] font-semibold text-ink-soft">{label}</span>
              <span className="truncate text-[15px] font-bold tabular-nums text-ink-strong">{formatInrExact(sum(range))}</span>
            </button>
          );
        })}
        <button type="button" aria-expanded={customOpen} aria-pressed={custom !== null} onClick={() => setCustomOpen((o) => !o)} className={TILE} style={tileStyle(custom !== null)}>
          <span className="text-[12px] font-semibold text-ink-soft">Custom Date Range</span>
          <span className={custom ? "truncate text-[15px] font-bold tabular-nums text-ink-strong" : "text-[13px] text-ink-subtle"}>{custom ? formatInrExact(sum(custom)) : "Select dates"}</span>
        </button>
      </div>
      {customOpen && (
        <form onSubmit={apply} noValidate className="mt-2 flex flex-wrap items-end gap-2">
          <label className="flex flex-col items-start text-[12px] font-semibold text-ink-soft">
            Start date
            <DateField value={from} onChange={setFrom} aria-label="Start date" className="mt-0.5 h-8 w-[160px] rounded-lg border border-hairline-strong bg-white px-2.5 text-[13px]" />
          </label>
          <label className="flex flex-col items-start text-[12px] font-semibold text-ink-soft">
            End date
            <DateField value={to} onChange={setTo} aria-label="End date" className="mt-0.5 h-8 w-[160px] rounded-lg border border-hairline-strong bg-white px-2.5 text-[13px]" />
          </label>
          <button type="submit" className="h-8 rounded-lg px-3.5 text-[13px] font-semibold text-white" style={{ background: "#0076D9" }}>
            Apply
          </button>
          {error && (
            <p role="alert" className="basis-full text-[12.5px] font-semibold text-[#B91C1C]">
              {error}
            </p>
          )}
        </form>
      )}
    </section>
  );
}
