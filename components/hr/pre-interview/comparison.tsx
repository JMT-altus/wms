import {
  RATING_SECTIONS, composites, gateSummary, overall, sectionScore, show10, suggestion,
  type Evaluation, type Management,
} from "@/lib/hr/candidates/evaluation";
import { badge, badgeTone, card, td, th } from "../ui";
import { Ring } from "./widgets";

export function Comparison({ evaluation: e, management: m }: { evaluation: Evaluation; management: Management }) {
  const total = overall(e);
  const gate = gateSummary(e);
  const rec = e.recommendation ?? suggestion(e);
  const mine = Object.values(m.ratings);
  const mAvg = mine.length ? mine.reduce((a, b) => a + b, 0) / mine.length : null;
  return (
    <section className={`${card} grid grid-cols-[minmax(0,1fr)] gap-4 p-4 sm:p-5`}>
      <h2 className="text-[16px] font-bold text-ink-strong">Interviewer × Management</h2>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="grid content-start gap-3 rounded-xl border border-t-[3px] border-[#E1E6EB] border-t-[#0068C2] p-4">
          <div><div className="font-bold text-ink-strong">Interviewer</div><div className="text-[12px] text-ink-subtle">Candidate Evaluation Checklist</div></div>
          <div className="flex items-center gap-3">
            <Ring value={total.score === null ? null : total.score / 10} />
            <div className="text-[13px] text-ink-muted">
              <div className="font-bold text-ink-strong">{total.score ?? "—"} / 100</div>
              <div>{total.rated} / {total.of} sections rated</div>
            </div>
          </div>
          <div className="flex gap-2 flex-wrap">
            <span className={`${badge} ${rec === "Reject" ? badgeTone.red : badgeTone.blue}`}>{rec ?? "No recommendation"}</span>
            {e.overrideReason && <span className={`${badge} ${badgeTone.amber}`}>Override</span>}
            <span className={`${badge} ${gate.flagged ? badgeTone.red : badgeTone.grey}`}>
              {gate.failed.length} flagged{gate.excepted ? " - exception noted" : ""} · {gate.answered}/{gate.total}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {composites(e).tiles.map(([name, v]) => (
              <div key={name} className="rounded-lg bg-[#F5F8FC] p-2 text-center">
                <div className="text-[15px] font-bold tabular-nums text-ink-strong">{show10(v)}</div>
                <div className="text-[11px] text-ink-subtle">{name}</div>
              </div>
            ))}
          </div>
          {e.overrideReason && <p className="rounded-lg bg-[#E9F3FF] text-[#006693] p-2 text-[12.5px]"><b>Recommendation overridden.</b> {e.overrideReason}</p>}
        </div>
        <div className="grid content-start gap-3 rounded-xl border border-t-[3px] border-[#E1E6EB] border-t-[#3B64FF] p-4">
          <div><div className="font-bold text-ink-strong">Management</div><div className="text-[12px] text-ink-subtle">Management Assessment</div></div>
          {!m.savedAt ? (
            <p className="text-[13px] text-ink-muted"><b>Not filled yet.</b> Once this pass is saved, its scores appear here for comparison.</p>
          ) : (
            <>
              <div className="flex items-center gap-3">
                <Ring value={mAvg} />
                <div className="text-[13px] text-ink-muted"><div className="font-bold text-ink-strong">{mine.length} sections rated</div><div>Saved by {m.savedBy}</div></div>
              </div>
              <span className={`${badge} ${badgeTone.blue} justify-self-start`}>{m.recommendation || "No recommendation"}</span>
              {m.reason && <p className="text-[13px] text-ink-strong whitespace-pre-wrap">{m.reason}</p>}
              {m.notes && <p className="text-[13px] text-ink-muted whitespace-pre-wrap">{m.notes}</p>}
            </>
          )}
        </div>
      </div>
      <div className="table-scroll overflow-x-auto rounded-xl border border-[#E1E6EB]">
        <table className="w-full min-w-[460px]">
          <thead><tr>{["Criteria", "Interviewer", "Management", "Δ"].map((h) => <th key={h} className={th}>{h}</th>)}</tr></thead>
          <tbody>
            {RATING_SECTIONS.map((s) => {
              const skipped = s.key === "M" && e.sales !== "yes";
              const a = skipped ? null : sectionScore(e.ratings, s.key);
              const b = m.savedAt ? (m.ratings[s.key] ?? null) : null;
              const d = a !== null && b !== null ? Math.round((b - a) * 10) / 10 : null;
              return (
                <tr key={s.key} className="transition-colors hover:bg-[#F8FCFF]">
                  <td className={td}><span className={`${badge} ${badgeTone.grey} mr-2`}>{s.key}</span>{s.title}</td>
                  <td className={`${td} tabular-nums`}>{skipped ? "Skipped" : show10(a)}</td>
                  <td className={`${td} tabular-nums`}>{show10(b)}</td>
                  <td className={`${td} font-semibold tabular-nums`} style={d ? { color: d > 0 ? "#00617E" : "#2A53B2" } : undefined}>{d === null ? "—" : d > 0 ? `+${d}` : d}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
