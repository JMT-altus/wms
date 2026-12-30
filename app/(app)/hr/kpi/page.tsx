import { Target } from "lucide-react";
import { requireHrManagerPage } from "@/lib/hr/access";
import { loadStaff } from "@/lib/hr/self/data";
import { kpisFor } from "@/lib/hr/self/kpi-data";
import { quarterOf } from "@/lib/hr/self/scoring";
import { todayYmd } from "@/lib/dates";
import { HrPage } from "@/components/hr/page-shell";
import { card } from "@/components/hr/ui";
import { ParamSelect } from "@/components/hr/self/person-picker";
import { KpiBoard } from "./kpi-board";

export const dynamic = "force-dynamic";

export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  await requireHrManagerPage();
  const q = await searchParams;
  const now = quarterOf(todayYmd());
  const year = Number(q.year) >= 2000 && Number(q.year) <= 2100 ? Math.trunc(Number(q.year)) : now.year;
  const quarter = [1, 2, 3, 4].includes(Number(q.quarter)) ? Number(q.quarter) : now.quarter;
  const staff = (await loadStaff()).filter((s) => s.isActive);
  const person = staff.find((s) => s.id === q.employee);
  const keep: Record<string, string> = { year: String(year), quarter: String(quarter), ...(person ? { employee: person.id } : {}) };

  return (
    <HrPage title="KPI Management" subtitle="Assign quarterly KPIs and record the actuals. They drive the incentive dimension of the appraisal.">
      <div className={`${card} flex flex-wrap items-end gap-3 p-4`}>
        <ParamSelect path="/hr/kpi" params={keep} name="employee" label="Employee" value={person?.id ?? ""} placeholder="Select an employee..."
          options={staff.map((s) => ({ value: s.id, label: s.name }))} />
        <ParamSelect path="/hr/kpi" params={keep} name="year" label="Year" value={String(year)}
          options={[now.year + 1, now.year, now.year - 1, now.year - 2].map((y) => ({ value: String(y), label: String(y) }))} />
        <ParamSelect path="/hr/kpi" params={keep} name="quarter" label="Quarter" value={String(quarter)}
          options={[1, 2, 3, 4].map((n) => ({ value: String(n), label: `Q${n}` }))} />
      </div>
      {person ? (
        <KpiBoard key={`${person.id}-${year}-${quarter}`} employeeId={person.id} year={year} quarter={quarter} kpis={await kpisFor(person.id, year, quarter)} />
      ) : (
        <div className={`${card} grid justify-items-center gap-2 px-5 py-12 text-center`}>
          <span className="mb-1 grid h-14 w-14 place-items-center rounded-2xl bg-[#E3F1FF] text-[#2441BA]"><Target size={26} aria-hidden /></span>
          <p className="text-[15px] font-semibold text-ink-strong">Pick an employee to begin</p>
          <p className="text-[13px] text-ink-muted">Choose someone above to see and manage their KPIs for the selected quarter.</p>
        </div>
      )}
    </HrPage>
  );
}
