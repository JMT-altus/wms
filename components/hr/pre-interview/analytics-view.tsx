import { STAGES, STAGE_LABEL, round1, toneOf, type Stage } from "@/lib/hr/candidates/evaluation";
import type { computeAnalytics } from "@/lib/hr/candidates/analytics";
import { fmtMonth } from "@/lib/dates";
import { card } from "../ui";
import { Ring } from "./widgets";

const STAGE_COLOUR: Record<Stage, string> = { hired: "#00617E", shortlisted: "#0055A1", new: "#93A4B8", rejected: "#2A53B2" };
const ORDER: Stage[] = ["hired", "shortlisted", "new", "rejected"];
const dash = (n: number | null, suffix = "") => (n === null ? "-" : `${n}${suffix}`);

function Panel({ title, sub, children, empty }: { title: string; sub: string; children: React.ReactNode; empty?: string | false }) {
  return (
    <section className={`${card} grid min-w-0 content-start gap-3 p-4 sm:p-5`}>
      <div><h2 className="text-[15px] font-bold text-ink-strong">{title}</h2><p className="text-[12.5px] text-ink-subtle">{sub}</p></div>
      {empty ? <p className="text-[13px] text-ink-muted">{empty}</p> : children}
    </section>
  );
}

function Bar({ label, value, max, text, colour }: { label: React.ReactNode; value: number; max: number; text: string; colour: string }) {
  return (
    <div>
      <div className="flex justify-between gap-3 text-[13px]"><span className="min-w-0 text-ink-strong [overflow-wrap:anywhere]">{label}</span><span className="text-ink-subtle whitespace-nowrap">{text}</span></div>
      <div className="mt-1 h-2 rounded-full bg-[#E8EEF4]"><div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${max ? Math.min(100, (value / max) * 100) : 0}%`, background: colour }} /></div>
    </div>
  );
}

const Legend = () => (
  <div className="flex gap-3 flex-wrap text-[12px] text-ink-muted">
    {ORDER.map((s) => <span key={s} className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-full" style={{ background: STAGE_COLOUR[s] }} />{STAGE_LABEL[s]}</span>)}
  </div>
);

export function AnalyticsView({ a }: { a: ReturnType<typeof computeAnalytics> }) {
  const metrics: [string, string, string, string][] = [
    ["Total Interviews", String(a.interviews), `${a.total} candidates on file`, "#2C4EE2"],
    ["Hire Rate", dash(a.hireRate, "%"), `${a.hired}/${a.decided} decided`, "#00617E"],
    ["Reject Rate", dash(a.rejectRate, "%"), `${a.rejected}/${a.decided} decided`, "#2A53B2"],
    ["Avg Interview Score", dash(a.avgScore, "/100"), "weighted composite", "#0055A1"],
    ["Avg Candidate Rating", a.avgGut === null ? "-" : `${round1(a.avgGut)}/10`, "interviewer gut call", "#0092D2"],
    ["In Pipeline", String(a.inPipeline), `${a.stages.new} new · ${a.stages.shortlisted} shortlisted`, "#596471"],
  ];
  let angle = 0;
  const donut = STAGES.length && a.total
    ? ORDER.map((s) => { const from = angle; angle += (a.stages[s] / a.total) * 360; return `${STAGE_COLOUR[s]} ${from}deg ${angle}deg`; }).join(", ")
    : "#EDF1F4 0deg 360deg";
  const maxMonth = Math.max(1, ...a.trend.map((t) => t.count));
  const maxRole = Math.max(1, ...a.funnel.map((f) => f.count));
  const none = "No ratings recorded yet.";
  const skills = (list: { name: string; value: number | null; n: number }[]) =>
    list.map((i) => <Bar key={i.name} label={i.name} value={i.value ?? 0} max={10} colour={toneOf(i.value)} text={i.value === null ? "-" : `${round1(i.value)} · n=${i.n}`} />);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
      <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-6">
        {metrics.map(([name, value, sub, colour]) => (
          <div key={name} className={`${card} relative overflow-hidden p-4`}>
            <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ background: colour }} />
            <div className="text-[10px] uppercase tracking-[0.14em] font-bold text-ink-subtle">{name}</div>
            <div className="mt-1.5 text-[26px] font-bold leading-none tabular-nums" style={{ color: colour }}>{value}</div>
            <div className="mt-1.5 text-[12.5px] leading-snug text-ink-muted">{sub}</div>
          </div>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Candidate Pipeline" sub="Every candidate by current stage">
          <div className="flex items-center gap-6 flex-wrap">
            <div className="grid size-36 shrink-0 place-items-center rounded-full" style={{ background: `conic-gradient(${donut})` }}>
              <div className="grid place-items-center content-center w-24 h-24 rounded-full bg-white">
                <b className="text-[24px] text-ink-strong">{a.total}</b><span className="text-[10px] uppercase font-bold text-ink-subtle">Candidates</span>
              </div>
            </div>
            <ul className="grid gap-1 text-[13px]">
              {ORDER.map((s) => (
                <li key={s} className="flex items-center gap-2"><i className="w-2.5 h-2.5 rounded-full" style={{ background: STAGE_COLOUR[s] }} />
                  <span className="text-ink-strong">{STAGE_LABEL[s]}</span><span className="text-ink-subtle">{a.stages[s]} · {a.total ? Math.round((a.stages[s] / a.total) * 100) : 0}%</span></li>
              ))}
            </ul>
          </div>
        </Panel>
        <Panel title="Scores at a Glance" sub="Interview quality & offer conversion">
          <div className="flex gap-8 flex-wrap">
            <div className="grid justify-items-center gap-1"><Ring value={a.avgScore} max={100} size={104} text={dash(a.avgScore)} /><b className="text-[13px]">Avg Score</b><span className="text-[12px] text-ink-subtle">of 100</span></div>
            <div className="grid justify-items-center gap-1"><Ring value={a.offer.pct} max={100} size={104} text={dash(a.offer.pct, "%")} /><b className="text-[13px]">Offer Acceptance</b><span className="text-[12px] text-ink-subtle">{a.offer.joined}/{a.offer.of} joined</span></div>
          </div>
          <p className="text-[12px] text-ink-subtle">Offer acceptance is approximated as hired ÷ (shortlisted + hired) — the pipeline has no explicit &quot;offered&quot; stage.</p>
        </Panel>
        <Panel title="Interview Trend by Month" sub="Volume of interviews and average score over time" empty={!a.trend.length && "No interviews yet."}>
          <div className="table-scroll flex h-44 items-end gap-3 overflow-x-auto pb-1">
            {a.trend.map((t) => (
              <div key={t.month} className="grid content-end justify-items-center gap-1 min-w-[48px] h-full">
                <span className="text-[11px] text-ink-subtle">{t.avg === null ? "-" : Math.round(t.avg)}</span>
                <div className="w-7 rounded-t-md" style={{ height: `${(t.count / maxMonth) * 100}px`, background: "linear-gradient(180deg, #5982FF, #2C4EE2)" }} title={`${t.count} interviews`} />
                <b className="text-[12px]">{t.count}</b>
                <span className="text-[11px] text-ink-subtle whitespace-nowrap">{fmtMonth(t.month)}</span>
              </div>
            ))}
          </div>
          <p className="text-[12px] text-ink-subtle">Bars: interviews per month. Number above: average score (0–100).</p>
        </Panel>
        <Panel title="Role-wise Hiring Funnel" sub="Candidates and hire rate per position applied" empty={!a.funnel.length && "No candidates yet."}>
          <Legend />
          {a.funnel.map((f) => (
            <div key={f.position}>
              <div className="flex justify-between gap-3 text-[13px]"><span className="text-ink-strong">{f.position}</span><span className="text-ink-subtle">{f.count} · {f.hirePct}% hire</span></div>
              <div className="mt-1 flex h-2 overflow-hidden rounded-full bg-[#E8EEF4]" style={{ width: `${(f.count / maxRole) * 100}%` }}>
                {ORDER.map((s) => <div key={s} style={{ width: `${(f.stages[s] / f.count) * 100}%`, background: STAGE_COLOUR[s] }} title={`${STAGE_LABEL[s]}: ${f.stages[s]}`} />)}
              </div>
            </div>
          ))}
        </Panel>
        <Panel title="Avg Evaluation Scores" sub="Mean micro score per evaluation section (0–10)" empty={a.sections.every((s) => s.value === null) && none}>
          {a.sections.map((s) => <Bar key={s.key} label={`${s.key} ${s.title}`} value={s.value ?? 0} max={10} colour={toneOf(s.value)} text={s.value === null ? "-" : `${round1(s.value)}/10`} />)}
        </Panel>
        <Panel title="Technical Skill Distribution" sub="Average proficiency across candidates (0–10)" empty={!a.technical.length && none}>{skills(a.technical)}</Panel>
        <Panel title="Behavioural Skill Distribution" sub="Average base-expectation ratings (0–10)" empty={a.behavioural.every((i) => i.value === null) && none}>{skills(a.behavioural)}</Panel>
        <Panel title="Top Interviewers" sub="By interviews conducted, with average candidate score" empty={!a.interviewers.length && "No interviews yet."}>
          <ol className="grid gap-2">
            {a.interviewers.map((p, i) => (
              <li key={p.name} className="flex items-center gap-3 text-[13px]">
                <b className="grid size-6 shrink-0 place-items-center rounded-full bg-[#F5F8FC] text-[12px] tabular-nums text-ink-soft">{i + 1}</b>
                <span className="flex-1 min-w-0"><span className="block font-semibold text-ink-strong">{p.name}</span><span className="text-ink-subtle">{p.interviews} interviews · {p.scored} scored</span></span>
                <b className="rounded-full bg-[#E3F1FF] px-2 py-0.5 tabular-nums text-[#2441BA]">{p.avg === null ? "-" : Math.round(p.avg)}</b>
              </li>
            ))}
          </ol>
        </Panel>
        <Panel title="Most Common Rejection Reasons" sub="From evaluation notes on rejected candidates" empty={!a.rejections.length && "No rejection reasons recorded yet."}>
          {a.rejections.map((r) => <Bar key={r.reason} label={r.reason} value={r.count} max={a.rejections[0]!.count} colour="#2A53B2" text={String(r.count)} />)}
        </Panel>
        <Panel title="Top Hiring Sources" sub="Where candidates heard about the opening" empty={!a.sources.length && "No sources recorded yet."}>
          {a.sources.map((s) => <Bar key={s.source} label={s.source} value={s.count} max={a.sources[0]!.count} colour="#0055A1" text={`${s.count} · ${s.hirePct}% hire`} />)}
        </Panel>
        <Panel title="Interview Completion Time" sub="Avg time from form start to submission">
          <div className="text-[34px] font-bold text-ink-strong">{a.completion.days === null ? "-" : `${round1(a.completion.days)}d`}</div>
          <p className="text-[13px] text-ink-muted">across {a.completion.forms} completed forms</p>
        </Panel>
      </div>
    </div>
  );
}
