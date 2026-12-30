"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { fireToast } from "@/lib/toast";
import { confirmToast } from "@/lib/confirm";
import { CenterDialog } from "@/components/ui/center-dialog";
import { kpiAttainment, kpiPercent } from "@/lib/hr/self/scoring";
import { btnIcon, btnPrimary, btnSecondary, card, field, label as labelCls, td, th } from "@/components/hr/ui";
import { deleteKpi, saveKpi } from "../self-actions/kpi";

const GRADIENT = "linear-gradient(135deg, #5982FF, #2C4EE2)";
interface Kpi { id: string; title: string; target: number; weight: number; actual: number | null }
type Draft = { id?: string; title: string; target: string; weight: string; actual: string };
const EMPTY: Draft = { title: "", target: "", weight: "", actual: "" };

export function KpiBoard({ employeeId, year, quarter, kpis }: { employeeId: string; year: number; quarter: number; kpis: Kpi[] }) {
  const router = useRouter();
  const [draft, setDraft] = React.useState<Draft | null>(null);
  const [busy, setBusy] = React.useState(false);
  const weight = kpis.reduce((s, k) => s + k.weight, 0);

  const done = (res: { ok: true } | { ok: false; error: string }, message: string) => {
    fireToast(res.ok ? { type: "success", message } : { type: "error", message: res.error });
    if (res.ok) {
      setDraft(null);
      router.refresh();
    }
  };

  const submit = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      done(
        await saveKpi({ id: draft.id, employeeId, year, quarter, title: draft.title, target: Number(draft.target), weight: Number(draft.weight), actual: draft.actual === "" ? null : Number(draft.actual) }),
        "KPI saved.",
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async (k: Kpi) => {
    if (!(await confirmToast({ message: `Delete the KPI "${k.title}"?`, confirmLabel: "Delete", danger: true }))) return;
    setBusy(true);
    try {
      done(await deleteKpi(k.id), "KPI deleted.");
    } finally {
      setBusy(false);
    }
  };

  const input = (key: keyof Omit<Draft, "id">, text: string, type = "number") => (
    <label className="block">
      <span className={labelCls}>{text}</span>
      <input className={field} type={type} min={0} step="any" value={draft?.[key] ?? ""} onChange={(e) => setDraft((d) => ({ ...d!, [key]: e.target.value }))} />
    </label>
  );

  return (
    <section className={`${card} overflow-hidden`}>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-4 sm:p-5">
        <dl className="flex flex-wrap gap-x-6 gap-y-2">
          {([["KPIs", String(kpis.length), "#2441BA"], ["Total weight", String(weight), "#0055A1"], ["Weighted achievement", `${kpiAttainment(kpis)}%`, "#00617E"]] as const).map(([k, v, colour]) => (
            <div key={k}>
              <dt className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-subtle">{k}</dt>
              <dd className="text-[22px] font-bold leading-tight tabular-nums" style={{ color: colour }}>{v}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap gap-2 max-sm:w-full max-sm:[&>*]:flex-1">
          <Link href={`/hr/appraisal-letters/appraisal?employee=${employeeId}&year=${year}&quarter=${quarter}` as Route} className={btnSecondary}>Open appraisal</Link>
          <button type="button" className={btnPrimary} style={{ background: GRADIENT }} onClick={() => setDraft(EMPTY)}><Plus size={15} aria-hidden /> Assign KPI</button>
        </div>
      </div>
      {kpis.length === 0 ? (
        <p className="border-t border-[#E1E6EB] px-4 py-10 text-center text-[13.5px] text-ink-muted">No KPIs assigned for Q{quarter} {year}.</p>
      ) : (
        <div className="table-scroll overflow-x-auto border-t border-[#E1E6EB]">
          <table className="w-full min-w-[620px]">
            <thead><tr><th className={`${th} !rounded-none`}>KPI</th><th className={th}>Target</th><th className={th}>Actual</th><th className={th}>Weight</th><th className={th}>Achieved</th><th className={`${th} !rounded-none`}>Actions</th></tr></thead>
            <tbody>
              {kpis.map((k) => (
                <tr key={k.id} className="transition-colors hover:bg-[#F8FCFF]">
                  <td className={`${td} font-semibold`}>{k.title}</td>
                  <td className={`${td} tabular-nums`}>{k.target}</td>
                  <td className={`${td} tabular-nums`}>{k.actual ?? "-"}</td>
                  <td className={`${td} tabular-nums`}>{k.weight}</td>
                  <td className={td}>
                    <span className="flex items-center gap-2">
                      <span className="h-1.5 w-20 overflow-hidden rounded-full bg-[#E8EEF4]"><span className="block h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, kpiPercent(k)))}%`, background: kpiPercent(k) >= 80 ? "#009CC8" : kpiPercent(k) >= 50 ? "#0CB0FB" : "#5D8DF8" }} /></span>
                      <span className="tabular-nums font-semibold">{kpiPercent(k)}%</span>
                    </span>
                  </td>
                  <td className={td}>
                    <div className="flex gap-2">
                      <button type="button" className={btnIcon} aria-label={`Edit ${k.title}`} onClick={() => setDraft({ id: k.id, title: k.title, target: String(k.target), weight: String(k.weight), actual: k.actual === null ? "" : String(k.actual) })}><Pencil size={14} /></button>
                      <button type="button" className={`${btnIcon} hover:!border-[#BDD0F3] hover:!bg-[#E1EEFB] hover:!text-[#2A53B2]`} aria-label={`Delete ${k.title}`} disabled={busy} onClick={() => void remove(k)}><Trash2 size={14} /></button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <CenterDialog
        open={draft !== null}
        title={draft?.id ? "Edit KPI" : "Assign KPI"}
        subtitle={`Q${quarter} ${year}. Achievement is actual against target, capped at 100%.`}
        onClose={() => setDraft(null)}
        accentBar={GRADIENT}
        footer={
          <>
            <button type="button" className={btnSecondary} onClick={() => setDraft(null)}>Cancel</button>
            <button type="button" className={btnPrimary} style={{ background: GRADIENT }} disabled={busy || !draft?.title.trim() || !draft.target || !draft.weight} onClick={() => void submit()}>Save</button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">{input("title", "KPI", "text")}</div>
          {input("target", "Target")}
          {input("weight", "Weight (1-100)")}
          {input("actual", "Actual (leave blank until known)")}
        </div>
      </CenterDialog>
    </section>
  );
}
