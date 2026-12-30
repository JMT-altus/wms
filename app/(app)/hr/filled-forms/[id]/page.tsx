import Link from "next/link";
import { notFound } from "next/navigation";
import type { Route } from "next";
import { Download, Mail, Paperclip } from "lucide-react";
import { HrPage } from "@/components/hr/page-shell";
import { MailButton } from "@/components/hr/admin/mail-button";
import { badge, badgeTone, btnSecondary, card } from "@/components/hr/ui";
import { requireHrManagerPage } from "@/lib/hr/access";
import { signedHrFileUrl } from "@/lib/hr/files";
import { loadForm } from "@/lib/hr/admin/records";
import { fmtDate } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ source?: string }> }) {
  await requireHrManagerPage();
  const source = (await searchParams).source === "candidate" ? "candidate" : "record";
  const form = await loadForm(source, (await params).id);
  if (!form) notFound();
  const files = await Promise.all(form.files.map(async (f) => ({ id: f.id, name: f.fileName, url: await signedHrFileUrl(f.storagePath) })));

  return (
    <HrPage
      eyebrow={`HR · ${form.section}`}
      title={form.title}
      subtitle={`${form.person} · ${fmtDate(form.when)}`}
      actions={
        <div className="flex flex-wrap gap-2 max-sm:[&>*]:flex-1 print:hidden">
          <Link href="/hr/filled-forms" className={btnSecondary}>All forms</Link>
          {form.href && form.employeeId && <Link href={`${form.href}?employee=${form.employeeId}` as Route} className={btnSecondary}>Edit</Link>}
          <a href={`/hr/filled-forms/${form.id}/download?source=${source}`} className={btnSecondary}><Download size={15} aria-hidden /> Download PDF</a>
          <MailButton source={source} id={form.id} person={form.person} className={btnSecondary}><Mail size={15} aria-hidden /> Mail</MailButton>
        </div>
      }
    >
      <section className={`${card} p-6 max-md:p-4`}>
        <span className={`${badge} ${form.status === "submitted" ? badgeTone.green : badgeTone.amber}`}>{form.status === "submitted" ? "Submitted" : "Draft"}</span>
        <dl className="mt-3 grid gap-1.5">
          {form.lines.map((l, i) => (
            <div key={i} className="text-[14px]" style={{ paddingLeft: l.depth * 16 }}>
              {l.label && <dt className="inline font-semibold text-ink-soft">{l.label}{l.value ? ": " : ""}</dt>}
              <dd className="inline whitespace-pre-wrap break-words text-ink-strong">{l.value}</dd>
            </div>
          ))}
          {form.lines.length === 0 && <div className="text-[14px] text-ink-muted">No answers have been saved.</div>}
        </dl>
      </section>
      {files.length > 0 && (
        <section className={`${card} p-4 sm:p-5`}>
          <h2 className="text-[15px] font-bold text-ink-strong">Attachments</h2>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {files.map((f) => (
              <li key={f.id} className="flex min-w-0 items-center gap-2.5 rounded-xl border border-[#E1E6EB] px-3 py-2.5 text-[13.5px]">
                <Paperclip size={15} aria-hidden className="shrink-0 text-ink-subtle" />
                {f.url ? <a href={f.url} target="_blank" rel="noreferrer" className="min-w-0 truncate font-semibold text-[#2441BA] underline-offset-2 hover:underline">{f.name}</a> : <span className="min-w-0 truncate">{f.name}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </HrPage>
  );
}
