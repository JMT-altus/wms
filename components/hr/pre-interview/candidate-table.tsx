"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ClipboardCheck, Link2, Mail, Pencil, Phone, Search, Send, Trash2 } from "lucide-react";
import { deleteCandidate, sendPolicies, setCandidateStage } from "@/app/(app)/hr/pre-interview/actions";
import { preInterviewHref } from "@/lib/hr/pre-interview";
import { STAGES, STAGE_LABEL, type Stage } from "@/lib/hr/candidates/evaluation";
import { confirmToast } from "@/lib/confirm";
import { fireToast } from "@/lib/toast";
import { badge, badgeTone, btnIcon, btnSecondary, card, field, td, th } from "../ui";
import { EmployeeAvatar } from "../admin/person-avatar";
import { PersonDialog, type Person } from "./person-dialog";

export interface CandidateRow extends Person {
  id: string;
  name: string;
  position: string;
  complete: boolean;
  progress: number;
  stage: Stage;
  photoUrl: string | null;
}

export function CandidateTable({ rows, records, empty }: { rows: CandidateRow[]; records?: boolean; empty: string }) {
  const router = useRouter();
  const [form, setForm] = React.useState("");
  const [position, setPosition] = React.useState("");
  const [stage, setStage] = React.useState("");
  const [q, setQ] = React.useState("");
  const [picked, setPicked] = React.useState<string[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [sharing, setSharing] = React.useState<CandidateRow | null>(null);

  const positions = [...new Set(rows.map((r) => r.position).filter(Boolean))].sort();
  const needle = q.trim().toLowerCase();
  const shown = rows.filter((r) =>
    (!form || (form === "complete") === r.complete) &&
    (!position || r.position === position) &&
    (!stage || r.stage === stage) &&
    (!needle || `${r.name} ${r.position} ${r.phone} ${r.email}`.toLowerCase().includes(needle)),
  );
  const selected = picked.filter((id) => shown.some((r) => r.id === id));

  const send = async (ids: string[]) => {
    if (!(await confirmToast({ message: `Email the published firm policies to ${ids.length} candidate(s)?`, confirmLabel: "Send" }))) return;
    setBusy(true);
    const res = await sendPolicies(ids);
    setBusy(false);
    if (!res.ok) return fireToast({ type: "error", message: res.error });
    setPicked([]);
    fireToast({ type: "success", message: `Policies sent to ${res.sent}${res.skipped ? `, ${res.skipped} skipped` : ""}.` });
  };

  const remove = async (r: CandidateRow) => {
    if (!(await confirmToast({ message: `Delete ${r.name}?\n\nTheir form and evaluation are removed and any shared link stops working.`, confirmLabel: "Delete", danger: true }))) return;
    const res = await deleteCandidate(r.id);
    fireToast(res.ok ? { type: "success", message: "Candidate deleted." } : { type: "error", message: res.error });
    router.refresh();
  };

  const move = async (r: CandidateRow, next: string) => {
    const res = await setCandidateStage(r.id, next);
    fireToast(res.ok ? { type: "success", message: `${r.name} moved to ${STAGE_LABEL[next as Stage]}.` } : { type: "error", message: res.error });
    router.refresh();
  };

  const select = (value: string, set: (v: string) => void, all: string, options: [string, string][]) => (
    <select aria-label={all} className={`${field} !mt-0 !w-auto !py-2 max-w-full max-sm:min-w-0 max-sm:flex-1 max-sm:basis-[140px]`} value={value} onChange={(e) => set(e.target.value)}>
      <option value="">{all}</option>
      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  );

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-3">
      <div className={`${card} flex flex-wrap items-center gap-2 p-3`}>
        {select(form, setForm, "All forms", [["complete", "Complete"], ["draft", "Draft"]])}
        {select(position, setPosition, "All positions", positions.map((p) => [p, p]))}
        {records && select(stage, setStage, "All statuses", STAGES.map((s) => [s, STAGE_LABEL[s]]))}
        {records && (
          <button type="button" className={`${btnSecondary} max-sm:w-full`} disabled={busy || !selected.length} onClick={() => void send(selected)}>
            <Send size={15} aria-hidden /> Send policies{selected.length ? ` (${selected.length})` : ""}
          </button>
        )}
        <label className="relative ml-auto min-w-0 flex-1 basis-[200px] sm:max-w-[300px]">
          <Search size={15} aria-hidden className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-subtle" />
          <input type="search" aria-label="Search candidates" placeholder="Search name, position, phone or email" className={`${field} !mt-0 !py-2 !pl-9`} value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
      </div>
      <p aria-live="polite" className="text-[12.5px] text-ink-subtle">
        Showing {shown.length} of {rows.length} {rows.length === 1 ? "candidate" : "candidates"}
        {selected.length > 0 ? ` · ${selected.length} selected` : ""}
      </p>
      <div className={`${card} table-scroll overflow-x-auto`}>
        <table className="w-full min-w-[820px]">
          <thead>
            <tr>
              {records && (
                <th className={th}>
                  <input type="checkbox" className="size-4 accent-[#2C4EE2]" aria-label="Select all" checked={shown.length > 0 && selected.length === Math.min(shown.length, 50)} onChange={(e) => setPicked(e.target.checked ? shown.slice(0, 50).map((r) => r.id) : [])} />
                </th>
              )}
              {["Candidate", "Position", "Phone", "Email", "Form", ...(records ? ["Status"] : []), "Actions"].map((h) => <th key={h} scope="col" className={th}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className={`transition-colors hover:bg-[#F8FCFF] ${picked.includes(r.id) ? "bg-[#F4FAFF]" : ""}`}>
                {records && (
                  <td className={td}>
                    <input type="checkbox" className="size-4 accent-[#2C4EE2]" aria-label={`Select ${r.name}`} checked={picked.includes(r.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, r.id] : picked.filter((x) => x !== r.id))} />
                  </td>
                )}
                <td className={td}>
                  <span className="flex items-center gap-2.5">
                    <EmployeeAvatar name={r.name === "Unnamed" ? "?" : r.name} url={r.photoUrl} size="sm" />
                    <span className="font-semibold">{r.name}</span>
                  </span>
                </td>
                <td className={td}>{r.position || "-"}</td>
                <td className={td}>{r.phone ? <a className="inline-flex items-center gap-1.5 whitespace-nowrap underline-offset-2 hover:underline" href={`tel:${r.phone}`}><Phone size={13} aria-hidden />{r.phone}</a> : "-"}</td>
                <td className={td}>{r.email ? <a className="inline-flex items-center gap-1.5 break-all underline-offset-2 hover:underline" href={`mailto:${r.email}`}><Mail size={13} aria-hidden />{r.email}</a> : "-"}</td>
                <td className={td}><span className={`${badge} ${r.complete ? badgeTone.green : badgeTone.amber}`}>{r.complete ? "Complete" : `Draft ${r.progress}%`}</span></td>
                {records && (
                  <td className={td}>
                    <select aria-label={`Status of ${r.name}`} className={`${field} !mt-0 !py-1.5 !w-auto`} value={r.stage} onChange={(e) => void move(r, e.target.value)}>
                      {STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
                    </select>
                  </td>
                )}
                <td className={td}>
                  <span className="flex gap-1.5">
                    <Link className={btnIcon} title="Open evaluation" aria-label={`Open evaluation of ${r.name}`} href={`${preInterviewHref("evaluation")}?id=${r.id}` as never}><ClipboardCheck size={14} /></Link>
                    <Link className={btnIcon} title="Edit interview form" aria-label={`Edit ${r.name}`} href={`${preInterviewHref("interview-form")}?id=${r.id}` as never}><Pencil size={14} /></Link>
                    {records && <button type="button" className={btnIcon} title="Share form link" aria-label={`Share form link with ${r.name}`} onClick={() => setSharing(r)}><Link2 size={14} /></button>}
                    {records && <button type="button" className={btnIcon} title="Send policies" aria-label={`Send policies to ${r.name}`} disabled={busy || !r.email} onClick={() => void send([r.id])}><Send size={14} /></button>}
                    <button type="button" className={`${btnIcon} hover:!border-[#BDD0F3] hover:!bg-[#E1EEFB] hover:!text-[#2A53B2]`} title="Delete" aria-label={`Delete ${r.name}`} onClick={() => void remove(r)}><Trash2 size={14} /></button>
                  </span>
                </td>
              </tr>
            ))}
            {!shown.length && (
              <tr><td className={`${td} text-ink-muted text-center !py-8`} colSpan={records ? 8 : 6}>{rows.length ? "Nothing matches these filters." : empty}</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {sharing && <PersonDialog key={sharing.id} mode="share" open initial={sharing} onClose={() => setSharing(null)} />}
    </div>
  );
}
