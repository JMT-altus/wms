"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Minus, Plus, Printer, RefreshCw, Share2 } from "lucide-react";
import {
  INSIGHT_LIST_FIELDS, INSIGHT_TEXT_FIELDS, NARRATIVE_FIELDS, RECOMMENDATIONS, SECTIONS, STAGES, STAGE_LABEL,
  composites, gateSummary, overall, ratingWord, sectionProgress, sectionScore, show10, suggestion,
  type Evaluation, type EvaluationDraft, type Item, type Management, type Recommendation, type Section, type Stage,
} from "@/lib/hr/candidates/evaluation";
import { heuristicInsights, type InsightContext } from "@/lib/hr/candidates/insights";
import { linkInterviewForm, saveEvaluation, setCandidateStage, setRecommendation } from "@/app/(app)/hr/pre-interview/actions";
import { preInterviewHref } from "@/lib/hr/pre-interview";
import { DictateButton } from "@/components/ui/dictate-button";
import { Select, type SelectOption } from "@/components/ui/select";
import { confirmToast } from "@/lib/confirm";
import { fireToast } from "@/lib/toast";
import { fmtDateTime } from "@/lib/dates";
import { HR_GRADIENT } from "@/components/hr/ui";
import { badge, badgeTone, btnIcon, btnPrimary, btnSecondary, card, field, label } from "../ui";
import { Choice, Ring, Stars } from "./widgets";
import { Comparison } from "./comparison";
import { EmployeeAvatar } from "../admin/person-avatar";

export interface SheetProps {
  candidate: { id: string; name: string; position: string; stage: Stage; formProgress: number };
  evaluation: Evaluation;
  management: Management;
  me: string;
  interviewers: string[];
  /** Records with an interview form that could be folded into this one. */
  linkable: SelectOption[];
  context: Omit<InsightContext, "now">;
}

const draftOf = (e: Evaluation): EvaluationDraft => ({
  gates: e.gates, exceptions: e.exceptions, notes: e.notes, ratings: e.ratings, confidence: e.confidence, tested: e.tested,
  sales: e.sales, interviewedBy: e.interviewedBy, gut: e.gut, insights: e.insights, narrative: e.narrative,
});

function Area({ text, value, onChange, rows = 3, placeholder = "Type here, or press the microphone to capture by voice…", dictate = true }: {
  text: string; value: string; onChange: (v: string) => void; rows?: number; placeholder?: string; dictate?: boolean;
}) {
  const id = React.useId();
  return (
    <div>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className={label}>{text}</label>
        {dictate && <span className="print:hidden"><DictateButton getValue={() => value} setValue={onChange} size={13} /></span>}
      </div>
      <textarea id={id} rows={rows} className={field} value={value} placeholder={placeholder} onChange={(ev) => onChange(ev.target.value)} />
    </div>
  );
}

function Notes({ value, onChange, name }: { value: string; onChange: (v: string) => void; name: string }) {
  const [open, setOpen] = React.useState(Boolean(value));
  return (
    <div className="w-full">
      <button type="button" className="text-[12px] underline text-ink-subtle print:hidden" aria-expanded={open} onClick={() => setOpen(!open)}>Notes</button>
      {open && <Area text={`Notes — ${name}`} value={value} onChange={onChange} rows={2} />}
    </div>
  );
}

export function EvaluationSheet({ candidate, evaluation, management, me, interviewers, linkable, context }: SheetProps) {
  const router = useRouter();
  const [e, setE] = React.useState<EvaluationDraft>(() => ({ ...draftOf(evaluation), interviewedBy: evaluation.interviewedBy || me }));
  const [meta, setMeta] = React.useState({ recommendation: evaluation.recommendation, overrideReason: evaluation.overrideReason, history: evaluation.history });
  const [stage, setStage] = React.useState(candidate.stage);
  const [status, setStatus] = React.useState<"saved" | "pending" | "saving" | "error">("saved");
  const [pending, setPending] = React.useState<Recommendation | null>(null);
  const [reason, setReason] = React.useState("");
  const [rail, setRail] = React.useState(true);

  // Autosave: one write at a time, always of the latest draft.
  const latest = React.useRef(e);
  const dirty = React.useRef(false);
  const queue = React.useRef<Promise<boolean>>(Promise.resolve(true));
  const timer = React.useRef<ReturnType<typeof setTimeout>>(undefined);

  const flush = React.useCallback(() => {
    clearTimeout(timer.current);
    queue.current = queue.current.then(async () => {
      if (!dirty.current) return true;
      dirty.current = false;
      setStatus("saving");
      const res = await saveEvaluation(candidate.id, latest.current).catch(() => ({ ok: false as const, error: "Could not save." }));
      if (!res.ok) {
        dirty.current = true;
        setStatus("error");
        fireToast({ type: "error", message: res.error });
        return false;
      }
      setStatus(dirty.current ? "pending" : "saved");
      return true;
    });
    return queue.current;
  }, [candidate.id]);

  React.useEffect(() => {
    const warn = (ev: BeforeUnloadEvent) => { if (dirty.current) ev.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => { window.removeEventListener("beforeunload", warn); void flush(); };
  }, [flush]);

  const patch = (change: (prev: EvaluationDraft) => Partial<EvaluationDraft>) => {
    setE((prev) => {
      const next = { ...prev, ...change(prev) };
      latest.current = next;
      return next;
    });
    dirty.current = true;
    setStatus("pending");
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 1200);
  };
  const setKey = <K extends "gates" | "notes" | "ratings" | "confidence" | "tested" | "narrative">(group: K, key: string, value: EvaluationDraft[K][string] | null) =>
    patch((prev) => {
      const map = { ...prev[group] } as Record<string, unknown>;
      if (value === null || value === "") delete map[key];
      else map[key] = value;
      return { [group]: map } as Partial<EvaluationDraft>;
    });

  const total = overall(e);
  const gate = gateSummary(e);
  const suggested = suggestion(e);
  const c = composites(e);
  const visible = SECTIONS.filter((s) => s.key !== "M" || e.sales === "yes");
  const complete = visible.filter((s) => { const p = sectionProgress(e, s); return p.done === p.total; }).length;
  const chosen = meta.recommendation;

  const choose = async (choice: Recommendation, why: string) => {
    dirty.current = true;
    if (!(await flush())) return;
    const res = await setRecommendation(candidate.id, choice, why);
    if (!res.ok) return fireToast({ type: "error", message: res.error });
    setMeta({ recommendation: res.evaluation.recommendation, overrideReason: res.evaluation.overrideReason, history: res.evaluation.history });
    setStage(res.stage);
    setPending(null);
    setReason("");
    fireToast({ type: "success", message: `Recommendation saved. Status: ${STAGE_LABEL[res.stage]}.` });
  };
  const pickRec = (r: Recommendation) => {
    if (suggested && r !== suggested) { setPending(r); setReason(""); }
    else void choose(r, "");
  };

  const changeStage = async (next: Stage) => {
    const res = await setCandidateStage(candidate.id, next);
    if (!res.ok) return fireToast({ type: "error", message: res.error });
    setStage(next);
    fireToast({ type: "success", message: `Status: ${STAGE_LABEL[next]}.` });
  };

  const link = async (sourceId: string) => {
    if (!(await confirmToast({ message: "Link this interview form?\n\nThe two records are merged into this one.", confirmLabel: "Link" }))) return;
    if (!(await flush())) return;
    const res = await linkInterviewForm(candidate.id, sourceId);
    if (!res.ok) return fireToast({ type: "error", message: res.error });
    fireToast({ type: "success", message: "Interview form linked." });
    router.refresh();
  };

  const regenerate = async () => {
    if (e.insights && !(await confirmToast({ message: "Regenerate the insights?\n\nYour edits to them are replaced.", confirmLabel: "Regenerate" }))) return;
    patch((prev) => ({ insights: heuristicInsights(prev, { ...context, now: new Date().toISOString() }) }));
  };

  const whatsApp = () => {
    const text = [
      `Candidate evaluation — ${candidate.name}${candidate.position ? ` (${candidate.position})` : ""}`,
      `Interview score: ${total.score ?? "not rated"}${total.score === null ? "" : "/100"}`,
      `Recommendation: ${chosen ?? suggested ?? "pending"}`,
      e.narrative.reason ?? "",
      "JMT Drive Solutions",
    ].filter(Boolean).join("\n");
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  };

  const itemRow = (s: Section, item: Item, i: number) => {
    const v = e.ratings[item.key];
    const no = s.kind === "gate" && e.gates[item.key] === "no";
    return (
      <li key={item.key} className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border p-3 transition-colors ${no ? "border-[#BDD0F3] bg-[#EDF4FC]" : "border-[#E1E6EB] hover:bg-[#F8FCFF]"}`}>
        <span className="grid place-items-center w-6 h-6 rounded-full bg-[#E8EEF4] text-[11.5px] font-bold">{i + 1}</span>
        <span className="flex-1 min-w-[160px] text-[13.5px] font-semibold text-ink-strong">
          {item.name} {item.critical && <span className={`${badge} ${badgeTone.red}`}>Critical</span>}
        </span>
        {s.kind === "gate" ? (
          <Choice label={item.name} value={e.gates[item.key] ?? ""} onChange={(x) => setKey("gates", item.key, x as "yes")}
            options={[["yes", "Yes", "#00617E"], ["no", "No", "#2A53B2"], ["na", "N-A"]]} />
        ) : (
          <>
            <Stars label={item.name} value={typeof v === "number" ? v : null} onChange={(x) => setKey("ratings", item.key, x)} />
            <button type="button" aria-pressed={v === "cs"} onClick={() => setKey("ratings", item.key, v === "cs" ? null : "cs")}
              className={`rounded-md border border-[#E1E6EB] px-2 h-7 text-[11.5px] font-bold uppercase ${v === "cs" ? "bg-[#314155] text-white" : "bg-white text-ink-soft"}`}>
              Can&apos;t say
            </button>
          </>
        )}
        {s.key === "F" && (
          <span className="inline-flex items-center gap-1 text-[11.5px] font-bold uppercase text-ink-subtle">
            Conf
            <button type="button" className={btnIcon} aria-label={`Lower confidence for ${item.name}`} onClick={() => setKey("confidence", item.key, Math.max(0, (e.confidence[item.key] ?? 0) - 1))}><Minus size={12} /></button>
            <span className="w-4 text-center text-ink-strong">{e.confidence[item.key] ?? "–"}</span>
            <button type="button" className={btnIcon} aria-label={`Raise confidence for ${item.name}`} onClick={() => setKey("confidence", item.key, Math.min(10, (e.confidence[item.key] ?? 0) + 1))}><Plus size={12} /></button>
          </span>
        )}
        {s.key === "I" && (
          <span className="inline-flex items-center gap-1.5 text-[11.5px] font-bold uppercase text-ink-subtle">
            Tested <Choice label={`${item.name} tested`} value={e.tested[item.key] ?? ""} onChange={(x) => setKey("tested", item.key, x as "yes")} options={[["yes", "Yes", "#00617E"], ["no", "No"]]} />
          </span>
        )}
        <Notes name={item.name} value={e.notes[item.key] ?? ""} onChange={(x) => setKey("notes", item.key, x)} />
      </li>
    );
  };

  const stat = (name: string, value: string) => (
    <div key={name} className="flex justify-between gap-3 text-[13px]"><span className="text-ink-muted">{name}</span><b className="text-ink-strong">{value}</b></div>
  );
  const out10 = (n: number | null) => (n === null ? "—" : `${show10(n)}/10`);
  const panel = (title: string, rows: [string, string][]) => (
    <div className="rounded-xl border border-[#E1E6EB] p-4 grid gap-1.5 content-start">
      <h3 className="text-[11px] uppercase tracking-[0.14em] font-bold text-ink-subtle">{title}</h3>
      {rows.map(([n, v]) => stat(n, v))}
    </div>
  );

  return (
    <div className="hr-print grid gap-4">
      <style>{`@media print{body *{visibility:hidden}.hr-print,.hr-print *{visibility:visible}.hr-print{position:absolute;left:0;top:0;width:100%}}`}</style>
      <div className={`${card} flex flex-wrap items-center gap-3 p-4`} style={{ backgroundImage: "linear-gradient(120deg, #F0F8FF 0%, #FFFFFF 45%, #F4FAFF 100%)" }}>
        <Link className={`${btnSecondary} print:hidden max-sm:w-full`} href="/hr/post-appointment/candidate-records"><ArrowLeft size={15} aria-hidden /> Back to Candidate Records</Link>
        <EmployeeAvatar name={candidate.name} url={null} />
        <div className="min-w-0 flex-1 basis-[160px]">
          <div className="font-bold text-ink-strong [overflow-wrap:anywhere]">{candidate.name}</div>
          <div className="text-[13px] text-ink-muted">{candidate.position || "Position not stated"}</div>
        </div>
        <span role="status" className={`text-[12.5px] print:hidden ${status === "error" ? "text-[#2A53B2]" : "text-ink-subtle"}`}>
          {status === "saved" ? <><Check size={13} className="inline" aria-hidden /> Saved</> : status === "error" ? <button type="button" className="underline" onClick={() => void flush()}>Not saved — retry</button> : "Saving…"}
        </span>
        <select aria-label="Status" className={`${field} !mt-0 !w-auto`} value={stage} onChange={(ev) => void changeStage(ev.target.value as Stage)}>
          {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
        </select>
        <Link className={`${btnSecondary} print:hidden`} href={`${preInterviewHref("interview-form")}?id=${candidate.id}` as never}>Interview form</Link>
        {candidate.formProgress === 0 && linkable.length > 0 && (
          <div className="w-full sm:w-[280px] print:hidden">
            <span className={label}>Can&apos;t find it? Link an interview form manually</span>
            <Select options={linkable} value="" onValueChange={(id) => void link(id)} searchable placeholder="- Select a filled form -" />
          </div>
        )}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
        <nav aria-label="Sections" className={`${card} p-3 lg:sticky lg:top-[calc(var(--app-header-h,0px)+16px)] lg:max-h-[calc(100dvh-var(--app-header-h,0px)-32px)] lg:overflow-y-auto print:hidden`}>
          <button type="button" className="w-full flex justify-between text-[11px] uppercase tracking-[0.14em] font-bold text-ink-subtle px-2 py-1" aria-expanded={rail} onClick={() => setRail(!rail)}>
            <span>{complete} / {visible.length} complete</span><span>{rail ? "Hide" : "Show"}</span>
          </button>
          {/* On a phone the sections are one sideways-scrolling row, so the checklist starts on the first screen. */}
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto max-lg:pt-1 lg:block">
          {rail && [...visible.map((s) => ({ id: s.key as string, title: s.title, ...sectionProgress(e, s) })), { id: "N", title: "Overall Score", done: total.score === null ? 0 : 1, total: 1 }].map((s) => (
            <button key={s.id} type="button" onClick={() => document.getElementById(`eval-${s.id}`)?.scrollIntoView({ behavior: "smooth" })}
              className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] text-ink-strong transition-colors hover:bg-[#EEF2F6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5982FF]/40 max-lg:shrink-0 max-lg:whitespace-nowrap max-lg:border max-lg:border-[#E1E6EB] max-lg:pr-3 lg:w-full">
              <span className={`grid place-items-center w-5 h-5 rounded-full text-[10.5px] font-bold shrink-0 ${s.done === s.total ? badgeTone.green : s.done ? badgeTone.amber : badgeTone.grey}`}>
                {s.done === s.total ? <Check size={11} /> : s.id}
              </span>
              <span className="flex-1 min-w-0">{s.title}</span>
              <span className="text-ink-subtle">{s.done}/{s.total}</span>
            </button>
          ))}
          </div>
        </nav>

        <div className="grid gap-4 min-w-0">
          {visible.map((s) => {
            const score = s.kind === "rating" ? sectionScore(e.ratings, s.key) : null;
            return (
              <section key={s.key} id={`eval-${s.key}`} className={`${card} p-5 max-md:p-4 grid gap-3 scroll-mt-[calc(var(--app-header-h,0px)+16px)]`}>
                <div>
                  <h2 className="text-[16px] font-bold text-ink-strong"><span className={`${badge} ${badgeTone.grey} mr-2`}>{s.key}</span>{s.title}</h2>
                  <p className="mt-1 text-[13px] text-ink-muted">{s.hint}</p>
                </div>
                {s.kind === "gate" && gate.failed.length > 0 && (
                  <div className={`rounded-lg px-3 py-2 text-[13px] ${gate.flagged ? "bg-[#E1EEFB] text-[#2A53B2]" : "bg-[#E9F3FF] text-[#006693]"}`}>
                    {gate.flagged ? `${gate.critical.length} critical concern(s) — flagged for review.` : gate.excepted ? "Critical concern(s) waived by the recorded exception." : `${gate.failed.length} non-critical concern(s) noted — no review flag.`}
                    <span className="flex gap-1.5 flex-wrap mt-1">{gate.failed.map((i) => <span key={i.key} className={`${badge} bg-white`}>{i.name}</span>)}</span>
                  </div>
                )}
                {s.kind === "toggle" ? (
                  <Choice label={s.title} value={e.sales} onChange={(x) => patch(() => ({ sales: x as "yes" }))} options={[["yes", "Yes", "#00617E"], ["no", "No"]]} />
                ) : (
                  <ul className="grid gap-2">{s.items.map((item, i) => itemRow(s, item, i))}</ul>
                )}
                {s.kind === "gate" && (
                  <div>
                    <Area text="Exceptions (waives a critical flag above)" value={e.exceptions} onChange={(x) => patch(() => ({ exceptions: x }))}
                      placeholder="If a critical 'No' is acceptable for this candidate, record why here — this clears the review flag…" />
                    <p className="mt-1 text-[12px] text-ink-subtle">A recorded exception overrides the strict pass/fail so the candidate isn&apos;t auto-flagged.</p>
                  </div>
                )}
                {s.kind === "rating" && (
                  <div className="flex items-center gap-3 rounded-xl bg-[#F5F8FC] p-3">
                    <Ring value={score} size={56} />
                    <span className="text-[11px] uppercase tracking-[0.14em] font-bold text-ink-subtle">Section score</span>
                    <span className={`${badge} ${badgeTone.blue} ml-auto`}>{score === null ? "–" : Math.round((score / 10) * s.weight! * 10) / 10} / {s.weight} pts</span>
                  </div>
                )}
              </section>
            );
          })}

          <section id="eval-N" className={`${card} p-5 grid gap-4 scroll-mt-[calc(var(--app-header-h,0px)+16px)]`}>
            <div className="flex items-center gap-4 flex-wrap">
              <Ring value={total.score === null ? null : total.score / 10} size={104} text={total.score === null ? "–" : `${total.score}`} />
              <div className="min-w-0">
                <h2 className="text-[16px] font-bold text-ink-strong">Overall interview score {total.score === null ? "" : `${total.score}/100`}</h2>
                <p className="text-[13px] text-ink-muted">Weighted across {total.rated} / {total.of} applicable sections. Composite scores below compute live from every rating.</p>
                <p className="text-[12px] text-ink-subtle">Scoring uses the default section weights.</p>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 sm:grid-cols-3">
              {c.tiles.map(([name, v]) => (
                <div key={name} className="rounded-xl border border-[#E1E6EB] p-3 flex items-center gap-3">
                  <Ring value={v} size={52} />
                  <div><div className="text-[13px] font-semibold text-ink-strong">{name}</div><div className="text-[11px] uppercase font-bold text-ink-subtle">{ratingWord(v)}</div></div>
                </div>
              ))}
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {panel("Character & Presence", [["Average", out10(c.character.average)], ["Strength", c.character.strength === null ? "—" : `${c.character.strength}%`], ["Weakness", c.character.weakness === null ? "—" : `${c.character.weakness}%`]])}
              {panel("Driver Composites", c.drivers.map(([n, v]) => [n, out10(v)]))}
              {panel("Technical Composites", c.technical.map(([n, v]) => [n, out10(v)]))}
              {panel("Customer-facing & Sales", [["Customer-facing", out10(c.customer)], ["Sales", e.sales === "yes" ? out10(c.sales) : "N/A"]])}
            </div>
          </section>

          <section className={`${card} p-5 grid gap-4`}>
            <div className="flex items-center gap-3 flex-wrap">
              <h2 className="text-[16px] font-bold text-ink-strong">Recommendation</h2>
              <span className={`${badge} ${badgeTone.amber}`}>Suggested: {suggested ?? "rate to see"}</span>
              <label className="ml-auto flex items-center gap-2 text-[13px] text-ink-muted">Interviewed By
                <select className={`${field} !mt-0 !w-auto`} value={e.interviewedBy} onChange={(ev) => patch(() => ({ interviewedBy: ev.target.value }))}>
                  {[...new Set([e.interviewedBy, ...interviewers])].filter(Boolean).map((n) => <option key={n}>{n}</option>)}
                </select>
              </label>
            </div>
            <div className="flex gap-2 flex-wrap">
              {RECOMMENDATIONS.map((r) => (
                <button key={r} type="button" aria-pressed={chosen === r} onClick={() => pickRec(r)}
                  className={`${btnSecondary} ${chosen === r ? "!text-white !border-transparent" : ""}`}
                  style={chosen === r ? { background: r === "Reject" ? "#2A53B2" : "#00617E" } : undefined}>
                  {r}{suggested === r && <span className={`${badge} ${badgeTone.grey}`}>Auto</span>}
                </button>
              ))}
            </div>
            {pending && (
              <div className="rounded-xl border border-[#E1E6EB] p-3 grid gap-2">
                <Area text={`Why ${pending} instead of the suggested ${suggested}?`} value={reason} onChange={setReason} />
                <div className="flex gap-2 justify-end">
                  <button type="button" className={btnSecondary} onClick={() => setPending(null)}>Cancel</button>
                  <button type="button" className={btnPrimary} style={{ background: HR_GRADIENT }} disabled={!reason.trim()} onClick={() => void choose(pending, reason)}>Save override</button>
                </div>
              </div>
            )}
            {meta.history.length > 0 && (
              <div>
                <h3 className="text-[11px] uppercase tracking-[0.14em] font-bold text-ink-subtle">Override history</h3>
                <ul className="mt-1 grid gap-1">
                  {[...meta.history].reverse().map((h, i) => (
                    <li key={i} className="text-[12.5px] text-ink-muted"><b className="text-ink-strong">{h.from} → {h.to}</b> · {fmtDateTime(h.at)} · {h.by}{h.reason ? ` — ${h.reason}` : ""}</li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex items-center gap-4 flex-wrap">
              <div><div className={label}>Your gut number</div><Stars label="Gut number" value={e.gut} onChange={(v) => patch(() => ({ gut: v }))} /></div>
              <div className="ml-auto rounded-xl bg-[#F5F8FC] p-3 text-center">
                <div className="text-[11px] uppercase tracking-[0.14em] font-bold text-ink-subtle">Computed weighted</div>
                <div className="text-[18px] font-bold text-ink-strong">{out10(total.score === null ? null : total.score / 10)}</div>
              </div>
            </div>
          </section>

          <section className={`${card} p-5 grid gap-4`}>
            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex-1 min-w-[200px]">
                <h2 className="text-[16px] font-bold text-ink-strong">AI Insights</h2>
                <p className="text-[13px] text-ink-muted">A structured read of the interview – generate, then refine any field.</p>
              </div>
              <span className={`${badge} ${badgeTone.grey}`}>Heuristic</span>
              <button type="button" className={`${btnSecondary} print:hidden`} onClick={() => void regenerate()}><RefreshCw size={15} aria-hidden /> {e.insights ? "Regenerate" : "Generate"}</button>
            </div>
            {e.insights && (
              <>
                <div className="grid gap-3 md:grid-cols-2">
                  {[...INSIGHT_TEXT_FIELDS, ...INSIGHT_LIST_FIELDS].map(([key, text]) => (
                    <Area key={key} text={text} dictate={false} rows={INSIGHT_LIST_FIELDS.some(([k]) => k === key) ? 4 : 2} value={e.insights?.[key] ?? ""} placeholder=""
                      onChange={(x) => patch((prev) => ({ insights: { ...prev.insights!, [key]: x } }))} />
                  ))}
                </div>
                <p className="text-[12px] text-ink-subtle">Generated {fmtDateTime(e.insights.generatedAt)}. Lists take one item per line.</p>
              </>
            )}
          </section>

          <section className={`${card} p-5 grid gap-3`}>
            <h2 className="text-[11px] uppercase tracking-[0.14em] font-bold text-ink-subtle">Narrative</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {NARRATIVE_FIELDS.map(([key, text]) => (
                <div key={key} className={key === "reason" ? "md:col-span-2" : undefined}>
                  <Area text={text} value={e.narrative[key] ?? ""} onChange={(x) => setKey("narrative", key, x)} />
                </div>
              ))}
            </div>
            <div className="flex gap-2 flex-wrap print:hidden">
              <button type="button" className={btnSecondary} onClick={() => window.print()}><Printer size={15} aria-hidden /> Print / Save PDF</button>
              <button type="button" className={btnPrimary} style={{ background: "#0083AA" }} onClick={whatsApp}><Share2 size={15} aria-hidden /> Share on WhatsApp</button>
            </div>
          </section>

          <Comparison evaluation={{ ...evaluation, ...e, ...meta }} management={management} />
        </div>
      </div>
    </div>
  );
}
