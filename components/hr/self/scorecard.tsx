"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { Lock, X } from "lucide-react";
import { fireToast } from "@/lib/toast";
import { confirmToast } from "@/lib/confirm";
import { saveAppraisal } from "@/app/(app)/hr/self-actions/appraisal";
import { DIMENSIONS, RATERS, dimensionPercent, kpiPercent, overallScore, ratingBand, type DimensionKey, type Rater, type Scores } from "@/lib/hr/self/scoring";
import { badge, badgeTone, btnIcon, btnPrimary, btnSecondary, card, field, label as labelCls, td, th } from "../ui";

const GRADIENT = "linear-gradient(135deg, #5982FF, #2C4EE2)";
const RATER_LABEL: Record<Rater, string> = { self: "Self", manager: "Manager", management: "Management (final)" };

export function Scorecard({
  employeeId,
  name,
  detail,
  year,
  quarter,
  initial,
  kpi,
  kpis,
  finalized,
}: {
  employeeId: string;
  name: string;
  detail: string;
  year: number;
  quarter: number;
  initial: Scores;
  kpi: number;
  kpis: ReadonlyArray<{ id: string; title: string; target: number; weight: number; actual: number | null }>;
  finalized: boolean;
}) {
  const router = useRouter();
  const [scores, setScores] = React.useState<Scores>(initial);
  const [open, setOpen] = React.useState<DimensionKey | null>(null);
  const [busy, setBusy] = React.useState(false);
  const total = overallScore(scores, kpi);
  const band = ratingBand(total);
  const dim = DIMENSIONS.find((d) => d.key === open);

  const setScore = (key: DimensionKey, rater: Rater, raw: string) =>
    setScores((s) => ({ ...s, [key]: { ...s[key], [rater]: raw === "" ? undefined : Math.min(100, Math.max(0, Number(raw))) } }));

  const run = async (action: "save" | "finalize" | "reopen") => {
    if (action === "finalize" && !(await confirmToast({ message: `Finalize the Q${quarter} ${year} appraisal for ${name}?\n\nThe scores are locked until it is reopened.`, confirmLabel: "Finalize" }))) return;
    setBusy(true);
    try {
      const res = await saveAppraisal({ employeeId, year, quarter, action, scores });
      const done = { save: "Scorecard saved.", finalize: "Appraisal finalized.", reopen: "Appraisal reopened." }[action];
      fireToast(res.ok ? { type: "success", message: done } : { type: "error", message: res.error });
      if (res.ok) router.refresh();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
      <div className={`${card} flex flex-wrap items-center gap-4 p-4 sm:p-5`} style={{ backgroundImage: "linear-gradient(120deg, #F0F8FF 0%, #FFFFFF 45%, #F4FAFF 100%)" }}>
        <div role="img" aria-label={`Score ${total} out of 100`} className="grid place-items-center w-24 h-24 rounded-full shrink-0" style={{ background: `conic-gradient(#3B64FF ${total}%, #E8EEF4 0)` }}>
          <div className="grid place-items-center w-20 h-20 rounded-full bg-white text-center">
            <span className="text-[18px] font-bold text-ink-strong">{total.toFixed(1)}<span className="block text-[11px] font-semibold text-ink-subtle">/ 100</span></span>
          </div>
        </div>
        <div className="min-w-0 flex-1 basis-[200px]">
          <div className="text-[18px] font-bold text-ink-strong [overflow-wrap:anywhere]">{name}</div>
          <div className="text-[13px] text-ink-muted">{detail}</div>
          <div className="mt-2 flex gap-2 flex-wrap">
            <span className={`${badge} ${badgeTone[band.tone]}`}>{band.label} · {total.toFixed(1)}/100</span>
            <span className={`${badge} ${badgeTone.blue}`}>Incentive {kpi.toFixed(1)}%</span>
            <span className={`${badge} ${finalized ? badgeTone.green : badgeTone.amber}`}>{finalized ? "Finalized" : "In Progress"}</span>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
          <Link href={`/hr/records/${employeeId}` as Route} className={btnSecondary}>Dossier</Link>
          {finalized ? (
            <button type="button" className={btnSecondary} disabled={busy} onClick={() => void run("reopen")}><Lock size={15} aria-hidden /> Reopen</button>
          ) : (
            <>
              <button type="button" className={btnSecondary} disabled={busy} onClick={() => void run("save")}>Save</button>
              <button type="button" className={btnPrimary} style={{ background: GRADIENT }} disabled={busy} onClick={() => void run("finalize")}>Finalize</button>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 min-[400px]:grid-cols-2 md:grid-cols-4">
        {DIMENSIONS.map((d) => {
          const p = dimensionPercent(d.key, scores, kpi);
          return (
            <button key={d.key} type="button" aria-expanded={open === d.key} onClick={() => setOpen(open === d.key ? null : d.key)}
              className={`${card} p-4 text-left transition-[transform,box-shadow,border-color] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#5982FF]/25 ${open === d.key ? "!border-[#2C4EE2] shadow-[0_0_0_1px_#A21CAF]" : "hover:-translate-y-0.5 hover:border-[#CDD7E3]"}`}>
              <div className="text-[13px] font-semibold text-ink-strong">{d.label}</div>
              <div className="mt-1 text-[22px] font-bold tabular-nums text-ink-strong">{p}%</div>
              <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-[#E8EEF4]"><div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(0, Math.min(100, p))}%`, background: p >= 80 ? "#009CC8" : p >= 50 ? GRADIENT : "#5D8DF8" }} /></div>
              <div className="mt-2 flex justify-between text-[11px] font-bold uppercase tracking-[0.1em] text-ink-subtle">
                <span>WT {d.weight}</span><span>{((p * d.weight) / 100).toFixed(1)} pts</span>
              </div>
            </button>
          );
        })}
      </div>

      {dim && (
        <section className={`${card} grid grid-cols-[minmax(0,1fr)] gap-3 border-l-4 !border-l-[#3B64FF] p-4 sm:p-5`}>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-[15px] font-bold text-ink-strong">{dim.label}</h2>
              <p className="text-[13px] text-ink-muted">Weight {dim.weight} · Effective {((dimensionPercent(dim.key, scores, kpi) * dim.weight) / 100).toFixed(1)} pts</p>
            </div>
            <button type="button" className={btnIcon} aria-label="Close" onClick={() => setOpen(null)}><X size={14} /></button>
          </div>
          {dim.key === "kpi" ? (
            <>
              {kpis.length === 0 ? (
                <p className="text-[13.5px] text-ink-muted">No KPI targets are assigned for this quarter, so the KPI (incentive) dimension computes to 0.</p>
              ) : (
                <div className="table-scroll overflow-x-auto rounded-xl border border-[#E1E6EB]">
                  <table className="w-full min-w-[520px]">
                    <thead><tr><th className={th}>KPI</th><th className={th}>Target</th><th className={th}>Actual</th><th className={th}>Weight</th><th className={th}>Achieved</th></tr></thead>
                    <tbody>
                      {kpis.map((k) => (
                        <tr key={k.id}><td className={td}>{k.title}</td><td className={td}>{k.target}</td><td className={td}>{k.actual ?? "-"}</td><td className={td}>{k.weight}</td><td className={td}>{kpiPercent(k)}%</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <Link href={`/hr/kpi?employee=${employeeId}&year=${year}&quarter=${quarter}` as Route} className={`${btnSecondary} justify-self-start`}>Manage KPIs</Link>
            </>
          ) : (
            <div className="grid gap-3 sm:grid-cols-3">
              {RATERS.map((r) => (
                <label key={r} className="block">
                  <span className={labelCls}>{RATER_LABEL[r]} %</span>
                  <input type="number" min={0} max={100} className={field} disabled={finalized} value={scores[dim.key]?.[r] ?? ""} onChange={(e) => setScore(dim.key, r, e.target.value)} />
                </label>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
