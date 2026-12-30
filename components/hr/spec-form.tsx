"use client";

import * as React from "react";
import { Check, Paperclip, Plus, Trash2 } from "lucide-react";
import type { FieldSpec, FormSpec, FormValues, SectionSpec } from "@/lib/hr/forms/types";
import { isVisible, missingIn, progressOf } from "@/lib/hr/forms/validate";
import { DictateButton } from "@/components/ui/dictate-button";
import { fireToast } from "@/lib/toast";
import { btnIcon, btnPrimary, btnSecondary, card, field as fieldCls, label as labelCls } from "./ui";
import { HR_GRADIENT } from "./ui";

export interface SpecFormFile {
  id: string;
  fileName: string;
  url: string | null;
}

export interface SpecFormProps {
  spec: FormSpec;
  initial: FormValues;
  /** `submit` false = save a draft. */
  onSave?: (values: FormValues, submit: boolean) => Promise<{ ok: true } | { ok: false; error: string }>;
  /** Upload one file; the returned id becomes the field's value. */
  onUpload?: (data: FormData) => Promise<{ ok: true; file: SpecFormFile } | { ok: false; error: string }>;
  files?: SpecFormFile[];
  readOnly?: boolean;
  submitLabel?: string;
  /** One section at a time with Back / Continue. */
  wizard?: boolean;
}

export function SpecForm({ spec, initial, onSave, onUpload, files: initialFiles = [], readOnly, submitLabel = "Submit", wizard }: SpecFormProps) {
  const [values, setValues] = React.useState<FormValues>(initial);
  const [files, setFiles] = React.useState(initialFiles);
  const [step, setStep] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  const progress = progressOf(spec, values);

  const save = async (submit: boolean) => {
    if (!onSave) return;
    if (submit) {
      const first = spec.sections.findIndex((s) => missingIn(s, values).length > 0);
      if (first >= 0) {
        if (wizard) setStep(first);
        fireToast({ type: "error", message: `${spec.sections[first]!.title}: ${missingIn(spec.sections[first]!, values).slice(0, 3).join(", ")} still needed.` });
        return;
      }
    }
    setBusy(true);
    try {
      const res = await onSave(values, submit);
      fireToast(res.ok ? { type: "success", message: submit ? "Submitted." : "Draft saved." } : { type: "error", message: res.error });
    } finally {
      setBusy(false);
    }
  };

  /** Continue keeps what was typed, without the "Draft saved" toast; a failure still has to be seen. */
  const keepDraft = async () => {
    if (!onSave) return;
    setBusy(true);
    try {
      const res = await onSave(values, false);
      if (!res.ok) fireToast({ type: "error", message: res.error });
    } finally {
      setBusy(false);
    }
  };

  const upload = async (key: string, file: File, set: (v: string) => void) => {
    if (!onUpload) return;
    const data = new FormData();
    data.set("field", key);
    data.set("file", file);
    setBusy(true);
    try {
      const res = await onUpload(data);
      if (!res.ok) return fireToast({ type: "error", message: res.error });
      setFiles((f) => [...f, res.file]);
      set(res.file.id);
    } finally {
      setBusy(false);
    }
  };

  const renderField = (f: FieldSpec, scope: Record<string, unknown>, set: (key: string, v: string) => void, id: string) => {
    if (!isVisible(f, scope)) return null;
    const value = f.compute ? f.compute(scope as Record<string, string>) : ((scope[f.key] as string | undefined) ?? "");
    const disabled = readOnly || Boolean(f.compute);
    const fid = `${id}-${f.key}`;
    const wide = f.wide || f.type === "textarea";
    let control: React.ReactNode;
    if (f.type === "textarea") {
      control = (
        <div className="relative">
          <textarea id={fid} rows={4} className={fieldCls} value={value} disabled={disabled} placeholder={f.placeholder} onChange={(e) => set(f.key, e.target.value)} />
          {!disabled && <div className="absolute right-2 bottom-3"><DictateButton getValue={() => value} setValue={(v) => set(f.key, v)} /></div>}
        </div>
      );
    } else if (f.type === "select") {
      control = (
        <select id={fid} className={fieldCls} value={value} disabled={disabled} onChange={(e) => set(f.key, e.target.value)}>
          <option value="">-- Select --</option>
          {(value && !f.options?.includes(value) ? [value, ...(f.options ?? [])] : (f.options ?? [])).map((o) => <option key={o}>{o}</option>)}
        </select>
      );
    } else if (f.type === "pills" || f.type === "yesno") {
      control = (
        <div id={fid} role="radiogroup" aria-label={f.label} className="mt-1 flex flex-wrap gap-2">
          {(f.type === "yesno" ? ["Yes", "No"] : (f.options ?? [])).map((o) => (
            <button key={o} type="button" role="radio" aria-checked={value === o} disabled={disabled} onClick={() => set(f.key, value === o ? "" : o)}
              className={`min-h-9 rounded-full border px-3.5 py-1.5 text-left text-[13.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#5982FF]/25 disabled:cursor-not-allowed ${value === o ? "border-transparent text-white shadow-[0_6px_14px_-8px_rgba(44,78,226,0.7)]" : "border-[#E1E6EB] bg-white text-ink-strong enabled:hover:border-[#CDD7E3] enabled:hover:bg-[#EEF2F6]"}`}
              style={value === o ? { background: HR_GRADIENT } : undefined}>
              {o}
            </button>
          ))}
        </div>
      );
    } else if (f.type === "file") {
      const current = files.find((x) => x.id === value);
      control = (
        <div className="mt-1 flex items-center gap-3 flex-wrap">
          {!readOnly && onUpload && (
            <label className={`${btnSecondary} cursor-pointer`}>
              <Paperclip size={15} aria-hidden /> {value ? "Replace file" : "Choose file"}
              <input id={fid} type="file" className="sr-only" disabled={busy} onChange={(e) => { const file = e.target.files?.[0]; if (file) void upload(f.key, file, (v) => set(f.key, v)); e.target.value = ""; }} />
            </label>
          )}
          {current ? (
            <a href={current.url ?? undefined} target="_blank" rel="noreferrer" className="min-w-0 text-[13px] font-semibold text-[#2441BA] underline-offset-2 hover:underline [overflow-wrap:anywhere]">{current.fileName}</a>
          ) : (
            <span className="text-[12.5px] text-ink-subtle">{value ? "File attached" : "No file"}</span>
          )}
          {value && !readOnly && <button type="button" className={btnIcon} aria-label={`Remove ${f.label}`} onClick={() => set(f.key, "")}><Trash2 size={14} /></button>}
        </div>
      );
    } else {
      control = (
        <input id={fid} className={fieldCls} value={value} disabled={disabled} placeholder={f.placeholder}
          type={f.type === "phone" ? "tel" : f.type} onChange={(e) => set(f.key, e.target.value)} />
      );
    }
    return (
      <div key={f.key} className={wide ? "md:col-span-2" : undefined}>
        <label htmlFor={fid} className={labelCls}>
          {f.label}
          {f.required && !readOnly && <span aria-hidden style={{ color: "#2D5FD7" }}> *</span>}
        </label>
        {control}
        {f.hint && <p className="mt-1 text-[12px] text-ink-subtle">{f.hint}</p>}
      </div>
    );
  };

  const renderSection = (s: SectionSpec, n: number) => {
    const rows = s.repeat ? ((values[s.repeat.key] as Record<string, string>[] | undefined) ?? []) : [];
    const shown = s.repeat ? [...rows, ...Array.from({ length: Math.max(0, (s.repeat.min ?? 0) - rows.length) }, () => ({}) as Record<string, string>)] : [];
    const setRows = (next: Record<string, string>[]) => setValues((v) => ({ ...v, [s.repeat!.key]: next }));
    return (
      <section key={s.id} id={`section-${s.id}`} className={`${card} scroll-mt-[calc(var(--app-header-h,0px)+16px)] p-6 max-md:p-4`}>
        <h2 className="flex items-center gap-2.5 text-[16px] font-bold text-ink-strong">
          <span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12.5px] font-bold text-white" style={{ background: HR_GRADIENT }}>{n}</span>
          {s.title}
        </h2>
        {s.hint && <p className="mt-1 text-[13px] text-ink-muted">{s.hint}</p>}
        {!s.repeat ? (
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {s.fields.map((f) => renderField(f, values, (k, v) => setValues((x) => ({ ...x, [k]: v })), s.id))}
          </div>
        ) : (
          <div className="mt-4 grid gap-4">
            {shown.map((row, i) => (
              <div key={i} className="rounded-xl border border-[#E1E6EB] bg-[#FAFDFF] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] uppercase tracking-[0.14em] font-bold text-ink-subtle">{s.repeat!.itemLabel} {i + 1}</span>
                  {!readOnly && i < rows.length && (
                    <button type="button" className={btnIcon} aria-label={`Remove ${s.repeat!.itemLabel} ${i + 1}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 size={14} /></button>
                  )}
                </div>
                <div className="mt-3 grid gap-4 md:grid-cols-2">
                  {s.fields.map((f) => renderField(f, row, (k, v) => { const next = [...shown]; next[i] = { ...next[i], [k]: v }; setRows(next); }, `${s.id}-${i}`))}
                </div>
              </div>
            ))}
            {!readOnly && shown.length < (s.repeat.max ?? 20) && (
              <button type="button" className={`${btnSecondary} justify-self-start`} onClick={() => setRows([...shown, {}])}><Plus size={15} aria-hidden /> {s.repeat.addLabel}</button>
            )}
          </div>
        )}
      </section>
    );
  };

  const last = step === spec.sections.length - 1;
  return (
    <form onSubmit={(e) => e.preventDefault()} className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[230px_minmax(0,1fr)]">
      <nav aria-label="Sections" className={`${card} p-3 lg:sticky lg:top-[calc(var(--app-header-h,0px)+16px)] lg:max-h-[calc(100dvh-var(--app-header-h,0px)-32px)] lg:overflow-y-auto print:hidden`}>
        <div className="flex items-baseline justify-between px-2 pb-2 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-subtle"><span>Progress</span><span className="text-[13px] tracking-normal text-[#2441BA]">{progress}%</span></div>
        <div className="mx-2 mb-2 h-1.5 overflow-hidden rounded-full bg-[#E8EEF4]" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Form completion"><div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${progress}%`, background: HR_GRADIENT }} /></div>
        {/* On a phone the section list is one sideways-scrolling row instead of a tall block above the form. */}
        <div className="no-scrollbar flex gap-1.5 overflow-x-auto max-lg:pt-1 lg:block">
        {spec.sections.map((s, i) => {
          const done = missingIn(s, values).length === 0 && progress > 0;
          return (
            <button key={s.id} type="button" aria-current={wizard && i === step ? "step" : undefined}
              onClick={() => (wizard ? setStep(i) : document.getElementById(`section-${s.id}`)?.scrollIntoView({ behavior: "smooth" }))}
              className={`flex items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] text-ink-strong transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#5982FF]/40 max-lg:shrink-0 max-lg:whitespace-nowrap max-lg:border max-lg:border-[#E1E6EB] max-lg:pr-3 lg:w-full ${wizard && i === step ? "bg-[#E3F1FF] font-semibold max-lg:border-[#B1C8FF]" : "hover:bg-[#EEF2F6]"}`}>
              <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10.5px] font-bold ${done ? "bg-[#E1F0FF] text-[#00617E]" : "bg-[#E8EEF4] text-ink-soft"}`}>{done ? <Check size={12} aria-hidden /> : i + 1}</span>
              <span className="min-w-0">{s.title}</span>
            </button>
          );
        })}
        </div>
      </nav>
      <div className="grid gap-4 min-w-0">
        {wizard ? renderSection(spec.sections[step]!, step + 1) : spec.sections.map((s, i) => renderSection(s, i + 1))}
        {(wizard || !readOnly) && (
          <div className={`${card} sticky bottom-3 z-10 flex flex-wrap items-center gap-2 p-3 !shadow-[0_14px_34px_-14px_rgba(26,55,72,0.45)] sm:gap-3 print:hidden`}>
            {wizard && <button type="button" className={btnSecondary} disabled={step === 0} onClick={() => setStep(step - 1)}>Back</button>}
            {wizard && <span className="text-[12.5px] text-ink-subtle max-sm:hidden">Step {step + 1} of {spec.sections.length}</span>}
            <span className="flex-1" />
            {!readOnly && onSave && <button type="button" className={btnSecondary} disabled={busy} onClick={() => void save(false)}>Save Draft</button>}
            {wizard && !last && <button type="button" className={btnPrimary} style={{ background: HR_GRADIENT }} disabled={busy} onClick={() => { if (!readOnly) void keepDraft(); setStep(step + 1); }}>Continue</button>}
            {!readOnly && onSave && (!wizard || last) && <button type="button" className={btnPrimary} style={{ background: HR_GRADIENT }} disabled={busy} onClick={() => void save(true)}>{submitLabel}</button>}
          </div>
        )}
      </div>
    </form>
  );
}
