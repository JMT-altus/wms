"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, History, Send, UserPlus } from "lucide-react";
import { startBlankCandidate } from "@/app/(app)/hr/pre-interview/actions";
import { preInterviewHref } from "@/lib/hr/pre-interview";
import { fireToast } from "@/lib/toast";
import { HR_GRADIENT } from "@/components/hr/ui";
import { btnSecondary, card, cardHover } from "../ui";
import { PersonDialog } from "./person-dialog";

export interface Draft { id: string; name: string; progress: number; edited: string }

export function InterviewLanding({ drafts }: { drafts: Draft[] }) {
  const router = useRouter();
  const [share, setShare] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const open = (id: string) => router.push(`${preInterviewHref("interview-form")}?id=${id}` as never);

  const start = async () => {
    setBusy(true);
    const res = await startBlankCandidate();
    setBusy(false);
    if (!res.ok) return fireToast({ type: "error", message: res.error });
    open(res.id);
  };

  const action = (onClick: () => void, icon: React.ReactNode, title: string, text: string, ground: string) => (
    <button type="button" disabled={busy} onClick={onClick} className={`${card} ${cardHover} group flex h-full w-full flex-col gap-4 p-5 text-left disabled:pointer-events-none disabled:opacity-60`}>
      <span className="flex w-full items-center justify-between">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl text-white shadow-[0_10px_20px_-12px_rgba(26,55,72,0.6)]" style={{ background: ground }}>{icon}</span>
        <ArrowRight size={18} aria-hidden className="shrink-0 text-[#A6B0BB] transition-[transform,color] group-hover:translate-x-0.5 group-hover:text-ink-strong" />
      </span>
      <span className="min-w-0">
        <span className="block text-[16px] font-bold text-ink-strong">{title}</span>
        <span className="mt-0.5 block text-[13px] leading-snug text-ink-muted">{text}</span>
      </span>
    </button>
  );

  return (
    <div className="mx-auto grid w-full max-w-[860px] grid-cols-[minmax(0,1fr)] gap-4">
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
        {action(() => setShare(true), <Send size={21} aria-hidden />, "Share Interview Form Link", "Enter a candidate's basic info to share the interview form link with them.", HR_GRADIENT)}
        {action(() => void start(), <UserPlus size={21} aria-hidden />, "Start a New Candidate", "Open a blank Candidate Interview Form.", "linear-gradient(135deg, #70C8FF, #5D8DF8)")}
      </div>
      <h2 className="mt-2 flex items-center gap-2 text-[11px] uppercase tracking-[0.14em] font-bold text-ink-subtle">
        <History size={14} aria-hidden /> Continue an unfinished form
      </h2>
      {drafts.length === 0 ? (
        <p className={`${card} p-5 text-center text-[13.5px] text-ink-muted`}>No unfinished forms.</p>
      ) : (
        <ul className="grid gap-2">
          {drafts.map((d) => (
            <li key={d.id} className={`${card} flex flex-wrap items-center gap-x-3 gap-y-2 p-3 sm:p-3.5`}>
              <span className="min-w-0 flex-1 basis-[200px]">
                <span className="block truncate text-[14px] font-semibold text-ink-strong">{d.name}</span>
                <span className="mt-1.5 flex items-center gap-2">
                  <span role="progressbar" aria-label={`${d.name}: form progress`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={d.progress} className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[#E8EEF4]">
                    <span className="block h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, d.progress))}%`, background: d.progress >= 70 ? "#009CC8" : d.progress >= 35 ? "#0CB0FB" : "#5D8DF8" }} />
                  </span>
                  <span className="shrink-0 text-[12px] font-semibold tabular-nums text-ink-soft">{d.progress}%</span>
                </span>
                <span className="mt-1 block text-[12px] text-ink-subtle">Last edited {d.edited}</span>
              </span>
              <button type="button" className={`${btnSecondary} max-sm:w-full`} onClick={() => open(d.id)}>Resume <ArrowRight size={15} aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}
      <PersonDialog mode="share" open={share} onClose={() => setShare(false)} />
    </div>
  );
}
