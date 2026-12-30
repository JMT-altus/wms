"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { DictateButton } from "@/components/ui/dictate-button";
import { fireToast } from "@/lib/toast";
import { saveExitForm } from "@/app/(app)/hr/self-actions/exit";
import { AFTER_MATRIX, MATRIX_ROWS, MATRIX_SCALE, QUESTIONS, type Question } from "@/lib/hr/self/exit-spec";
import { btnPrimary, btnSecondary, card, field, label as labelCls, td, th } from "../ui";

const GRADIENT = "linear-gradient(135deg, #5982FF, #2C4EE2)";
const PATH = "/hr/exit/exit-interview-handover";

export function ExitInterviewForm({
  employeeId,
  people,
  auto,
  initial,
}: {
  employeeId: string;
  people: ReadonlyArray<{ id: string; name: string }>;
  /** Values taken from the employee record; editable. */
  auto: { designation: string; manager_name: string };
  initial: Record<string, string>;
}) {
  const router = useRouter();
  const [values, setValues] = React.useState<Record<string, string>>({ ...auto, ...initial });
  const [busy, setBusy] = React.useState(false);
  const set = (k: string, v: string) => setValues((x) => ({ ...x, [k]: v }));
  const name = people.find((p) => p.id === employeeId)?.name ?? "";

  const save = async (submit: boolean) => {
    setBusy(true);
    try {
      const res = await saveExitForm("exit_interview", employeeId, values, submit);
      fireToast(res.ok ? { type: "success", message: submit ? "Submitted." : "Draft saved." } : { type: "error", message: res.error });
    } finally {
      setBusy(false);
    }
  };

  const textBox = (key: string, aria: string, placeholder: string) => (
    <div className="relative">
      <textarea aria-label={aria} rows={3} className={`${field} pr-10`} placeholder={placeholder} value={values[key] ?? ""} onChange={(e) => set(key, e.target.value)} />
      <div className="absolute right-2 bottom-3"><DictateButton getValue={() => values[key] ?? ""} setValue={(v) => set(key, v)} /></div>
    </div>
  );

  const heading = (n: number, text: string) => (
    <h3 className="flex gap-2.5 text-[14px] font-semibold text-ink-strong">
      <span className="grid place-items-center w-6 h-6 shrink-0 rounded-full text-[12px] font-bold text-white" style={{ background: GRADIENT }}>{n}</span>
      <span>{text}</span>
    </h3>
  );

  const question = (q: Question, n: number) => (
    <div key={q.key} className={`${card} grid gap-3 p-4 sm:p-5`}>
      {heading(n, q.text)}
      {q.options && (
        <div role="radiogroup" aria-label={q.text} className="flex flex-wrap gap-2">
          {q.options.map((o) => (
            <button key={o} type="button" role="radio" aria-checked={values[q.key] === o} onClick={() => set(q.key, values[q.key] === o ? "" : o)}
              className={`min-h-9 rounded-full border px-3.5 py-1.5 text-left text-[13.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#5982FF]/25 ${values[q.key] === o ? "border-transparent text-white shadow-[0_6px_14px_-8px_rgba(44,78,226,0.7)]" : "border-[#E1E6EB] bg-white text-ink-strong hover:border-[#CDD7E3] hover:bg-[#EEF2F6]"}`}
              style={values[q.key] === o ? { background: GRADIENT } : undefined}>
              {o}
            </button>
          ))}
        </div>
      )}
      {q.comment && textBox(`${q.key}_text`, q.text, q.placeholder ?? (q.options ? "Comments" : "Your Answer"))}
    </div>
  );

  const input = (key: string, text: string, type = "text") => (
    <label className="block">
      <span className={labelCls}>
        {text}
        {key in auto && values[key] === auto[key as keyof typeof auto] && values[key] ? <span className="ml-2 text-[10px] font-bold uppercase text-ink-subtle">Auto</span> : null}
      </span>
      <input type={type} className={field} value={values[key] ?? ""} onChange={(e) => set(key, e.target.value)} />
    </label>
  );

  return (
    <form onSubmit={(e) => e.preventDefault()} className="grid gap-4">
      <div className={`${card} grid gap-4 p-4 sm:p-5 md:grid-cols-2`}>
        <label className="block">
          <span className={labelCls}>Employee Name</span>
          <select className={field} value={employeeId} onChange={(e) => router.push(`${PATH}?employee=${e.target.value}&form=interview` as Route)}>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        {input("designation", "Designation")}
        {input("manager_name", "Manager Name")}
        {input("interview_date", "Date of Exit Interview", "date")}
      </div>

      {QUESTIONS.map((q, i) => question(q, i + 1))}

      <div className="pt-2">
        <h2 className="text-[13px] uppercase tracking-[0.14em] font-bold text-ink-subtle">About the Firm</h2>
        <p className="text-[13px] text-ink-muted">Rate each aspect on the 5-point scale, then add anything in your own words.</p>
      </div>
      <div className={`${card} grid grid-cols-[minmax(0,1fr)] gap-3 p-4 sm:p-5`}>
        {heading(QUESTIONS.length + 1, "Please rate the following experience areas (Poor to Excellent).")}
        <div className="table-scroll overflow-x-auto rounded-xl border border-[#E1E6EB]">
          <table className="w-full min-w-[560px]">
            <thead>
              <tr><th className={th}>Aspect</th>{MATRIX_SCALE.map((s) => <th key={s} className={`${th} text-center`}>{s}</th>)}</tr>
            </thead>
            <tbody>
              {MATRIX_ROWS.map((r) => (
                <tr key={r.key} className="transition-colors hover:bg-[#F8FCFF]">
                  <td className={`${td} font-semibold`}>{r.label}</td>
                  {MATRIX_SCALE.map((s) => (
                    <td key={s} className={`${td} text-center`}>
                      <input type="radio" name={r.key} aria-label={`${r.label}: ${s}`} checked={values[r.key] === s} onChange={() => set(r.key, s)} className="h-[18px] w-[18px] cursor-pointer" style={{ accentColor: "#2C4EE2" }} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {AFTER_MATRIX.map((q, i) => question(q, QUESTIONS.length + 2 + i))}

      <div className={`${card} grid gap-4 p-4 sm:p-5 md:grid-cols-2`}>
        <h2 className="md:col-span-2 text-[13px] uppercase tracking-[0.14em] font-bold text-ink-subtle">Sign-off</h2>
        {input("employee_sign", "Employee Signature (name)")}
        {input("employee_sign_date", "Date", "date")}
        {input("hr_sign", "HR Representative Signature (name)")}
        {input("hr_sign_date", "Date", "date")}
      </div>

      <div className={`${card} sticky bottom-3 z-10 flex flex-wrap items-center gap-2 p-3 !shadow-[0_14px_34px_-14px_rgba(26,55,72,0.45)] sm:gap-3`}>
        <button type="button" className={btnSecondary} onClick={() => router.push(PATH as Route)}>Back</button>
        <span className="min-w-0 flex-1 truncate text-[12.5px] text-ink-subtle max-sm:hidden">{name}</span>
        <span className="flex-1 sm:hidden" />
        <button type="button" className={btnSecondary} disabled={busy} onClick={() => void save(false)}>Save Draft</button>
        <button type="button" className={btnPrimary} style={{ background: GRADIENT }} disabled={busy} onClick={() => void save(true)}>Submit</button>
      </div>
    </form>
  );
}
