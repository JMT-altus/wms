"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import {
  ArrowLeft, Banknote, CalendarDays, FileText, HelpCircle, Laptop, MoreHorizontal, Paperclip, Plus, Receipt, Send,
  ShieldAlert, TicketCheck, Building2, X,
} from "lucide-react";
import { attachTicketFile, raiseTicket } from "@/app/(app)/hr/help-desk/actions";
import { DictateButton } from "@/components/ui/dictate-button";
import { fmtDate } from "@/lib/dates";
import { fireToast } from "@/lib/toast";
import {
  MAX_TICKET_FILES, PRIORITY_LABEL, TICKET_CATEGORIES, TICKET_PRIORITIES, statusLabel,
  type TicketPriority, type TicketStatus,
} from "@/lib/hr/admin/tickets";
import { Chips } from "./admin/chips";
import { PageBanner } from "./page-banner";
import { HR_GRADIENT } from "./admin/gradient";
import { badge, badgeTone, btnIcon, btnPrimary, btnSecondary, card, field, hrTone, label, type HrTone } from "./ui";

export interface TicketRow {
  id: string;
  number: number;
  subject: string;
  category: string;
  priority: TicketPriority;
  status: TicketStatus;
  requesterId: string;
  requester: string;
  assigneeId: string | null;
  assignee: string | null;
  createdAt: string;
}

const ICONS = [Banknote, CalendarDays, Receipt, Laptop, Building2, FileText, HelpCircle, ShieldAlert, MoreHorizontal];
const TONES: HrTone[] = ["green", "amber", "coral", "blue", "teal", "violet", "magenta", "rose"];
const indexOf = (category: string) => (TICKET_CATEGORIES as readonly string[]).indexOf(category);
const iconFor = (category: string) => ICONS[indexOf(category)] ?? MoreHorizontal;
/** Each category keeps one colour, in the list and on the form. */
const toneFor = (category: string) => hrTone[TONES[Math.max(indexOf(category), 0) % TONES.length]!];
export const PRIORITY_TONE: Record<TicketPriority, string> = { low: badgeTone.grey, normal: badgeTone.blue, high: badgeTone.amber, urgent: badgeTone.red };
export const STATUS_TONE: Record<TicketStatus, string> = { new: badgeTone.red, with_hr: badgeTone.blue, waiting_employee: badgeTone.amber, resolved: badgeTone.green };

export function HelpDeskPanel({ tickets, meId, isManager, startRaising = false }: { tickets: TicketRow[]; meId: string; isManager: boolean; startRaising?: boolean }) {
  const [raising, setRaising] = React.useState(startRaising);
  const router = useRouter();
  const [status, setStatus] = React.useState<"open" | "waiting" | "resolved" | "all">("open");
  const [who, setWho] = React.useState<"everyone" | "mine" | "unassigned">("everyone");

  // Drop ?new=1 on the way back, so the sidebar's New Request button opens the form again.
  if (raising) return <RaiseTicket onBack={() => { if (startRaising) router.replace("/hr/help-desk" as Route); else setRaising(false); }} />;

  const inStatus = (t: TicketRow, s: typeof status) =>
    s === "all" || (s === "open" ? t.status !== "resolved" : s === "waiting" ? t.status === "waiting_employee" : t.status === "resolved");
  const inWho = (t: TicketRow, w: typeof who) => w === "everyone" || (w === "mine" ? t.assigneeId === meId : !t.assigneeId);
  const shown = tickets.filter((t) => inStatus(t, status) && (!isManager || inWho(t, who)));
  const own = tickets.filter((t) => t.requesterId === meId && inStatus(t, status));
  // Each chip's count is what choosing it would list, so it respects the other row's filter.
  const count = (s: typeof status, w: typeof who) => tickets.filter((t) => inStatus(t, s) && (!isManager || inWho(t, w))).length;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-6">
      <PageBanner
        eyebrow="HR"
        title="HR Help Desk"
        subtitle="Raise a question or request with HR and follow it here."
        actions={
          <button type="button" onClick={() => setRaising(true)} className={`${btnPrimary} max-sm:w-full`} style={{ background: HR_GRADIENT }}>
            <Plus size={16} strokeWidth={2.4} aria-hidden />
            Raise a Ticket
          </button>
        }
      />

      <div className={`${card} flex flex-wrap gap-x-6 gap-y-2 p-3 [&>*]:min-w-0 max-sm:[&>*]:w-full`}>
        <Chips
          label="Status"
          value={status}
          onChange={setStatus}
          options={[
            { value: "open", label: `Open (${count("open", who)})` },
            { value: "waiting", label: `Waiting on Employee (${count("waiting", who)})` },
            { value: "resolved", label: `Resolved (${count("resolved", who)})` },
            { value: "all", label: `All (${count("all", who)})` },
          ]}
        />
        {isManager && (
          <Chips
            label="Assignee"
            value={who}
            onChange={setWho}
            options={[
              { value: "everyone", label: "Everyone" },
              { value: "mine", label: `Mine (${count(status, "mine")})` },
              { value: "unassigned", label: `Unassigned (${count(status, "unassigned")})` },
            ]}
          />
        )}
      </div>

      <TicketList label={isManager ? "Tickets" : "My tickets"} rows={shown} asManager={isManager} empty={tickets.length ? "No tickets match these filters." : "Tickets you raise with HR will be listed here."} />

      {isManager && own.length > 0 && (
        <div>
          <h2 className="mb-2 text-[11px] uppercase tracking-[0.14em] font-bold text-ink-subtle">My own requests</h2>
          <TicketList label="My own requests" rows={own} asManager={false} empty="" />
        </div>
      )}
    </div>
  );
}

function TicketList({ label: name, rows, asManager, empty }: { label: string; rows: TicketRow[]; asManager: boolean; empty: string }) {
  if (!rows.length) {
    return (
      <section aria-label={name} className={`${card} px-6 py-16 max-md:py-12 text-center`}>
        <span aria-hidden className="mx-auto grid size-14 place-items-center rounded-2xl bg-[#E3F1FF] text-[#2441BA]"><TicketCheck size={28} strokeWidth={1.7} /></span>
        <h2 className="mt-3 text-[16px] font-bold text-ink-strong">No tickets yet</h2>
        <p className="mt-1 text-[13.5px] text-ink-muted">{empty}</p>
      </section>
    );
  }
  return (
    <section aria-label={name} className={`${card} overflow-hidden`}>
      <ul>
        {rows.map((t) => {
          const Icon = iconFor(t.category);
          const tone = toneFor(t.category);
          return (
            <li key={t.id} className="border-t border-[#E1E6EB] first:border-t-0">
              <Link href={`/hr/help-desk/${t.id}` as Route} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3.5 transition-colors hover:bg-[#F5F8FC] focus-visible:bg-[#F5F8FC] focus-visible:outline-none">
                <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-xl" style={{ background: tone.bg, color: tone.fg }}><Icon size={18} /></span>
                <span className="min-w-0 flex-1 basis-[200px]">
                  <span className="block truncate text-[14px] font-semibold text-ink-strong">#{t.number} {t.subject}</span>
                  <span className="block truncate text-[12.5px] text-ink-subtle">{t.category} · {t.requester} · {fmtDate(new Date(t.createdAt))}</span>
                </span>
                <span className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:pl-[52px]">
                  <span className={`${badge} ${PRIORITY_TONE[t.priority]}`}>{PRIORITY_LABEL[t.priority]}</span>
                  <span className={`${badge} ${STATUS_TONE[t.status]}`}>{statusLabel(t.status, asManager)}</span>
                  <span className="text-[12.5px] text-ink-soft sm:min-w-[96px] sm:text-right">{t.assignee ?? (t.assigneeId ? "Assigned" : "Unassigned")}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function RaiseTicket({ onBack }: { onBack: () => void }) {
  const router = useRouter();
  const [category, setCategory] = React.useState<(typeof TICKET_CATEGORIES)[number]>(TICKET_CATEGORIES[0]);
  const [subject, setSubject] = React.useState("");
  const [details, setDetails] = React.useState("");
  const [priority, setPriority] = React.useState<TicketPriority>("normal");
  const [files, setFiles] = React.useState<File[]>([]);
  const [busy, setBusy] = React.useState(false);

  const add = (list: FileList | null) => {
    const next = [...files, ...Array.from(list ?? [])];
    if (next.length > MAX_TICKET_FILES) fireToast({ type: "error", message: `Up to ${MAX_TICKET_FILES} files can be attached.` });
    setFiles(next.slice(0, MAX_TICKET_FILES));
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await raiseTicket({ category, subject, details, priority });
      if (!res.ok) return fireToast({ type: "error", message: res.error });
      const failed: string[] = [];
      for (const file of files) {
        const data = new FormData();
        data.set("ticketId", res.id);
        data.set("file", file);
        const up = await attachTicketFile(data).catch(() => null);
        if (!up?.ok) failed.push(file.name);
      }
      fireToast(
        failed.length
          ? { type: "error", message: `Ticket raised, but these files could not be attached: ${failed.join(", ")}` }
          : { type: "success", message: "Ticket raised." },
      );
      router.push(`/hr/help-desk/${res.id}` as Route);
    } catch {
      fireToast({ type: "error", message: "Could not raise the ticket. Try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
      <div className="mx-auto w-full max-w-[860px]">
        <button type="button" className={btnSecondary} onClick={onBack}>
          <ArrowLeft size={15} aria-hidden /> Back
        </button>
      </div>
      <form onSubmit={submit} aria-label="Raise a ticket" className={`${card} mx-auto grid w-full max-w-[860px] grid-cols-[minmax(0,1fr)] gap-5 p-4 sm:p-6`}>
        <div>
          <span className={`${badge} bg-[#E3F1FF] text-[#2441BA]`}>HR · NEW REQUEST</span>
          <h1 className="mt-2 text-ink-strong">Raise a Ticket</h1>
          <p className="mt-1 text-[13.5px] text-ink-muted">Pick a category, tell us what you need, and we&apos;ll route it to the right person.</p>
        </div>
        <fieldset>
          <legend className={label}>What is this about?</legend>
          <div role="radiogroup" aria-label="What is this about?" className="mt-1.5 grid grid-cols-1 gap-2 min-[420px]:grid-cols-2 md:grid-cols-3">
            {TICKET_CATEGORIES.map((c) => {
              const Icon = iconFor(c);
              const on = c === category;
              const tone = toneFor(c);
              return (
                <button key={c} type="button" role="radio" aria-checked={on} onClick={() => setCategory(c)}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-[13.5px] font-semibold text-ink-strong transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#5982FF]/25 ${on ? "border-[#2C4EE2] bg-[#EBF4FF] shadow-[0_0_0_1px_#A21CAF]" : "border-[#E1E6EB] bg-white hover:bg-[#EEF2F6]"}`}>
                  <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-lg" style={{ background: tone.bg, color: tone.fg }}><Icon size={16} /></span> <span className="min-w-0">{c}</span>
                </button>
              );
            })}
          </div>
        </fieldset>
        <div>
          <label className={label} htmlFor="ticket-subject">Subject</label>
          <div className="flex items-end gap-2">
            <input id="ticket-subject" required maxLength={200} className={field} placeholder="Short summary of your request" value={subject} onChange={(e) => setSubject(e.target.value)} />
            <DictateButton getValue={() => subject} setValue={setSubject} />
          </div>
        </div>
        <div>
          <label className={label} htmlFor="ticket-details">Details</label>
          <div className="flex items-end gap-2">
            <textarea id="ticket-details" required rows={5} maxLength={5000} className={field} placeholder="Describe your request: dates, amounts, people, anything relevant." value={details} onChange={(e) => setDetails(e.target.value)} />
            <DictateButton getValue={() => details} setValue={setDetails} />
          </div>
        </div>
        <label className={`${label} max-w-[220px]`}>
          Priority
          <select className={field} value={priority} onChange={(e) => setPriority(e.target.value as TicketPriority)}>
            {TICKET_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
          </select>
        </label>
        <div>
          <span className={label}>Attachments</span>
          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); add(e.dataTransfer.files); }}
            className="mt-1 block cursor-pointer rounded-xl border-2 border-dashed border-[#CDD7E3] bg-[#F8FCFF] px-4 py-6 text-center transition-colors hover:border-[#9DB8F9] hover:bg-[#F4FAFF] focus-within:border-[#3B64FF] focus-within:ring-[3px] focus-within:ring-[#5982FF]/15"
          >
            <Paperclip size={20} aria-hidden className="mx-auto text-ink-subtle" />
            <span className="mt-1 block text-[13.5px] font-semibold text-ink-strong">Drop files here or click to browse</span>
            <span className="block text-[12px] text-ink-subtle">Up to {MAX_TICKET_FILES} files, 25 MB each (PDF, image, Word or Excel)</span>
            <input type="file" multiple className="sr-only" aria-label="Attachments" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
          </label>
          <ul className="mt-2 grid gap-1">
            {files.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded-lg border border-[#E1E6EB] bg-white py-1 pl-3 pr-1 text-[13px] text-ink-strong">
                <span className="truncate">{f.name}</span>
                <button type="button" className={btnIcon} aria-label={`Remove ${f.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}><X size={14} /></button>
              </li>
            ))}
          </ul>
        </div>
        <button type="submit" disabled={busy} className={`${btnPrimary} justify-self-start max-sm:w-full`} style={{ background: HR_GRADIENT }}>
          <Send size={15} aria-hidden /> {busy ? "Raising..." : "Raise ticket"}
        </button>
      </form>
    </div>
  );
}
