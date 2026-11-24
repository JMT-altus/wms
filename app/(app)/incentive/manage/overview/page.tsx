import { requireUser } from "@/lib/auth/current";
import { incentiveCalcRights } from "@/lib/auth/incentive-calc";
import { todayIST } from "@/lib/queries/incentive-calc";
import { fPending, monthSummaries, programOptions, rangeMonthSummaries } from "@/lib/queries/incentive-manage";
import { readPeriod } from "@/lib/incentives/period-range";
import { NoCalcAccess } from "@/components/admin/master/incentive-rules/no-calc-access";
import { ManageHeader } from "@/components/incentive/manage/manage-ui";
import { ManageOverview, type OverviewCategory } from "@/components/incentive/manage/overview";

export const dynamic = "force-dynamic";

/**
 * Incentive Tracker → Incentive Management → Overview: every category's month for a programme — rules in force,
 * source data (as the latest calculation found it), calculation, Incentive Approval, release and payment. Reads only;
 * needs an Incentive Calculation right, checked here on the server (as on every category screen).
 *
 * A custom date range (period=range&from=&to=) shows every calendar month it touches, each exactly as calculated —
 * a month is never split or prorated (lib/incentives/period-range.ts). The month view is unchanged.
 */
export default async function IncentiveOverviewPage({ searchParams }: { searchParams: Promise<{ program?: string; month?: string; period?: string; from?: string; to?: string }> }) {
  const me = await requireUser();
  const rights = await incentiveCalcRights(me);
  if (!rights.view)
    return (
      <main className="mx-auto max-w-[1280px] px-10 max-md:px-4 pt-8 pb-16">
        <ManageHeader section="overview" />
        <NoCalcAccess />
      </main>
    );
  const sp = await searchParams;
  const today = todayIST();
  const period = readPeriod(sp, today);
  const programs = await programOptions();
  const program = programs.find((p) => p.id === sp.program) ?? programs[0] ?? null;
  if (period.kind === "range") {
    const months = program ? await rangeMonthSummaries(program, period.range.months, rights) : [];
    return (
      <main className="mx-auto max-w-[1280px] px-10 max-md:px-4 pt-8 pb-16">
        <ManageOverview programs={programs} programId={program?.id ?? null} month={period.range.months[0]!} today={today} categories={[]} f={null} showPayouts={rights.payouts} range={{ range: period.range, months: months as { month: string; categories: OverviewCategory[] }[] }} />
      </main>
    );
  }
  const month = period.month;
  const [categories, f] = program ? await Promise.all([monthSummaries(program, month, rights), fPending()]) : [[], null];
  return (
    <main className="mx-auto max-w-[1280px] px-10 max-md:px-4 pt-8 pb-16">
      <ManageOverview programs={programs} programId={program?.id ?? null} month={month} today={today} categories={categories} f={f} showPayouts={rights.payouts} periodError={period.kind === "invalid" ? period.error : null} />
    </main>
  );
}
