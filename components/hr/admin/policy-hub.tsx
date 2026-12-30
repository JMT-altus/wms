"use client";

import * as React from "react";
import Link from "next/link";
import type { Route } from "next";
import { ArrowUpRight, CheckCircle2, Download, FileText, Pencil, Plus, Search, ShieldCheck, Trash2, Upload } from "lucide-react";
import { removePolicy, savePolicy, uploadPolicyFile } from "@/app/(app)/hr/policies/firm-actions";
import { fmtDate } from "@/lib/dates";
import { confirmToast } from "@/lib/confirm";
import type { PolicyCardData } from "../policy-library";
import { HR_GRADIENT } from "./gradient";
import { badge, badgeTone, btnIcon, btnPrimary, btnSecondary, card, field, hrTone, label, type HrTone } from "../ui";
import { FormModal, useAction } from "./modal";

export interface FirmPolicy {
  id: string;
  title: string;
  description: string;
  body: string;
  status: "draft" | "published";
  version: number;
  signedAt: string | null;
  signedCount: number;
}

export interface PolicyFile {
  id: string;
  title: string;
  category: string;
  fileName: string;
  size: number;
  date: string;
  url: string | null;
}

const initials = (title: string) => title.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("") || "P";
const TILE_TONES: HrTone[] = ["magenta", "amber", "teal", "blue", "violet", "coral", "green", "rose"];
/** A policy keeps one colour, picked from its title. */
const toneOf = (title: string) => { let h = 0; for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) >>> 0; return hrTone[TILE_TONES[h % TILE_TONES.length]!]; };
const sizeLabel = (n: number) => (n >= 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export function PolicyHub({
  salary,
  firm,
  files,
  staffCount,
  canManage,
}: {
  salary: PolicyCardData[];
  firm: FirmPolicy[];
  files: PolicyFile[];
  staffCount: number;
  canManage: boolean;
}) {
  const [query, setQuery] = React.useState("");
  const [drafts, setDrafts] = React.useState(false);
  const [editing, setEditing] = React.useState<FirmPolicy | "new" | null>(null);
  const [uploading, setUploading] = React.useState(false);
  const [publish, setPublish] = React.useState(false);
  const { busy, run } = useAction();

  const q = query.trim().toLowerCase();
  const hit = (...v: string[]) => !q || v.some((s) => s.toLowerCase().includes(q));
  const published = firm.filter((p) => p.status === "published");
  const shownSalary = drafts ? [] : salary.filter((p) => hit(p.title, p.subtitle, p.fileName));
  const shownFirm = firm.filter((p) => p.status === (drafts ? "draft" : "published") && hit(p.title, p.description));
  const shownFiles = files.filter((f) => hit(f.title, f.category, f.fileName));
  const categories = [...new Set(shownFiles.map((f) => f.category))].sort();
  const total = salary.length + published.length;
  const signed = salary.filter((p) => p.signed).length + published.filter((p) => p.signedAt).length;

  const remove = async (id: string, title: string, note: string) => {
    if (await confirmToast({ message: `Delete ${title}?\n\n${note}`, confirmLabel: "Delete", danger: true }))
      await run(() => removePolicy(id), "Deleted.");
  };

  const editor = editing && editing !== "new" ? editing : null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] content-start gap-3">
      <form role="search" onSubmit={(e) => e.preventDefault()} className={`${card} flex items-center gap-2.5 px-3 py-2 transition-shadow focus-within:ring-[3px] focus-within:ring-[#5982FF]/15`}>
        <Search size={18} aria-hidden className="text-ink-subtle shrink-0" />
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search policies, categories, or file names" placeholder="Search policies, categories, or file names" className="min-w-0 flex-1 bg-transparent text-[15px] text-ink-strong outline-none placeholder:text-[#8D969E]" />
      </form>

      {!drafts && total > 0 && (
        <section aria-label="Your signatures" className={`${card} flex flex-wrap items-center gap-x-5 gap-y-3 p-4 sm:p-5`}>
          <span aria-hidden className={`grid size-11 shrink-0 place-items-center rounded-2xl ${signed === total ? "bg-[#E9F3FF] text-[#00617E]" : "bg-[#EBF5FF] text-[#006693]"}`}><ShieldCheck size={22} /></span>
          <div className="min-w-0 flex-1 basis-[220px]">
            <p className="text-[15px] font-bold text-ink-strong">{signed === total ? "You have signed every policy" : `${total - signed} ${total - signed === 1 ? "policy needs" : "policies need"} your signature`}</p>
            <div role="progressbar" aria-label="Policies you have signed" aria-valuemin={0} aria-valuemax={total} aria-valuenow={signed} className="mt-2 h-2 overflow-hidden rounded-full bg-[#E8EEF4]">
              <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${(signed / total) * 100}%`, background: signed === total ? "#009CC8" : HR_GRADIENT }} />
            </div>
          </div>
          <span className="text-[22px] font-bold tabular-nums text-ink-strong">{signed}<span className="text-[14px] font-semibold text-ink-subtle"> / {total}</span></span>
        </section>
      )}

      <section aria-label="Firm policies">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <h2 className="text-[17px] font-bold text-ink-strong">{drafts ? "Draft policies" : "Firm policies"}</h2>
          {canManage && (
            <div className="ml-auto flex flex-wrap gap-2 max-sm:ml-0 max-sm:w-full max-sm:[&>*]:flex-1">
              <button type="button" className={btnPrimary} style={{ background: HR_GRADIENT }} onClick={() => setEditing("new")}><Plus size={15} aria-hidden /> Create policy</button>
              <button type="button" className={btnSecondary} aria-pressed={drafts} onClick={() => setDrafts(!drafts)}>
                {drafts ? "Show published" : `Manage drafts (${firm.filter((p) => p.status === "draft").length})`}
              </button>
              <button type="button" className={btnSecondary} onClick={() => setUploading(true)}><Upload size={15} aria-hidden /> Upload file</button>
            </div>
          )}
        </div>
        {shownSalary.length + shownFirm.length === 0 ? (
          <p className={`${card} px-5 py-8 text-center text-[14px] text-ink-muted`}>
            {q ? `No policies match "${query.trim()}".` : drafts ? "No drafts." : "No policies have been published yet."}
          </p>
        ) : (
          <ul className="grid gap-3 sm:gap-4 md:grid-cols-2 xl:grid-cols-3">
            {shownSalary.map((p) => (
              <Card key={p.id} title={p.title} description={p.subtitle} signed={p.signed?.label ?? null} href={p.signHref} linkLabel={p.signed ? "Read" : "Read & sign"}>
                {p.downloadUrl && (
                  <a href={p.downloadUrl} target="_blank" rel="noreferrer" className={btnIcon} aria-label={`Download ${p.title}`}><Download size={14} /></a>
                )}
              </Card>
            ))}
            {shownFirm.map((p) => (
              <Card
                key={p.id}
                title={p.title}
                description={p.description}
                signed={p.signedAt ? `Signed · ${fmtDate(new Date(p.signedAt))}` : null}
                href={`/hr/policies/${p.id}`}
                linkLabel={p.status === "draft" ? "Preview" : p.signedAt ? "Read" : "Read & sign"}
                note={canManage && p.status === "published" ? `${p.signedCount} of ${staffCount} employees signed` : undefined}
              >
                {canManage && (
                  <>
                    <button type="button" className={btnIcon} aria-label={`Edit ${p.title}`} onClick={() => setEditing(p)}><Pencil size={14} /></button>
                    <button type="button" className={btnIcon} disabled={busy} aria-label={`Delete ${p.title}`} onClick={() => void remove(p.id, p.title, p.status === "published" ? "It leaves this list; its signatures stay on file." : "The draft is deleted for good.")}><Trash2 size={14} /></button>
                  </>
                )}
              </Card>
            ))}
          </ul>
        )}
      </section>

      {categories.map((c) => (
        <section key={c} aria-label={c} className={`${card} p-4 sm:p-5`}>
          <h2 className="flex items-center gap-2 text-[15px] font-bold text-ink-strong">
            <span aria-hidden className="w-3 h-3 rounded-sm" style={{ background: HR_GRADIENT }} /> {c}
            <span className={`${badge} ${badgeTone.grey}`}>{shownFiles.filter((f) => f.category === c).length}</span>
          </h2>
          <ul>
            {shownFiles.filter((f) => f.category === c).map((f) => (
              <li key={f.id} className="mt-2.5 flex flex-wrap items-center gap-3 border-t border-[#E1E6EB] pt-2.5">
                <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-lg bg-[#E6EFFA] text-[#0055A1]"><FileText size={16} /></span>
                <span className="min-w-0 flex-1 basis-[200px]">
                  <span className="block text-[14px] font-semibold text-ink-strong">{f.title}</span>
                  <span className="block truncate text-[12.5px] text-ink-subtle">{f.fileName} · {sizeLabel(f.size)} · {fmtDate(new Date(f.date))}</span>
                </span>
                {f.url ? <a href={f.url} target="_blank" rel="noreferrer" className={btnSecondary}>View file</a> : <span className="text-[12.5px] text-ink-subtle">Link unavailable</span>}
                {canManage && (
                  <button type="button" className={btnSecondary} disabled={busy} onClick={() => void remove(f.id, f.title, "The file is removed for good.")}>Delete</button>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}

      {editing && (
        <FormModal
          open
          title={editor ? "Edit policy" : "Create policy"}
          subtitle={editor?.status === "published" ? "Changing the text raises the version and everyone signs again." : "Save it as a draft, or publish it for everyone to read and sign."}
          submitLabel="Save"
          busy={busy}
          onClose={() => { setEditing(null); setPublish(false); }}
          onSubmit={async (data) => {
            const ok = await run(
              () => savePolicy({ id: editor?.id ?? "", title: String(data.get("title")), description: String(data.get("description")), body: String(data.get("body")), publish }),
              "Policy saved.",
            );
            if (ok) {
              setEditing(null);
              setPublish(false);
            }
          }}
        >
          <label className={`${label} sm:col-span-2`}>Title<input name="title" required maxLength={200} className={field} defaultValue={editor?.title} /></label>
          <label className={`${label} sm:col-span-2`}>Short description<input name="description" maxLength={500} className={field} defaultValue={editor?.description} /></label>
          <label className={`${label} sm:col-span-2`}>Policy text<textarea name="body" rows={12} maxLength={100000} className={field} defaultValue={editor?.body} /></label>
          {editor?.status !== "published" && (
            <label className="sm:col-span-2 flex items-center gap-2 text-[13.5px] text-ink-strong">
              <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} /> Publish now
            </label>
          )}
        </FormModal>
      )}

      {uploading && (
        <FormModal
          open
          title="Upload file"
          submitLabel="Upload"
          busy={busy}
          onClose={() => setUploading(false)}
          onSubmit={async (data) => {
            if (await run(() => uploadPolicyFile(data), "File uploaded.")) setUploading(false);
          }}
        >
          <label className={label}>Title<input name="title" required maxLength={200} className={field} /></label>
          <label className={label}>
            Category
            <input name="category" required maxLength={80} list="policy-categories" className={field} placeholder="IT & Security" />
            <datalist id="policy-categories">{[...new Set(files.map((f) => f.category))].map((c) => <option key={c} value={c} />)}</datalist>
          </label>
          <label className={`${label} sm:col-span-2`}>File (PDF, image, Word or Excel, up to 25 MB)<input type="file" name="file" required className={field} /></label>
        </FormModal>
      )}
    </div>
  );
}

function Card({
  title,
  description,
  signed,
  href,
  linkLabel,
  note,
  children,
}: {
  title: string;
  description: string;
  signed: string | null;
  href: string;
  linkLabel: string;
  note?: string;
  children?: React.ReactNode;
}) {
  return (
    <li className={`${card} relative flex min-w-0 gap-3 overflow-hidden p-4 transition-shadow hover:shadow-[0_2px_4px_rgba(26,55,72,0.05),0_20px_36px_-22px_rgba(26,55,72,0.34)]`}>
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: toneOf(title).solid }} />
      <span aria-hidden className="grid w-10 h-10 shrink-0 place-items-center rounded-xl text-[13px] font-extrabold" style={{ background: toneOf(title).bg, color: toneOf(title).fg }}>{initials(title)}</span>
      <div className="min-w-0 flex-1 flex flex-col gap-1.5">
        <h3 className="text-[15px] font-bold leading-tight text-ink-strong">{title}</h3>
        {description && <p className="text-[12.5px] leading-snug text-ink-muted">{description}</p>}
        {note && <p className="text-[12px] text-ink-subtle">{note}</p>}
        <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
          {signed && <span className={`${badge} gap-1 ${badgeTone.green}`}><CheckCircle2 size={12} aria-hidden /> {signed}</span>}
          <Link href={href as Route} className="inline-flex items-center gap-1 rounded-md text-[12.5px] font-semibold text-[#2441BA] underline-offset-2 hover:underline">
            {linkLabel} <ArrowUpRight size={12} aria-hidden />
          </Link>
          <span className="ml-auto flex gap-1">{children}</span>
        </div>
      </div>
    </li>
  );
}
