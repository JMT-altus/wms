import { requireUser } from "@/lib/auth/current";
import { incentiveCalcRights } from "@/lib/auth/incentive-calc";
import { todayIST } from "@/lib/queries/incentive-calc";
import { monthSummaries, programOptions, rangeMonthSummaries } from "@/lib/queries/incentive-manage";
import { readPeriod } from "@/lib/incentives/period-range";
import type { OverviewCategory } from "@/components/incentive/manage/overview";
import { NoCalcAccess } from "@/components/admin/master/incentive-rules/no-calc-access";
import { ManageHeader } from "@/components/incentive/manage/manage-ui";
import { ManageCalculate } from "@/components/incentive/manage/calculate";
import { CALC_STATUSES } from "@/components/incentive/manage/options";
import { categoryParam, choiceParam, monthParam } from "@/components/incentive/manage/params";

export const dynamic = "force-dynamic";

/**
 * Incentive Tracker → Incentive Management → Calculate Incentives: Categories A–G for a programme and month, each
 * opening its own Calculation screen (/incentive/category-a, /incentive/category-b, /incentive/category/c…g) — the same
 * screens, engines and permission checks as before. Reads only; needs an Incentive Calculation right.
 */
export default async function CalculateIncentivesPage({ searchParams }: { searchParams: Promise<{ program?: string; month?: string; category?: string; status?: string; period?: string; from?: string; to?: string }> }) {
  const me = await requireUser();
  const rights = await incentiveCalcRights(me);
  if (!rights.view)
    return (
      <main className="mx-auto max-w-[1280px] px-10 max-md:px-4 pt-8 pb-16">
        <ManageHeader section="calculate" />
        <NoCalcAccess />
      </main>
    );
  const sp = await searchParams;
  const today = todayIST();
  // The month exactly as before (monthParam's rule); a custom date range only with period=range (readPeriod).
  const period = readPeriod(sp, today);
  const month = period.kind === "range" ? period.range.months[0]! : monthParam(sp.month, today);
  const programs = await programOptions();
  const program = programs.find((p) => p.id === sp.program) ?? programs[0] ?? null;
  const filters = { category: categoryParam(sp.category), status: choiceParam(sp.status, CALC_STATUSES, "") || null };
  if (period.kind === "range") {
    const months = program ? await rangeMonthSummaries(program, period.range.months, rights) : [];
    return (
      <main className="mx-auto max-w-[1280px] px-10 max-md:px-4 pt-8 pb-16">
        <ManageCalculate programs={programs} programId={program?.id ?? null} month={month} today={today} {...filters} categories={[]} range={{ range: period.range, months: months as { month: string; categories: OverviewCategory[] }[] }} />
      </main>
    );
  }
  const categories = program ? await monthSummaries(program, month, rights) : [];
  return (
    <main className="mx-auto max-w-[1280px] px-10 max-md:px-4 pt-8 pb-16">
      <ManageCalculate programs={programs} programId={program?.id ?? null} month={month} today={today} {...filters} categories={categories} periodError={period.kind === "invalid" ? period.error : null} />
    </main>
  );
}
