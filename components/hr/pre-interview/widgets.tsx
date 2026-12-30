"use client";

import * as React from "react";
import { Star } from "lucide-react";
import { show10, toneOf } from "@/lib/hr/candidates/evaluation";

/** A ring showing `value` out of `max`. */
export function Ring({ value, max = 10, size = 72, text }: { value: number | null; max?: number; size?: number; text?: string }) {
  const share = value === null ? 0 : Math.max(0, Math.min(1, value / max));
  const colour = toneOf(value === null ? null : share * 10);
  return (
    <div className="grid place-items-center rounded-full shrink-0" style={{ width: size, height: size, background: `conic-gradient(${colour} ${share * 360}deg, #E8EEF4 0deg)` }}>
      <div className="grid place-items-center rounded-full bg-white font-bold text-ink-strong" style={{ width: size - 14, height: size - 14, fontSize: size / 4.6 }}>
        {text ?? (value === null ? "–" : show10(value))}
      </div>
    </div>
  );
}

/** Ten stars in half steps. Choosing the current value again clears it. */
export function Stars({ value, onChange, label, disabled }: { value: number | null; onChange: (v: number | null) => void; label: string; disabled?: boolean }) {
  return (
    <div role="group" aria-label={label} className="flex items-center gap-0.5 flex-wrap">
      {Array.from({ length: 10 }, (_, i) => {
        const fill = value === null ? 0 : Math.max(0, Math.min(1, value - i));
        return (
          <span key={i} className="relative inline-block w-5 h-5">
            <Star size={20} aria-hidden className="text-[#CED8E2]" />
            <span className="absolute inset-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
              <Star size={20} aria-hidden className="text-[#3AB9FF] fill-[#3AB9FF]" />
            </span>
            {[0.5, 1].map((half) => (
              <button key={half} type="button" disabled={disabled} aria-label={`${label}: ${i + half} of 10`} aria-pressed={value === i + half}
                onClick={() => onChange(value === i + half ? null : i + half)}
                className={`absolute top-0 h-full w-1/2 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5982FF]/50 disabled:cursor-not-allowed ${half === 1 ? "right-0" : "left-0"}`} />
            ))}
          </span>
        );
      })}
      <span className="ml-2 text-[12.5px] font-semibold text-ink-strong whitespace-nowrap">{value === null ? "—" : value} / 10</span>
    </div>
  );
}

export function Choice({ options, value, onChange, label }: { options: readonly [string, string, string?][]; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-lg border border-[#E1E6EB] bg-white p-0.5">
      {options.map(([v, text, colour]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} onClick={() => onChange(value === v ? "" : v)}
          className={`h-7 rounded-md px-3 text-[12.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5982FF]/40 ${value === v ? "text-white" : "text-ink-soft hover:bg-[#EEF2F6]"}`}
          style={value === v ? { background: colour ?? "#314155" } : undefined}>
          {text}
        </button>
      ))}
    </div>
  );
}
