"use client";

import * as React from "react";
import { CheckCircle2, FileText, Hourglass, Paperclip, RotateCcw, Send } from "lucide-react";
import { assignTicket, attachTicketFile, replyToTicket, setTicketStatus } from "@/app/(app)/hr/help-desk/actions";
import { fmtDateTime } from "@/lib/dates";
import { MAX_TICKET_FILES, PRIORITY_LABEL, statusLabel, type TicketPriority, type TicketStatus } from "@/lib/hr/admin/tickets";
import { PRIORITY_TONE, STATUS_TONE } from "../help-desk-panel";
import { HR_GRADIENT } from "./gradient";
import { EmployeeAvatar } from "./person-avatar";
import { badge, btnPrimary, btnSecondary, card, field, label } from "../ui";
import { useAction } from "./modal";

export function TicketDetail({
  ticket,
  messages,
  files,
  assignees,
  isManager,
}: {
  ticket: { id: string; category: string; priority: TicketPriority; status: TicketStatus; details: string; assigneeId: string | null; requester: string; createdAt: string };
  messages: { id: string; body: string; author: string; createdAt: string }[];
  files: { id: string; name: string; url: string | null }[];
  assignees: { id: string; name: string }[];
  isManager: boolean;
}) {
  const { busy, run } = useAction();
  const [reply, setReply] = React.useState("");

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run(() => replyToTicket(ticket.id, reply), "Reply sent.")) setReply("");
  };
  const attach = (file: File) => {
    const data = new FormData();
    data.set("ticketId", ticket.id);
    data.set("file", file);
    void run(() => attachTicketFile(data), "File attached.");
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
      {/* On a phone the status and actions come first; on a desktop they sit in the right column. */}
      <aside className={`${card} grid gap-4 p-4 sm:p-5 lg:order-2 lg:sticky lg:top-[calc(var(--app-header-h)+16px)]`}>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`${badge} ${STATUS_TONE[ticket.status]}`}>{statusLabel(ticket.status, isManager)}</span>
          <span className={`${badge} ${PRIORITY_TONE[ticket.priority]}`}>{PRIORITY_LABEL[ticket.priority]}</span>
        </div>
        <dl className="grid gap-2 text-[13.5px]">
          <div className="flex justify-between gap-3"><dt className="text-ink-subtle">Category</dt><dd className="text-right font-semibold text-ink-strong">{ticket.category}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-ink-subtle">Raised by</dt><dd className="text-right font-semibold text-ink-strong [overflow-wrap:anywhere]">{ticket.requester}</dd></div>
        </dl>
        {isManager && (
          <label className={label}>
            Assigned to
            <select className={field} disabled={busy} value={ticket.assigneeId ?? ""} onChange={(e) => void run(() => assignTicket(ticket.id, e.target.value), "Assignment saved.")}>
              <option value="">Unassigned</option>
              {assignees.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
        )}
        <div className="grid gap-2 sm:max-lg:grid-cols-2">
          {isManager && ticket.status !== "waiting_employee" && ticket.status !== "resolved" && (
            <button type="button" className={btnSecondary} disabled={busy} onClick={() => void run(() => setTicketStatus(ticket.id, "waiting_employee"), "Waiting on employee.")}><Hourglass size={15} aria-hidden /> Waiting on Employee</button>
          )}
          {ticket.status !== "resolved" ? (
            <button type="button" className={`${btnSecondary} !border-[#B8E0F3] !text-[#00617E] hover:!bg-[#E9F3FF]`} disabled={busy} onClick={() => void run(() => setTicketStatus(ticket.id, "resolved"), "Ticket resolved.")}><CheckCircle2 size={15} aria-hidden /> Mark resolved</button>
          ) : (
            <button type="button" className={btnSecondary} disabled={busy} onClick={() => void run(() => setTicketStatus(ticket.id, "with_hr"), "Ticket reopened.")}><RotateCcw size={15} aria-hidden /> Reopen</button>
          )}
        </div>
        <div className="border-t border-[#E1E6EB] pt-4">
          <div className={label}>Attachments ({files.length})</div>
          <ul className="mt-1.5 grid gap-1.5">
            {files.map((f) => (
              <li key={f.id} className="flex min-w-0 items-center gap-2 rounded-lg border border-[#E1E6EB] px-2.5 py-1.5 text-[13px]">
                <FileText size={14} aria-hidden className="shrink-0 text-ink-subtle" />
                {f.url ? <a href={f.url} target="_blank" rel="noreferrer" className="truncate text-ink-strong underline-offset-2 hover:underline">{f.name}</a> : <span className="truncate text-ink-subtle">{f.name} (link unavailable)</span>}
              </li>
            ))}
          </ul>
          {files.length < MAX_TICKET_FILES && (
            <label className={`${btnSecondary} mt-2 w-full cursor-pointer focus-within:ring-[3px] focus-within:ring-[#5982FF]/25 ${busy ? "pointer-events-none opacity-50" : ""}`}>
              <Paperclip size={15} aria-hidden /> Add file
              <input type="file" className="sr-only" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) attach(f); e.target.value = ""; }} />
            </label>
          )}
        </div>
      </aside>

      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 lg:order-1">
        <Message author={ticket.requester} at={ticket.createdAt} body={ticket.details} first />
        {messages.map((m) => <Message key={m.id} author={m.author} at={m.createdAt} body={m.body} />)}
        <form onSubmit={send} className={`${card} grid gap-3 p-4 sm:p-5`}>
          <label className={label}>
            Reply
            <textarea required rows={4} maxLength={5000} className={field} placeholder="Write a reply..." value={reply} onChange={(e) => setReply(e.target.value)} />
          </label>
          <button type="submit" disabled={busy || !reply.trim()} className={`${btnPrimary} justify-self-start max-sm:w-full`} style={{ background: HR_GRADIENT }}>
            <Send size={15} aria-hidden /> Send reply
          </button>
        </form>
      </div>
    </div>
  );
}

function Message({ author, at, body, first }: { author: string; at: string; body: string; first?: boolean }) {
  return (
    <article className={`${card} flex gap-3 p-4 sm:p-5 ${first ? "border-l-4 !border-l-[#3B64FF]" : ""}`}>
      <EmployeeAvatar name={author} url={null} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 text-[12.5px] text-ink-subtle">
          <span className="text-[14px] font-semibold text-ink-strong">{author}</span>
          <span>{fmtDateTime(new Date(at))}</span>
          {first && <span className="font-semibold text-[#2441BA]">Original request</span>}
        </div>
        <p className="mt-1.5 whitespace-pre-wrap break-words text-[14px] leading-relaxed text-ink-strong">{body}</p>
      </div>
    </article>
  );
}
