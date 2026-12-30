import { notFound } from "next/navigation";
import { and, asc, eq, like } from "drizzle-orm";
import { db } from "@/lib/db";
import { hrPolicies, hrPolicySignatures, hrRecords } from "@/db/schema";
import { requireUser } from "@/lib/auth/current";
import { canAccessModule } from "@/lib/auth/module-access";
import { canManageHr } from "@/lib/hr/access";
import { filesWithUrls, latestRecord, loadStaff } from "@/lib/hr/self/data";
import { fmtDate, todayYmd } from "@/lib/dates";
import { HrPage } from "@/components/hr/page-shell";
import { card } from "@/components/hr/ui";
import { AgreeButton, PrintButton } from "./controls";

export const dynamic = "force-dynamic";

/** The sidebar and footer are not part of the printed sheet. */
const PRINT_CSS = "@media print { aside, .site-footer { display: none !important } .app-rail-offset { padding-left: 0 !important } }";

export default async function Page({ searchParams }: { searchParams: Promise<{ employee?: string }> }) {
  const me = await requireUser();
  if (!(await canAccessModule("hr"))) notFound();
  const id = (await searchParams).employee || me.id;
  const own = id === me.id;
  if (!own && !(await canManageHr(me))) notFound();
  const person = (await loadStaff()).find((s) => s.id === id);
  if (!person) notFound();

  const [record, letters, policies, signatures] = await Promise.all([
    latestRecord("declaration", id),
    db.select({ title: hrRecords.title, at: hrRecords.createdAt }).from(hrRecords)
      .where(and(eq(hrRecords.employeeId, id), like(hrRecords.kind, "letter:%"))).orderBy(asc(hrRecords.createdAt)),
    db.select().from(hrPolicies).where(and(eq(hrPolicies.category, "firm"), eq(hrPolicies.status, "published"))).orderBy(asc(hrPolicies.title)),
    db.select().from(hrPolicySignatures).where(eq(hrPolicySignatures.employeeId, id)),
  ]);
  const files = record ? (await filesWithUrls(record.id)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()) : [];
  const agreedAt = record?.data.agreedAt as string | undefined;

  return (
    <HrPage
      eyebrow="HR · During Employment"
      title={own ? "My Declaration" : `Declaration · ${person.name}`}
      subtitle="One sheet confirming you have read the documents and policies issued to you, and that what you told us is accurate."
    >
      <style>{PRINT_CSS}</style>
      <section className={`${card} p-6 max-md:p-4 grid gap-3 print:border-0 print:p-0`}>
        <div className="flex items-center justify-between gap-3 flex-wrap print:hidden">
          <div>
            <h2 className="text-[16px] font-bold text-ink-strong">The declaration</h2>
            <p className="text-[13px] text-ink-muted">Already filled in with your name. Print it, or save it as a PDF from the print window.</p>
          </div>
          <PrintButton />
        </div>
        <article className="mx-auto grid w-full max-w-[794px] gap-3 rounded-xl border border-[#E1E6EB] bg-white p-8 text-[13.5px] leading-relaxed text-[#1C252F] shadow-[0_10px_30px_-18px_rgba(26,55,72,0.35)] max-md:p-4 print:max-w-none print:border-0 print:p-0 print:shadow-none">
          <div className="border-b-2 pb-2" style={{ borderColor: "#2C4EE2" }}><strong>JMT Drive Solutions</strong></div>
          <h3 className="text-center text-[17px] font-bold">Declaration</h3>
          <p>Date: {fmtDate(todayYmd())}</p>
          <p>
            I, <strong>{person.name}</strong>{person.designation ? `, ${person.designation}` : ""}{person.department ? `, ${person.department} department` : ""},
            declare that I have received, read and understood the documents and policies listed below, and that I agree to abide by them.
          </p>
          <div>
            <p className="font-bold">Documents issued to me</p>
            {letters.length === 0 ? <p>None recorded.</p> : (
              <ul className="list-disc pl-5">{letters.map((l, i) => <li key={i}>{l.title} ({fmtDate(l.at)})</li>)}</ul>
            )}
          </div>
          <div>
            <p className="font-bold">Firm policies</p>
            {policies.length === 0 ? <p>None published.</p> : (
              <ul className="list-disc pl-5">
                {policies.map((p) => {
                  const s = signatures.find((x) => x.policyId === p.id && x.version === p.version);
                  return <li key={p.id}>{p.title}{s ? ` (signed ${fmtDate(s.signedAt)})` : ""}</li>;
                })}
              </ul>
            )}
          </div>
          <p>I further declare that the information I have given to the Firm, including my joining details and supporting documents, is true and accurate, and that I will inform the Firm in writing of any change.</p>
          <div className="grid gap-6 pt-10 min-[480px]:grid-cols-2 print:grid-cols-2">
            <p>Signature: ______________________<br />Name: {person.name}</p>
            <p>Date: ______________<br />Place: ______________</p>
          </div>
        </article>
      </section>

      <section className={`${card} p-6 max-md:p-4 grid gap-3 justify-items-start print:hidden`}>
        <h2 className="flex items-center gap-2.5 text-[16px] font-bold text-ink-strong"><span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#E3F1FF] text-[12.5px] text-[#2441BA]">1</span> Confirm on screen</h2>
        <p className="text-[13.5px] text-ink-muted">Read the declaration above, then confirm that you have read it and agree to it. This records that you read it - it does not replace your signature on paper.</p>
        {agreedAt ? (
          <p className="text-[13.5px] font-semibold" style={{ color: "#00617E" }}>Confirmed on {fmtDate(agreedAt)}.</p>
        ) : own ? (
          <AgreeButton />
        ) : (
          <p className="text-[13.5px] text-ink-subtle">Not confirmed yet. Only {person.name} can confirm.</p>
        )}
      </section>

      <section className={`${card} p-6 max-md:p-4 grid gap-3 print:hidden`}>
        <h2 className="flex items-center gap-2.5 text-[16px] font-bold text-ink-strong"><span aria-hidden className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-[#E9F3FF] text-[12.5px] text-[#006693]">2</span> Print, sign and hand it in</h2>
        <p className="text-[13.5px] text-ink-muted">Print the declaration, sign it by hand and give it to HR. They scan it and file the original. Your signed copy appears here once they have.</p>
        {files.length === 0 ? (
          <p className="text-[13.5px] text-ink-subtle">No signed copy filed yet.</p>
        ) : (
          <ul className="grid gap-1">
            {files.map((f) => (
              <li key={f.id} className="text-[13.5px]">
                <a href={f.url ?? undefined} target="_blank" rel="noreferrer" className="font-semibold text-[#2441BA] underline-offset-2 hover:underline [overflow-wrap:anywhere]">{f.fileName}</a>
                <span className="text-ink-subtle"> · filed {fmtDate(f.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </HrPage>
  );
}
