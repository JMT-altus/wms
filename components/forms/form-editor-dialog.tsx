"use client";

import { useState, useTransition } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Pencil, Plus, Trash2, ArrowUp, ArrowDown, RotateCcw } from "lucide-react";
import { fireToast } from "@/lib/toast";
import { saveFormConfig, resetFormConfig } from "@/app/(app)/forms/actions";
import { FIELD_TYPE_LABELS, OPTION_FIELD_TYPES, type FormFieldDef, type FormFieldType } from "@/lib/forms/field-types";
import { confirmToast } from "@/lib/confirm";

const TYPES = Object.keys(FIELD_TYPE_LABELS) as FormFieldType[];

/**
 * Admin form editor. Add / relabel / reorder / remove fields, toggle required,
 * and edit dropdown options — for any form (module request, module admin, or
 * an incentive form). Saving stores an override; Reset restores the default.
 */
export function FormEditorDialog({
  formKey,
  formName,
  fields,
  look,
  triggerLabel = "Edit form",
}: {
  formKey: string;
  formName: string;
  fields: FormFieldDef[];
  /** "wms": the approved WMS look (Reimbursements). Omitted: the original look the other forms keep. */
  look?: "wms";
  /** The trigger's text — Reimbursements names which form each button edits. */
  triggerLabel?: string;
}) {
  const wms = look === "wms";
  const [open, setOpen] = useState(false);
  const [list, setList] = useState<FormFieldDef[]>(fields);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function reseed() { setList(fields); setError(null); }

  function update(i: number, patch: Partial<FormFieldDef>) {
    setList((prev) => prev.map((f, idx) => (idx === i ? { ...f, ...patch } : f)));
  }
  function move(i: number, dir: -1 | 1) {
    setList((prev) => {
      const next = [...prev];
      const j = i + dir;
      if (j < 0 || j >= next.length) return prev;
      [next[i], next[j]] = [next[j]!, next[i]!];
      return next;
    });
  }
  function remove(i: number) { setList((prev) => prev.filter((_, idx) => idx !== i)); }
  function add() {
    setList((prev) => [
      ...prev,
      { key: `field_${prev.length + 1}`, label: "New field", type: "text" },
    ]);
  }

  function save() {
    setError(null);
    // Clean options strings before sending.
    const clean = list.map((f) => ({
      ...f,
      options: f.options?.map((o) => o.trim()).filter(Boolean),
    }));
    start(async () => {
      const res = await saveFormConfig({ formKey, fields: clean });
      if (!res.ok) { setError(res.error); return; }
      fireToast({ message: "Form saved." });
      setOpen(false);
    });
  }
  async function reset() {
    if (!(await confirmToast({ message: "Reset this form to its built-in default? Your customisations will be removed.", confirmLabel: "Reset", danger: true }))) return;
    start(async () => {
      const res = await resetFormConfig({ formKey });
      if (!res.ok) { setError(res.error); return; }
      fireToast({ message: "Form reset to default." });
      setOpen(false);
    });
  }

  const lbl = wms ? "block text-[11.5px] font-semibold text-[#5B6B85] mb-1" : "block text-[11px] font-bold uppercase tracking-wide text-ink-muted mb-1";
  const inp = wms
    ? "w-full rounded-lg border border-[#D6DEEB] bg-white px-2.5 py-1.5 text-[13px] text-[#0B1F44] outline-none focus:border-[#0A6CFF] focus:ring-[3px] focus:ring-[#0A6CFF]/15"
    : "w-full rounded-md border border-hairline px-2.5 py-1.5 text-[13px] outline-none focus:border-altus-red/60 bg-white";

  return (
    <Dialog.Root open={open} onOpenChange={(o) => { setOpen(o); if (o) reseed(); }}>
      <Dialog.Trigger asChild>
        {wms ? (
          <button className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE4F0] bg-white px-3.5 text-[13px] font-semibold text-[#0B1F44] transition-colors hover:bg-[#F5F8FC] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#0A6CFF]/20">
            <Pencil size={13} /> {triggerLabel}
          </button>
        ) : (
          <button className="inline-flex items-center gap-1.5 rounded-full border border-hairline px-3.5 py-2 text-[13.5px] font-bold text-ink-soft hover:text-ink-strong transition-colors">
            <Pencil size={14} /> {triggerLabel}
          </button>
        )}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 bg-black/30 z-[90]" />
        <Dialog.Content
          className={
            wms
              ? "fixed left-1/2 top-1/2 z-[100] w-[calc(100vw-32px)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-[#DCE4F0] bg-white p-5 shadow-[0_18px_40px_-16px_rgba(11,31,68,0.3)] max-h-[calc(100dvh-32px)]"
              : "fixed left-1/2 top-1/2 z-[100] -translate-x-1/2 -translate-y-1/2 w-full max-w-2xl rounded-xl bg-white border border-[#E2E8F0] p-6 shadow-lg max-h-[calc(100dvh-32px)] overflow-y-auto"
          }
        >
          <Dialog.Title className={wms ? "mb-0.5 text-[17px] font-semibold text-[#0B1F44]" : "font-serif text-xl text-[#0F172A] mb-1"}>Edit form — {formName}</Dialog.Title>
          <Dialog.Description className={wms ? "mb-4 text-[13px] text-[#5B6B85]" : "text-[14px] text-[#64748B] mb-4"}>
            Add, reorder, rename or remove fields. For dropdowns, put one option per line.
          </Dialog.Description>

          <div className="space-y-3">
            {list.map((f, i) => (
              <div key={i} className={wms ? "rounded-lg border border-[#E2E8F0] bg-[#F8FAFD] p-3" : "rounded-xl border border-hairline p-3 bg-black/[0.015]"}>
                <div className="grid grid-cols-12 gap-2 items-end">
                  <div className="col-span-4">
                    <span className={lbl}>Label</span>
                    <input value={f.label} onChange={(e) => update(i, { label: e.target.value })} className={inp} />
                  </div>
                  <div className="col-span-3">
                    <span className={lbl}>Key</span>
                    <input value={f.key} onChange={(e) => update(i, { key: e.target.value.replace(/[^a-z0-9_]/gi, "_") })} className={inp} />
                  </div>
                  <div className="col-span-3">
                    <span className={lbl}>Type</span>
                    <select value={f.type} onChange={(e) => update(i, { type: e.target.value as FormFieldType })} className={inp}>
                      {TYPES.map((t) => <option key={t} value={t}>{FIELD_TYPE_LABELS[t]}</option>)}
                    </select>
                  </div>
                  <div className="col-span-2 flex items-center gap-1 pb-1.5">
                    <label className="inline-flex items-center gap-1 text-[12px] font-bold text-ink-soft">
                      <input type="checkbox" checked={!!f.required} onChange={(e) => update(i, { required: e.target.checked })} />
                      Req
                    </label>
                  </div>
                </div>
                {OPTION_FIELD_TYPES.includes(f.type) && (
                  <div className="mt-2">
                    <span className={lbl}>{f.type === "buttons" ? "Button options (one per line)" : "Options (one per line)"}</span>
                    <textarea
                      value={(f.options ?? []).join("\n")}
                      onChange={(e) => update(i, { options: e.target.value.split("\n") })}
                      rows={3}
                      className={inp}
                    />
                  </div>
                )}
                <div className="mt-2 flex items-center gap-1.5">
                  <button type="button" onClick={() => move(i, -1)} className="rounded-md p-1.5 text-ink-soft hover:bg-surface-soft"><ArrowUp size={14} /></button>
                  <button type="button" onClick={() => move(i, 1)} className="rounded-md p-1.5 text-ink-soft hover:bg-surface-soft"><ArrowDown size={14} /></button>
                  <button type="button" onClick={() => remove(i)} className="ml-auto inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-[12px] font-bold text-[#0751BE] hover:bg-[#EFF6FF]"><Trash2 size={13} /> Remove</button>
                </div>
              </div>
            ))}
          </div>

          <button type="button" onClick={add} className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-dashed border-hairline px-4 py-2 text-[13px] font-bold text-ink-soft hover:text-ink-strong">
            <Plus size={14} /> Add field
          </button>

          {error && <div role="alert" className="mt-3 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-[14px] text-[#0751BE]">{error}</div>}

          {wms ? (
            <div className="-mx-5 mt-4 flex items-center gap-2 border-t border-[#E6ECF5] px-5 pt-3.5">
              <button type="button" onClick={save} disabled={pending}
                className="h-9 rounded-lg bg-[#0A6CFF] px-4 text-[13px] font-semibold text-white shadow-[0_1px_2px_rgba(10,108,255,0.25)] hover:bg-[#0058D6] disabled:opacity-50">
                {pending ? "Saving…" : "Save form"}
              </button>
              <button type="button" onClick={reset} disabled={pending}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DCE4F0] bg-white px-3.5 text-[13px] font-semibold text-[#334155] hover:bg-[#F5F8FC]">
                <RotateCcw size={13} /> Reset to default
              </button>
              <Dialog.Close asChild>
                <button type="button" className="ml-auto h-9 rounded-lg px-3.5 text-[13px] font-semibold text-[#5B6B85] hover:bg-[#F5F8FC]" disabled={pending}>Cancel</button>
              </Dialog.Close>
            </div>
          ) : (
            <div className="mt-5 flex items-center gap-2">
              <button type="button" onClick={save} disabled={pending}
                className="rounded-md py-2.5 px-5 text-[14px] font-bold text-white disabled:opacity-50"
                style={{ background: "linear-gradient(135deg, #0A6CFF, #0751BE)" }}>
                {pending ? "Saving…" : "Save form"}
              </button>
              <button type="button" onClick={reset} disabled={pending}
                className="inline-flex items-center gap-1.5 rounded-md border border-hairline py-2.5 px-4 text-[14px] font-bold text-ink-soft">
                <RotateCcw size={14} /> Reset to default
              </button>
              <Dialog.Close asChild>
                <button type="button" className="ml-auto px-4 py-2.5 text-[14px] font-medium text-[#64748B]" disabled={pending}>Cancel</button>
              </Dialog.Close>
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
