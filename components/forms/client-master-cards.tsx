"use client";

import * as React from "react";

export type ClientCardKey = "total" | "dupGstin" | "dupName" | "missingGstin" | "incomplete";

const CARDS: { key: ClientCardKey; label: string; hint: string; tone: string; tint: string }[] = [
  { key: "total", label: "Total customers", hint: "Show every customer", tone: "var(--color-ink-strong)", tint: "var(--color-surface-soft)" },
  { key: "dupGstin", label: "Duplicate GSTIN", hint: "Customers sharing a GSTIN with another", tone: "var(--color-red-deep)", tint: "var(--color-red-bg)" },
  { key: "dupName", label: "Possible duplicate", hint: "Customers whose name matches another's", tone: "var(--color-amber-deep)", tint: "var(--color-amber-bg)" },
  { key: "missingGstin", label: "Missing GSTIN", hint: "No GSTIN, and not Consumer or Unregistered", tone: "var(--color-rose-deep)", tint: "var(--color-rose-bg)" },
  { key: "incomplete", label: "Incomplete", hint: "Missing at least one of the 12 tracked fields", tone: "var(--color-slate-deep)", tint: "var(--color-slate-bg)" },
];

/**
 * The Customer Master's summary cards. Each count covers every customer at
 * the chosen Status — not only the page or the search — and clicking a card
 * filters the table to it (Total clears those filters).
 */
export function ClientMasterCards({
  counts,
  active,
  onPick,
  accent,
}: {
  counts: Record<ClientCardKey, number>;
  active: ClientCardKey | null;
  onPick: (key: ClientCardKey) => void;
  accent: string;
}) {
  return (
    <div className="grid gap-2.5 mb-3" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
      {CARDS.map((c) => {
        const on = active === c.key;
        return (
          <button
            key={c.key}
            type="button"
            aria-pressed={on}
            title={c.hint}
            onClick={() => onPick(c.key)}
            className="text-left rounded-section px-4 py-3 bg-surface-card border transition-colors hover:border-hairline-strong"
            style={{
              borderColor: on ? accent : "var(--color-hairline)",
              boxShadow: on ? `0 0 0 1px ${accent}` : undefined,
              background: on ? c.tint : undefined,
            }}
          >
            <span className="block text-ink-muted font-semibold" style={{ fontSize: 12.5 }}>
              {c.label}
            </span>
            <span
              className="block font-black tabular-nums"
              style={{ fontSize: 24, lineHeight: 1.2, color: counts[c.key] > 0 || c.key === "total" ? c.tone : "var(--color-ink-muted)" }}
            >
              {counts[c.key].toLocaleString("en-IN")}
            </span>
          </button>
        );
      })}
    </div>
  );
}
