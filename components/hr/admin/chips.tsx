"use client";

import { HR_GRADIENT } from "./gradient";

/** A segmented row of filter or tab chips. */
export function Chips<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (v: T) => void;
}) {
  return (
    // On a phone the row scrolls sideways instead of stacking into several lines; from sm up it wraps.
    <div role="group" aria-label={label} className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 py-1 sm:flex-wrap sm:overflow-visible">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={`h-9 shrink-0 whitespace-nowrap rounded-full border px-3.5 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#5982FF]/25 ${value === o.value ? "border-transparent text-white shadow-[0_6px_14px_-8px_rgba(44,78,226,0.7)]" : "border-[#E1E6EB] bg-white text-ink-strong hover:border-[#CDD7E3] hover:bg-[#EEF2F6]"}`}
          style={value === o.value ? { background: HR_GRADIENT } : undefined}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
