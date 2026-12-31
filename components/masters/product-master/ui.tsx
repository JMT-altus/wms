"use client";

import * as React from "react";
import type { Route } from "next";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { MASTERS_GRADIENT } from "../theme";

/** Filters live in the URL, so a filtered list can be refreshed, shared and exported as it is. */
export function useQuery() {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [loading, start] = React.useTransition();
  const set = React.useCallback(
    (changes: Record<string, string | null>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(changes)) v ? next.set(k, v) : next.delete(k);
      if (!("page" in changes)) next.delete("page");
      start(() => router.replace(`${path}?${next}` as Route, { scroll: false }));
    },
    [params, path, router],
  );
  return { params, set, loading, refresh: () => start(() => router.refresh()) };
}

/** Writes to the URL shortly after typing stops. */
export function SearchBox({ value, onSearch, label }: { value: string; onSearch: (v: string) => void; label: string }) {
  const [text, setText] = React.useState(value);
  React.useEffect(() => {
    if (text === value) return;
    const t = setTimeout(() => onSearch(text), 300);
    return () => clearTimeout(t);
  }, [text, value, onSearch]);
  return (
    <input
      type="search"
      aria-label={label}
      placeholder={label}
      value={text}
      onChange={(e) => setText(e.target.value)}
      className="h-10 w-full sm:w-80 rounded-chip border border-hairline bg-surface-card px-3 text-[14px] text-ink-strong"
    />
  );
}

export function Chip({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 max-w-[220px] rounded-pill border border-hairline bg-surface-card px-2 text-[12.5px] font-semibold text-ink-soft"
    >
      <option value="">{label}: All</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function PrimaryButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} className="h-10 shrink-0 rounded-chip px-4 text-[14px] font-bold text-white disabled:opacity-60" style={{ background: MASTERS_GRADIENT }} />;
}

export function QuietButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} className="h-9 shrink-0 rounded-chip border border-hairline bg-surface-card px-3 text-[13px] font-semibold text-ink-soft disabled:opacity-40" />;
}

export function Table({ head, loading, children }: { head: React.ReactNode; loading?: boolean; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-section border border-hairline bg-surface-card" aria-busy={loading} style={loading ? { opacity: 0.55 } : undefined}>
      <table className="w-full min-w-[760px] text-left text-[13.5px]">
        <thead className="bg-surface-soft text-[11px] uppercase tracking-[0.08em] text-ink-subtle">
          <tr>{head}</tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

export const TH = ({ children }: { children?: React.ReactNode }) => <th className="px-3 py-2.5 font-bold whitespace-nowrap">{children}</th>;
export const TD = ({ children, className = "" }: { children?: React.ReactNode; className?: string }) => (
  <td className={`border-t border-hairline px-3 py-2 align-middle text-ink-soft ${className}`}>{children}</td>
);

export function Empty({ span, children }: { span: number; children: React.ReactNode }) {
  return (
    <tr>
      <td colSpan={span} className="px-3 py-10 text-center text-ink-subtle">
        {children}
      </td>
    </tr>
  );
}

export function Pager({ page, pages, total, noun, onPage }: { page: number; pages: number; total: number; noun: string; onPage: (p: number) => void }) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink-muted">
      <span className="tabular-nums">
        {total.toLocaleString("en-IN")} {noun} · page {page} of {pages}
      </span>
      <span className="flex gap-2">
        <QuietButton disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </QuietButton>
        <QuietButton disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </QuietButton>
      </span>
    </div>
  );
}
