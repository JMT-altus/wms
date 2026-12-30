import Link from "next/link";
import type { Route } from "next";
import { notFound } from "next/navigation";
import { GraduationCap } from "lucide-react";
import { requireUser } from "@/lib/auth/current";
import { canAccessModule } from "@/lib/auth/module-access";
import { canManageHr } from "@/lib/hr/access";
import { filesWithUrls, latestRecord, loadStaff } from "@/lib/hr/self/data";
import { ONBOARDING_SPEC } from "@/lib/hr/self/onboarding-spec";
import { fmtDate } from "@/lib/dates";
import { HrPage } from "../page-shell";
import { badge, badgeTone, btnSecondary, card } from "../ui";
import { ParamSelect } from "./person-picker";
import { EmployeeAvatar } from "../admin/person-avatar";

export async function InductionPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const me = await requireUser();
  if (!(await canAccessModule("hr"))) notFound();
  const manager = await canManageHr(me);
  const staff = await loadStaff();
  const id = searchParams.employee || me.id;
  if (id !== me.id && !manager) notFound();
  const person = staff.find((s) => s.id === id);
  if (!person) notFound();
  const record = await latestRecord("onboarding", id);
  const data = (record?.data ?? {}) as Record<string, unknown>;
  const files = record ? await filesWithUrls(record.id) : [];
  const submitted = record?.status === "submitted";
  const formHref = `/hr/post-appointment/onboarding-form${id === me.id ? "" : `?employee=${id}`}` as Route;

  const show = (v: unknown, isFile: boolean) => {
    if (!isFile) return String(v);
    const f = files.find((x) => x.id === v);
    return f?.url ? <a className="font-semibold text-[#2441BA] underline-offset-2 hover:underline" href={f.url} target="_blank" rel="noreferrer">{f.fileName}</a> : "File attached";
  };

  const sections = ONBOARDING_SPEC.sections.map((s) => {
    const rows: Array<[string, React.ReactNode]> = [];
    if (s.repeat) {
      const list = Array.isArray(data[s.repeat.key]) ? (data[s.repeat.key] as Record<string, string>[]) : [];
      list.forEach((row, i) => {
        for (const f of s.fields) if (row[f.key]) rows.push([`${s.repeat!.itemLabel} ${i + 1} ${f.label}`, row[f.key]]);
      });
    } else {
      for (const f of s.fields) if (!f.compute && data[f.key]) rows.push([f.label, show(data[f.key], f.type === "file")]);
    }
    return { id: s.id, title: s.title, rows };
  }).filter((s) => s.rows.length > 0);

  return (
    <HrPage
      eyebrow="HR · During Employment"
      title="Induction"
      subtitle="What each person told us when they joined."
      actions={<Link href="/training/induction" className={btnSecondary}><GraduationCap size={15} aria-hidden /> Induction training</Link>}
    >
      {manager && (
        <div className={`${card} p-4`}>
          <ParamSelect path="/hr/during-employment/induction" name="employee" label="Employee" value={id}
            options={staff.filter((s) => s.isActive || s.id === id).map((s) => ({ value: s.id, label: s.name }))} />
        </div>
      )}
      <div className={`${card} flex flex-wrap items-center gap-4 p-4 sm:p-5`} style={{ backgroundImage: "linear-gradient(120deg, #F0F8FF 0%, #FFFFFF 45%, #F4FAFF 100%)" }}>
        <EmployeeAvatar name={person.name} url={null} size="lg" />
        <div className="min-w-0 flex-1 basis-[200px]">
          <div className="text-[18px] font-bold text-ink-strong [overflow-wrap:anywhere]">{person.name}</div>
          <div className="text-[13px] text-ink-muted">{[person.designation, person.department].filter(Boolean).join(" · ")}</div>
          <span className={`mt-2 ${badge} ${submitted ? badgeTone.green : record ? badgeTone.amber : badgeTone.grey}`}>
            {submitted ? `Onboarding submitted · ${fmtDate(record.submittedAt)}` : record ? "Onboarding in draft" : "Onboarding not started"}
          </span>
        </div>
      </div>
      {sections.length === 0 && (
        <div className={`${card} px-5 py-10 text-center text-[14px] text-ink-muted`}>
          No onboarding answers yet. <Link href={formHref} className="font-semibold text-[#2441BA] underline-offset-2 hover:underline">Open the onboarding form</Link>
        </div>
      )}
      {sections.map((s, i) => (
        <section key={s.id} className={`${card} p-4 sm:p-5`}>
          <h2 className="flex items-center gap-2.5 text-[15px] font-bold text-ink-strong">
            <span aria-hidden className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-[#E3F1FF] text-[11.5px] font-bold text-[#2441BA]">{i + 1}</span>
            {s.title}
          </h2>
          <dl className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
            {s.rows.map(([k, v]) => (
              <div key={k} className="min-w-0">
                <dt className="text-[11px] uppercase tracking-[0.12em] font-bold text-ink-subtle">{k}</dt>
                <dd className="mt-0.5 text-[14px] text-ink-strong break-words whitespace-pre-wrap">{v}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      <p className="text-[12.5px] text-ink-subtle">
        Read-only, pulled live from the onboarding form. Corrections are made on <Link href={formHref} className="font-semibold text-[#2441BA] underline-offset-2 hover:underline">the onboarding form itself</Link>.
      </p>
    </HrPage>
  );
}
