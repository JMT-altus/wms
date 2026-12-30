export function EmptyState({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="rounded-[18px] p-8 text-center" style={{ background: "#fff", border: "1px dashed rgba(10,24,42,0.14)" }}>
      <p className="text-ink-strong font-semibold text-[17px]">{title}</p>
      <p className="text-ink-muted text-[14px] mt-1">{sub}</p>
    </div>
  );
}

/** Small page-title header used across the Incentive Tracker routes. */
export function PageHead({ eyebrow, title, sub, right }: { eyebrow: string; title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3 flex-wrap mb-3">
      <div>
        <div style={{ fontFamily: "var(--font-mono-display), ui-monospace, monospace", fontSize: 12, fontWeight: 800, letterSpacing: "0.24em", color: "#0076D9" }}>{eyebrow}</div>
        <h1 className="text-display-md text-ink-strong mt-1">{title}</h1>
        {sub && <p className="text-ink-muted mt-0.5 text-[13px]">{sub}</p>}
      </div>
      {right}
    </div>
  );
}
