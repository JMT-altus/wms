import Link from "next/link";
import { notFound } from "next/navigation";
import type { Route } from "next";
import { and, asc, desc, eq } from "drizzle-orm";
import { ArrowRight, CircleAlert, Download, FileText, Mail } from "lucide-react";
import { HrPage } from "@/components/hr/page-shell";
import { EmployeeAvatar } from "@/components/hr/admin/person-avatar";
import { AssetsAllocatedButton, PersonPicker, SkillsChecklist } from "@/components/hr/admin/person-controls";
import { badge, badgeTone, btnSecondary, card } from "@/components/hr/ui";
import { db } from "@/lib/db";
import { hrAssets, hrPolicies, hrPolicySignatures, hrRecords } from "@/db/schema";
import { requireHrManagerPage } from "@/lib/hr/access";
import { signedHrFileUrl } from "@/lib/hr/files";
import { filesFor, listPeople } from "@/lib/hr/admin/records";
import { dataLines, describeKind, labelsFor } from "@/lib/hr/admin/forms";
import { fmtDate } from "@/lib/dates";

export const dynamic = "force-dynamic";

const LETTERS = [
  ["Selection Letter", "Extend the role to the selected candidate.", "/hr/post-interview/selection-letter"],
  ["Appointment Letter", "The formal appointment on the letterhead.", "/hr/post-appointment/appointment-letter"],
  ["Compliance Acknowledgment", "Their written acknowledgment of firm rules.", "/hr/post-appointment/compliance-acknowledgment-letter"],
  ["End of Probation", "Confirm the employee after probation.", "/hr/post-appointment/end-of-probation-period"],
  ["Pre Employment Training", "Pre-employment training and evaluation.", "/hr/post-interview/pre-employment-training"],
] as const;

const DEFAULT_SKILLS = ["Typing Speed", "Google Drive", "Google Sheets", "Basic Excel", "Advanced Excel", "Power Point", "Chat GPT", "Claude", "Canva", "Video Editing", "Digital Marketing", "Drafting Skills"];

function Section({ n, title, hint, status, children }: { n: string; title: string; hint: string; status?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className={`${card} p-4 sm:p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="flex min-w-0 items-start gap-3">
          <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-xl bg-[#E3F1FF] text-[12.5px] font-bold tabular-nums text-[#2441BA]">{n}</span>
          <div className="min-w-0">
            <h2 className="text-[16px] font-bold text-ink-strong">{title}</h2>
            <p className="text-[13px] leading-snug text-ink-muted">{hint}</p>
          </div>
        </div>
        {status}
      </div>
      <div className="mt-4 grid grid-cols-[minmax(0,1fr)] gap-3 sm:pl-12">{children}</div>
    </section>
  );
}

const open = (href: string, text: string) => (
  <Link href={href as Route} className={`${btnSecondary} justify-self-start`}>{text} <ArrowRight size={14} aria-hidden /></Link>
);

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  await requireHrManagerPage();
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const everyone = await listPeople();
  const person = everyone.find((p) => p.id === id);
  if (!person) notFound();

  const [records, assets, policies, signatures] = await Promise.all([
    db.select().from(hrRecords).where(eq(hrRecords.employeeId, id)).orderBy(desc(hrRecords.updatedAt)),
    db.select().from(hrAssets).where(eq(hrAssets.issuedToId, id)).orderBy(asc(hrAssets.code)),
    db.select().from(hrPolicies).where(and(eq(hrPolicies.category, "firm"), eq(hrPolicies.status, "published"))).orderBy(asc(hrPolicies.title)),
    db.select().from(hrPolicySignatures).where(eq(hrPolicySignatures.employeeId, id)),
  ]);
  const forms = records.filter((r) => r.kind !== "person_file");
  const files = await filesFor(forms.map((r) => r.id));
  const links = new Map(await Promise.all(files.map(async (f) => [f.id, await signedHrFileUrl(f.storagePath)] as const)));

  const checklist = records.find((r) => r.kind === "person_file")?.data ?? {};
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const skills = strings(checklist.skills);
  const options = Array.isArray(checklist.skillOptions) ? strings(checklist.skillOptions) : DEFAULT_SKILLS;
  const allocatedAt = typeof checklist.assetsAllocatedAt === "string" ? checklist.assetsAllocatedAt : null;

  const onboarding = forms.find((r) => r.kind === "onboarding");
  const onboarded = onboarding?.status === "submitted";
  const signed = (p: (typeof policies)[number]) => signatures.some((s) => s.policyId === p.id && s.version === p.version);
  const unsigned = policies.filter((p) => !signed(p)).length;
  const exit = forms.filter((r) => r.kind === "exit_interview" || r.kind === "handover");
  const letters = forms.filter((r) => r.kind.startsWith("letter:"));

  const pending = [
    !onboarded && { text: "Onboarding form not submitted", href: "#s01" },
    !assets.length && !allocatedAt && { text: "Company assets not allocated", href: "#s03" },
    unsigned > 0 && { text: `${unsigned} ${unsigned === 1 ? "policy" : "policies"} pending signature`, href: "#s06" },
  ].filter((x): x is { text: string; href: string } => Boolean(x));

  return (
    <HrPage eyebrow="HR · Record" title={person.name} subtitle={[person.designation, person.department].filter(Boolean).join(" · ")} actions={<Link href="/hr/records" className={btnSecondary}>All people</Link>}>
      <div className={`${card} overflow-hidden`}>
        <div aria-hidden className="h-16 sm:h-20" style={{ background: "linear-gradient(120deg, #E3F1FF 0%, #EBF5FF 55%, #E8F3FF 100%)" }} />
        <div className="-mt-8 flex flex-wrap items-end gap-x-4 gap-y-3 px-4 pb-4 sm:px-5 sm:pb-5">
          <EmployeeAvatar name={person.name} url={person.avatarUrl} size="lg" />
          <div className="min-w-0 flex-1 basis-[200px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[17px] font-bold text-ink-strong [overflow-wrap:anywhere]">{person.name}</span>
              <span className={`${badge} ${person.isActive ? badgeTone.green : badgeTone.grey}`}>{person.isActive ? "Active" : "Former"}</span>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5 text-[13px] text-ink-muted"><Mail size={13} aria-hidden className="shrink-0" /><span className="break-all">{person.email}</span></div>
          </div>
          <div className="max-sm:w-full max-sm:[&>select]:!w-full"><PersonPicker value={id} people={everyone.map((p) => ({ id: p.id, name: p.name }))} /></div>
        </div>
        <dl className="grid grid-cols-2 border-t border-[#E1E6EB] sm:grid-cols-4">
          {[
            ["Onboarding", onboarded ? "Done" : onboarding ? "Draft" : "Not started", onboarded],
            ["Assets", allocatedAt ? "Allocated" : assets.length ? `${assets.length} issued` : "Pending", Boolean(allocatedAt || assets.length)],
            ["Policies signed", `${policies.length - unsigned} / ${policies.length}`, unsigned === 0],
            ["Saved forms", String(forms.length), true],
          ].map(([k, v, good]) => (
            <div key={k as string} className="border-[#E1E6EB] px-4 py-3 odd:border-r sm:border-r sm:last:border-r-0 max-sm:[&:nth-child(-n+2)]:border-b">
              <dt className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-subtle">{k}</dt>
              <dd className={`mt-0.5 text-[15px] font-bold tabular-nums ${good ? "text-ink-strong" : "text-[#006693]"}`}>{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      {pending.length > 0 && (
        <section className="rounded-2xl border border-[#B6E1FF] bg-[#F0F8FF] p-4 sm:p-5">
          <h2 className="flex items-center gap-2 text-[15px] font-bold text-[#006693]"><CircleAlert size={17} aria-hidden /> Pending · action needed</h2>
          <ul className="mt-2 flex flex-wrap gap-2">
            {pending.map((p) => (
              <li key={p.text}>
                <a href={p.href} className="inline-flex items-center gap-1.5 rounded-full border border-[#9CD7FF] bg-white px-3 py-1.5 text-[13px] font-semibold text-ink-strong transition-colors hover:bg-[#F8FCFF]">{p.text} <ArrowRight size={13} aria-hidden /></a>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div id="s01" className="scroll-mt-[calc(var(--app-header-h)+16px)]">
        <Section n="01" title="Onboarding Form" hint="The joining data form." status={<span className={`${badge} ${onboarded ? badgeTone.green : badgeTone.amber}`}>{onboarded ? `Done · ${fmtDate(onboarding!.submittedAt)}` : onboarding ? "Draft" : "Not started"}</span>}>
          {open(`/hr/post-appointment/onboarding-form?employee=${id}`, "Open onboarding form")}
        </Section>
      </div>

      <Section n="02" title="Official Email" hint="The address on this person's account.">
        <p className="flex items-center gap-2 text-[14px] font-semibold text-ink-strong"><Mail size={15} aria-hidden className="shrink-0 text-ink-subtle" /><a href={`mailto:${person.email}`} className="break-all underline-offset-2 hover:underline">{person.email}</a></p>
      </Section>

      <div id="s03" className="scroll-mt-[calc(var(--app-header-h)+16px)]">
        <Section n="03" title="Allocate Assets" hint="Hand over the laptop, access and kit, then mark it complete." status={<span className={`${badge} ${allocatedAt ? badgeTone.green : badgeTone.amber}`}>{allocatedAt ? `Allocated · ${fmtDate(new Date(allocatedAt))}` : "Pending"}</span>}>
          {assets.length === 0 ? (
            <p className="text-[13.5px] text-ink-muted">Nothing in the asset register is issued to this person.</p>
          ) : (
            <ul>{assets.map((a) => <li key={a.id} className="border-t border-[#E1E6EB] py-2 text-[13.5px] first:border-t-0 text-ink-strong">{a.code} · {a.assetName} {[a.make, a.model].filter(Boolean).join(" ")}</li>)}</ul>
          )}
          <div className="flex flex-wrap gap-2">
            {open("/hr/assets", "Asset Register")}
            <AssetsAllocatedButton employeeId={id} allocated={Boolean(allocatedAt)} />
          </div>
        </Section>
      </div>

      <Section n="04" title="Letters" hint="Open a letter already issued to this person, or compose a new one.">
        {letters.length > 0 && (
          <ul>{letters.map((r) => <li key={r.id} className="border-t border-[#E1E6EB] py-2 text-[13.5px] first:border-t-0"><Link href={`/hr/filled-forms/${r.id}` as Route} className="underline text-ink-strong">{r.title || describeKind(r.kind).form}</Link> <span className="text-ink-subtle">· {fmtDate(r.submittedAt ?? r.updatedAt)}</span></li>)}</ul>
        )}
        <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {LETTERS.map(([title, note, href]) => (
            <li key={href}><Link href={href as Route} className="group flex h-full items-start gap-2.5 rounded-xl border border-[#E1E6EB] p-3 transition-colors hover:border-[#BBCDF8] hover:bg-[#F4FAFF]"><FileText size={16} aria-hidden className="mt-0.5 shrink-0 text-[#2C4EE2]" /><span className="min-w-0"><span className="block text-[13.5px] font-bold text-ink-strong">{title}</span><span className="block text-[12px] leading-snug text-ink-muted">{note}</span></span></Link></li>
          ))}
        </ul>
        {open("/hr/post-appointment", "Browse all letters")}
      </Section>

      <Section n="05" title="Documents" hint="Files attached to this person's forms.">
        {files.length === 0 ? (
          <p className="text-[13.5px] text-ink-muted">No documents on file.</p>
        ) : (
          <ul>{files.map((f) => <li key={f.id} className="border-t border-[#E1E6EB] py-2 text-[13.5px] first:border-t-0">{links.get(f.id) ? <a href={links.get(f.id)!} target="_blank" rel="noreferrer" className="underline text-ink-strong">{f.fileName}</a> : <span>{f.fileName} (link unavailable)</span>}</li>)}</ul>
        )}
        <a href={`/hr/backup/${id}`} className={`${btnSecondary} justify-self-start`}><Download size={15} aria-hidden /> Download all records (ZIP)</a>
        <p className="text-[12.5px] text-ink-subtle">The ZIP has each filled form and letter as a PDF, plus the attached documents.</p>
      </Section>

      <div id="s06" className="scroll-mt-[calc(var(--app-header-h)+16px)]">
        <Section n="06" title="Policy Signatures" hint="Firm policies signed, and what is still pending." status={<span className={`${badge} ${unsigned ? badgeTone.amber : badgeTone.green}`}>{policies.length - unsigned} / {policies.length} signed</span>}>
          {policies.length === 0 ? (
            <p className="text-[13.5px] text-ink-muted">No firm policies are published.</p>
          ) : (
            <ul>{policies.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 border-t border-[#E1E6EB] py-2 text-[13.5px] first:border-t-0">
                <Link href={`/hr/policies/${p.id}` as Route} className="underline text-ink-strong">{p.title}</Link>
                <span className={`${badge} ${signed(p) ? badgeTone.green : badgeTone.amber}`}>{signed(p) ? "Signed" : "Pending"}</span>
              </li>
            ))}</ul>
          )}
        </Section>
      </div>

      <Section n="07" title="Exit & Handover" hint="Exit interview and handover clearance, once separation begins.">
        {exit.length === 0 ? (
          <p className="text-[13.5px] text-ink-muted">No exit process on file yet.</p>
        ) : (
          <ul>{exit.map((r) => <li key={r.id} className="text-[13.5px] text-ink-strong">{describeKind(r.kind).form} · {r.status === "submitted" ? "Submitted" : "Draft"} · {fmtDate(r.submittedAt ?? r.updatedAt)}</li>)}</ul>
        )}
        {open(`/hr/exit/exit-interview-handover?employee=${id}`, "Open Exit")}
      </Section>

      <Section n="08" title="Skills requirement checklist" hint="Tick what they can genuinely do. Add or remove options as the role needs.">
        <SkillsChecklist key={id} employeeId={id} skills={skills} options={options} />
      </Section>

      <Section n="09" title="Records" hint="Everything this person has filled. Open it to read the answers or correct them.">
        {forms.length === 0 && <p className="text-[13.5px] text-ink-muted">No saved forms yet.</p>}
        {forms.map((r) => {
          const info = describeKind(r.kind);
          const lines = dataLines(r.data, new Map(files.map((f) => [f.id, f.fileName])), labelsFor(r.kind));
          return (
            <details key={r.id} className="rounded-xl border border-[#E1E6EB] p-3 transition-colors open:bg-[#F8FCFF] hover:border-[#CDD7E3]">
              <summary className="cursor-pointer text-[14px] font-semibold text-ink-strong">
                {r.title || info.form} <span className="font-normal text-ink-subtle">· {info.section} · {fmtDate(r.submittedAt ?? r.updatedAt)}</span>{" "}
                <span className={`${badge} ${r.status === "submitted" ? badgeTone.green : badgeTone.amber}`}>{r.status === "submitted" ? "Submitted" : "Draft"}</span>
              </summary>
              <dl className="mt-2 grid gap-1">
                {lines.map((l, i) => (
                  <div key={i} className="text-[13px]" style={{ paddingLeft: l.depth * 14 }}>
                    {l.label && <dt className="inline font-semibold text-ink-soft">{l.label}{l.value ? ": " : ""}</dt>}
                    <dd className="inline whitespace-pre-wrap break-words text-ink-strong">{l.value}</dd>
                  </div>
                ))}
              </dl>
              <div className="mt-3 flex flex-wrap gap-2">
                {open(`/hr/filled-forms/${r.id}`, "View")}
                {info.href && open(`${info.href}?employee=${id}`, "Open & edit")}
              </div>
            </details>
          );
        })}
      </Section>
    </HrPage>
  );
}
