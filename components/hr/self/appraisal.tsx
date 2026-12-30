import Link from "next/link";
import type { Route } from "next";
import { Award } from "lucide-react";
import { requireHrManagerPage } from "@/lib/hr/access";
import { loadStaff, recordsOf } from "@/lib/hr/self/data";
import { kpisFor } from "@/lib/hr/self/kpi-data";
import { kpiAttainment, quarterOf, type Scores } from "@/lib/hr/self/scoring";
import { todayYmd } from "@/lib/dates";
import { HrPage, HR_GRADIENT } from "../page-shell";
import { card } from "../ui";
import { ParamSelect } from "./person-picker";
import { Scorecard } from "./scorecard";

const PATH = "/hr/appraisal-letters/appraisal";

export async function AppraisalPage({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  await requireHrManagerPage();
  const now = quarterOf(todayYmd());
  const year = Number(searchParams.year) >= 2000 && Number(searchParams.year) <= 2100 ? Math.trunc(Number(searchParams.year)) : now.year;
  const quarter = [1, 2, 3, 4].includes(Number(searchParams.quarter)) ? Number(searchParams.quarter) : now.quarter;
  const staff = (await loadStaff()).filter((s) => s.isActive);
  const departments = [...new Set(staff.map((s) => s.department).filter(Boolean))].sort();
  const dept = departments.includes(searchParams.dept ?? "") ? searchParams.dept! : "";
  const person = staff.find((s) => s.id === searchParams.employee);

  const period = { year: String(year), quarter: String(quarter) };
  const keep: Record<string, string> = { ...period, ...(dept ? { dept } : {}), ...(person ? { employee: person.id } : {}) };
  const chip = (value: string, text: string) => (
    <Link key={text} href={`${PATH}?${new URLSearchParams({ ...period, ...(value ? { dept: value } : {}) })}` as Route}
      aria-current={dept === value ? "true" : undefined}
      className={`inline-flex h-9 shrink-0 items-center whitespace-nowrap rounded-full border px-3.5 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#5982FF]/25 ${dept === value ? "border-transparent text-white shadow-[0_6px_14px_-8px_rgba(44,78,226,0.7)]" : "border-[#E1E6EB] bg-white text-ink-strong hover:border-[#CDD7E3] hover:bg-[#EEF2F6]"}`}
      style={dept === value ? { background: HR_GRADIENT } : undefined}>
      {text}
    </Link>
  );

  let scorecard: React.ReactNode = (
    <div className={`${card} grid justify-items-center gap-2 px-5 py-12 text-center`}>
      <span className="mb-1 grid h-14 w-14 place-items-center rounded-2xl bg-[#E9F3FF] text-[#006693]"><Award size={26} aria-hidden /></span>
      <p className="text-[15px] font-semibold text-ink-strong">Pick a person to open their live scorecard.</p>
      <p className="text-[13px] text-ink-muted">KPI drives the incentive · Self and Manager advise · Management is the final score.</p>
    </div>
  );
  if (person) {
    const [records, kpis] = await Promise.all([recordsOf("appraisal", person.id), kpisFor(person.id, year, quarter)]);
    const record = records.find((r) => r.data.year === year && r.data.quarter === quarter);
    const finalized = record?.status === "submitted";
    // A finalized score keeps the KPI figure it was finalized with.
    const kpi = finalized && typeof record.data.kpi === "number" ? record.data.kpi : kpiAttainment(kpis);
    scorecard = (
      <Scorecard key={`${person.id}-${year}-${quarter}-${record?.status ?? "new"}`} employeeId={person.id} name={person.name}
        detail={[person.designation, person.department].filter(Boolean).join(" · ")} year={year} quarter={quarter}
        initial={(record?.data.scores as Scores | undefined) ?? {}} kpi={kpi} kpis={kpis} finalized={finalized} />
    );
  }

  return (
    <HrPage eyebrow="Performance" title="Appraisal"
      subtitle="One scorecard per person per quarter: KPIs drive the incentive, and Management&apos;s rating is final.">
      <div className={`${card} grid grid-cols-[minmax(0,1fr)] gap-3 p-4`}>
        <div className="no-scrollbar -mx-1 flex gap-1.5 overflow-x-auto px-1 py-1 sm:flex-wrap sm:overflow-visible">
          {chip("", "All")}
          {departments.map((d) => chip(d, d))}
        </div>
        <div className="flex flex-wrap items-end gap-3 border-t border-[#E1E6EB] pt-3">
          <ParamSelect path={PATH} params={keep} name="year" label="Year" value={String(year)}
            options={[now.year + 1, now.year, now.year - 1, now.year - 2].map((y) => ({ value: String(y), label: String(y) }))} />
          <ParamSelect path={PATH} params={keep} name="quarter" label="Quarter" value={String(quarter)}
            options={[1, 2, 3, 4].map((q) => ({ value: String(q), label: `Q${q}` }))} />
          <ParamSelect path={PATH} params={keep} name="employee" label="Person" value={person?.id ?? ""} placeholder="Select a person..."
            options={staff.filter((s) => !dept || s.department === dept).map((s) => ({ value: s.id, label: s.name }))} />
        </div>
      </div>
      {scorecard}
    </HrPage>
  );
}
