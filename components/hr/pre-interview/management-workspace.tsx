"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Mic, Paperclip, Square, Trash2 } from "lucide-react";
import { RATING_SECTIONS, RECOMMENDATIONS, type Management } from "@/lib/hr/candidates/evaluation";
import { deleteAssessmentFile, saveManagement } from "@/app/(app)/hr/pre-interview/actions";
import { DictateButton } from "@/components/ui/dictate-button";
import { confirmToast } from "@/lib/confirm";
import { fireToast } from "@/lib/toast";
import { fmtDateTime } from "@/lib/dates";
import { HR_GRADIENT } from "@/components/hr/ui";
import { btnIcon, btnPrimary, btnSecondary, card, field, label } from "../ui";
import { Stars } from "./widgets";
import { postFile } from "./upload-file";

export interface Attachment { id: string; fileName: string; field: string; url: string | null }
const RECORD_LIMIT_MS = 20 * 60_000;

export function ManagementWorkspace({ candidateId, initial, attachments }: { candidateId: string; initial: Management; attachments: Attachment[] }) {
  const router = useRouter();
  const [m, setM] = React.useState(initial);
  const [dirty, setDirty] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [recording, setRecording] = React.useState(false);
  const recorder = React.useRef<MediaRecorder | null>(null);
  const patch = (p: Partial<Management>) => { setM((prev) => ({ ...prev, ...p })); setDirty(true); };

  React.useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  React.useEffect(() => () => { if (recorder.current?.state === "recording") recorder.current.stop(); }, []);

  const save = async () => {
    setBusy(true);
    const res = await saveManagement(candidateId, { ratings: m.ratings, recommendation: m.recommendation, reason: m.reason, notes: m.notes });
    setBusy(false);
    if (!res.ok) return fireToast({ type: "error", message: res.error });
    setDirty(false);
    fireToast({ type: "success", message: "Assessment saved." });
    router.refresh();
  };

  const upload = async (file: File) => {
    const data = new FormData();
    data.set("file", file);
    setBusy(true);
    const res = await postFile(`/hr/pre-interview/upload?id=${candidateId}&kind=assessment`, data);
    setBusy(false);
    if (!res.ok) return fireToast({ type: "error", message: res.error });
    fireToast({ type: "success", message: "Attached." });
    router.refresh();
  };

  const record = async () => {
    if (recording) return recorder.current?.stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream, { audioBitsPerSecond: 24_000 });
      const chunks: Blob[] = [];
      const timer = setTimeout(() => rec.state === "recording" && rec.stop(), RECORD_LIMIT_MS);
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = () => {
        clearTimeout(timer);
        stream.getTracks().forEach((t) => t.stop());
        setRecording(false);
        const type = rec.mimeType.split(";")[0] || "audio/webm";
        void upload(new File(chunks, `recording-${Date.now()}.${type === "audio/mp4" ? "m4a" : type.split("/")[1]}`, { type }));
      };
      rec.start();
      recorder.current = rec;
      setRecording(true);
    } catch {
      fireToast({ type: "error", message: "The microphone is not available. Check the browser permission." });
    }
  };

  const remove = async (a: Attachment) => {
    if (!(await confirmToast({ message: `Delete ${a.fileName}?`, confirmLabel: "Delete", danger: true }))) return;
    const res = await deleteAssessmentFile(candidateId, a.id);
    fireToast(res.ok ? { type: "success", message: "Deleted." } : { type: "error", message: res.error });
    router.refresh();
  };

  const text = (key: "notes" | "reason", title: string, rows: number) => (
    <div>
      <div className="flex items-center justify-between">
        <label htmlFor={`mgmt-${key}`} className={label}>{title}</label>
        <DictateButton getValue={() => m[key]} setValue={(v) => patch({ [key]: v })} size={13} />
      </div>
      <textarea id={`mgmt-${key}`} rows={rows} className={field} value={m[key]} onChange={(e) => patch({ [key]: e.target.value })} />
    </div>
  );

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
      <div className={`${card} sticky top-[calc(var(--app-header-h,0px)+8px)] z-10 flex items-center gap-3 p-3 !shadow-[0_14px_34px_-18px_rgba(26,55,72,0.45)]`}>
        <span className="flex min-w-0 flex-1 items-center gap-2 text-[13px] text-ink-muted" role="status">
          <span aria-hidden className="h-2 w-2 shrink-0 rounded-full" style={{ background: dirty ? "#0CB0FB" : m.savedAt ? "#009CC8" : "#C0CAD5" }} />
          {dirty ? "Unsaved changes" : m.savedAt ? `Saved ${fmtDateTime(m.savedAt)} by ${m.savedBy}` : "Nothing to save yet"}
        </span>
        <button type="button" className={btnPrimary} style={{ background: HR_GRADIENT }} disabled={!dirty || busy} onClick={() => void save()}>Save</button>
      </div>
      <section className={`${card} grid gap-3 p-4 sm:p-5`}>
        <h2 className="text-[16px] font-bold text-ink-strong">Management ratings</h2>
        {RATING_SECTIONS.map((s) => (
          <div key={s.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[#E1E6EB] p-3 transition-colors hover:bg-[#F8FCFF]">
            <span className="flex min-w-0 flex-1 basis-[200px] items-center gap-2 text-[13.5px] font-semibold text-ink-strong">
              <span aria-hidden className="grid h-6 min-w-6 shrink-0 place-items-center rounded-full bg-[#E3F1FF] px-1 text-[11px] font-bold text-[#2441BA]">{s.key}</span>
              {s.title}
            </span>
            <Stars label={s.title} value={m.ratings[s.key] ?? null} onChange={(v) => {
              const ratings = { ...m.ratings };
              if (v === null) delete ratings[s.key];
              else ratings[s.key] = v;
              patch({ ratings });
            }} />
          </div>
        ))}
        <label className="block">
          <span className={label}>Management recommendation</span>
          <select className={field} value={m.recommendation} onChange={(e) => patch({ recommendation: e.target.value as Management["recommendation"] })}>
            <option value="">-- Select --</option>
            {RECOMMENDATIONS.map((r) => <option key={r}>{r}</option>)}
          </select>
        </label>
        {text("reason", "Reason (needed when it differs from the interviewer)", 2)}
        {text("notes", "Notes", 6)}
      </section>
      <section className={`${card} grid gap-3 p-4 sm:p-5`}>
        <h2 className="text-[16px] font-bold text-ink-strong">Recordings and attachments</h2>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={`${btnSecondary} ${recording ? "!border-[#BDD0F3] !bg-[#E1EEFB] !text-[#2A53B2]" : ""}`} disabled={busy && !recording} onClick={() => void record()}>
            {recording ? <><Square size={14} aria-hidden /> Stop recording</> : <><Mic size={15} aria-hidden /> Record</>}
          </button>
          <label className={`${btnSecondary} cursor-pointer`}>
            <Paperclip size={15} aria-hidden /> Attach file
            <input type="file" className="sr-only" disabled={busy} accept=".pdf,.doc,.docx,.xlsx,image/*,audio/*" onChange={(e) => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />
          </label>
          <span className="self-center text-[12px] text-ink-subtle max-sm:w-full">Up to 4 MB each; recordings stop at 20 minutes.</span>
        </div>
        {attachments.length === 0 ? <p className="rounded-xl border border-dashed border-[#CDD7E3] px-4 py-6 text-center text-[13px] text-ink-muted">Nothing attached.</p> : (
          <ul className="grid gap-2">
            {attachments.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-[#E1E6EB] p-3">
                {a.field === "recording" ? <Mic size={15} aria-hidden className="shrink-0 text-ink-subtle" /> : <Paperclip size={15} aria-hidden className="shrink-0 text-ink-subtle" />}
                <a href={a.url ?? undefined} target="_blank" rel="noreferrer" className="min-w-0 flex-1 basis-[140px] truncate text-[13px] font-semibold text-[#2441BA] underline-offset-2 hover:underline">{a.fileName}</a>
                {a.field === "recording" && a.url && <audio controls preload="none" src={a.url} className="h-8 max-w-full max-sm:order-last max-sm:w-full" />}
                <button type="button" className={`${btnIcon} hover:!border-[#BDD0F3] hover:!bg-[#E1EEFB] hover:!text-[#2A53B2]`} aria-label={`Delete ${a.fileName}`} onClick={() => void remove(a)}><Trash2 size={14} /></button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
