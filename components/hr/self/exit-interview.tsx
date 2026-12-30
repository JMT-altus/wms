import Link from "next/link";
import type { Route } from "next";
import { notFound } from "next/navigation";
import { desc, inArray } from "drizzle-orm";
import { ArrowLeft, ChevronRight, ClipboardCheck, MessageSquareText } from "lucide-react";
import { db } from "@/lib/db";
import { hrRecords } from "@/db/schema";
import { requireHrManagerPage } from "@/lib/hr/access";
import { latestRecord, loadStaff } from "@/lib/hr/self/data";
import { fmtDate } from "@/lib/dates";
import { HrPage } from "../page-shell";
import { badge, badgeTone, btnSecondary, card, cardHover } from "../ui";
import { ParamSelect } from "./person-picker";
import { ExitInterviewForm } from "./exit-interview-form";
import { HandoverForm } from "./handover-form";

const PATH = "/hr/exit/exit-interview-handover";
const FORMS = [
  { form: "interview", kind: "exit_interview", tag: "Annexure B", title: "Director Exit Interview", icon: MessageSquareText, blurb: "Structured questions, a standardized 5-point experience scale and open feedback, captured confidentially." },
  { form: "handover", kind: "handover", tag: "Annexure A", title: "Handover & Clearance Checklist", icon: ClipboardCheck, blurb: "Reporting Manager, IT and HR clearance items with per-function sign-off before full and final settlement." },
] as const;

export async function ExitInterviewPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  await requireHrManagerPage();
  const staff = await loadStaff();
  const person = staff.find((s) => s.id === searchParams.employee);
  const open = person ? FORMS.find((f) => f.form === searchParams.form) : undefined;

  if (person && open) {
    const record = await latestRecord(open.kind, person.id);
    const initial = (record?.data ?? {}) as Record<string, string>;
    return (
      <HrPage eyebrow={`HR · Exit · ${open.tag}`} title={open.title} subtitle={`${person.name}${record ? ` - ${record.status === "submitted" ? "submitted" : "draft"}` : ""}`}
        actions={<Link href={`${PATH}?employee=${person.id}` as Route} className={btnSecondary}><ArrowLeft size={15} aria-hidden /> Back to Exit Interview & Handover</Link>}>
        {open.form === "interview" && (
          <p className={`${card} border-l-4 !border-l-[#0CB0FB] p-4 text-[13.5px] text-ink-muted`}>
            <strong className="text-ink-strong">Confidentiality Note:</strong> The feedback provided here will be used solely to improve the Firm&apos;s work environment. It will not affect your relieving letter or final settlement.
          </p>
        )}
        <dl className={`${card} grid grid-cols-1 gap-x-6 gap-y-3 p-4 min-[420px]:grid-cols-2 lg:grid-cols-4`}>
          {[["Employee", person.name], ["Designation", person.designation || "-"], ["Manager", person.managerName || "-"], ["Form", `${open.title} · ${open.tag}`]].map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-subtle">{k}</dt>
              <dd className="mt-0.5 text-[14px] font-semibold text-ink-strong [overflow-wrap:anywhere]">{v}</dd>
            </div>
          ))}
        </dl>
        {open.form === "interview" ? (
          <ExitInterviewForm key={person.id} employeeId={person.id} people={staff.map((s) => ({ id: s.id, name: s.name }))}
            auto={{ designation: person.designation, manager_name: person.managerName }} initial={initial} />
        ) : (
          <HandoverForm key={person.id} employeeId={person.id} initial={{ ...initial }} />
        )}
      </HrPage>
    );
  }

  const recent = await db.select().from(hrRecords).where(inArray(hrRecords.kind, ["exit_interview", "handover"])).orderBy(desc(hrRecords.updatedAt)).limit(30);
  const names = new Map(staff.map((s) => [s.id, s.name]));

  return (
    <HrPage eyebrow="HR · Exit" title="Exit Interview & Handover">
      <div className={`${card} p-4`}>
        <ParamSelect path={PATH} name="employee" label="Departing Employee" value={person?.id ?? ""} placeholder="- Select employee -"
          options={staff.map((s) => ({ value: s.id, label: s.isActive ? s.name : `${s.name} (inactive)` }))} />
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {FORMS.map(({ form, tag, title, blurb, icon: Icon }, n) => {
          const body = (
            <>
              <div className="flex items-center gap-3">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl" style={n === 0 ? { background: "#E3F1FF", color: "#2441BA" } : { background: "#E9F3FF", color: "#006693" }}><Icon size={20} aria-hidden /></span>
                <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-subtle">{tag}</span>
              </div>
              <h2 className="mt-3 text-[16px] font-bold text-ink-strong">{title}</h2>
              <p className="mt-1 text-[13px] text-ink-muted">{blurb}</p>
              <p className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold" style={{ color: person ? "#2C4EE2" : "#889097" }}>
                {person ? "Open form" : "Select an employee"} <ChevronRight size={14} aria-hidden />
              </p>
            </>
          );
          return person ? (
            <Link key={form} href={`${PATH}?employee=${person.id}&form=${form}` as Route} className={`${card} ${cardHover} block p-5`}>{body}</Link>
          ) : (
            <div key={form} aria-disabled className={`${card} p-5 opacity-60`}>{body}</div>
          );
        })}
      </div>
      <section className={`${card} overflow-hidden`}>
        <h2 className="p-4 text-[11px] uppercase tracking-[0.14em] font-bold text-ink-subtle">Recent exit records</h2>
        {recent.length === 0 ? (
          <p className="px-4 pb-4 text-[13.5px] text-ink-muted">No exit records yet.</p>
        ) : (
          <ul>
            {recent.map((r) => {
              const f = FORMS.find((x) => x.kind === r.kind)!;
              return (
                <li key={r.id} className="border-t border-[#E1E6EB]">
                  <Link href={`${PATH}?employee=${r.employeeId ?? ""}&form=${f.form}` as Route} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[#F8FCFF] focus-visible:bg-[#F8FCFF] focus-visible:outline-none">
                    <f.icon size={16} aria-hidden className="shrink-0 text-ink-subtle" />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[14px] font-semibold text-ink-strong truncate">{names.get(r.employeeId ?? "") ?? "-"}</span>
                      <span className="block text-[12.5px] text-ink-subtle">{f.title} · {fmtDate(r.updatedAt)}</span>
                    </span>
                    <span className={`${badge} ${r.status === "submitted" ? badgeTone.green : badgeTone.amber}`}>{r.status === "submitted" ? "Submitted" : "Draft"}</span>
                    <ChevronRight size={15} aria-hidden className="text-ink-subtle" />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </HrPage>
  );
}
