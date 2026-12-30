import { IndianRupee } from "lucide-react";
import { DashboardHeader } from "@/components/layout/header";
import { SectionIcon } from "@/components/salary/section-icon";
import { canAccessSalarySection, canViewOwnSalary, requireOwnSalaryPage, MY_SALARY_PERMISSION, SALARY_SLIP_PERMISSION } from "@/lib/auth/salary-access";
import { localDateString } from "@/lib/format";
import { loadMySalary } from "@/lib/salary/my-salary";
import { attendanceCards, buildBreakdown, buildDailyReport, monthTitle, shiftMonthKey } from "@/lib/salary/daily-report";
import { MonthCalendar } from "@/components/attendance/overview/month-calendar";
import { SALARY_GROUND as PAGE_GROUND } from "@/components/salary/ui";
import { NAVY, SLATE } from "@/components/salary/ui";
import { NetPayCard } from "@/components/salary/my/net-pay-card";
import { BreakdownCard } from "@/components/salary/my/breakdown-card";
import { AttendanceSummaryCards } from "@/components/salary/my/attendance-cards";
import { DailySalaryReport } from "@/components/salary/my/daily-report";
import { SalaryHistoryCard } from "@/components/salary/my/history-card";
import { SalaryMonthPicker } from "@/components/salary/my/month-picker";
import { RecalculateButton } from "@/components/salary/my/recalculate-button";

export const dynamic = "force-dynamic";

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const PATH = "/my-salary";

/**
 * My Salary — the signed-in employee's own pay for one month: net pay and
 * payment state, how it was calculated, the attendance it rests on (counts,
 * calendar, day-by-day report) and the history of months. Every figure is the
 * server's: the employee is the verified session's and never an id from the
 * URL; the month is the only input (`?month=YYYY-MM`), clamped to the months
 * on record. Recalculating is HR's act, so that button appears for
 * administrators only (the action checks again).
 */
export default async function MySalaryPage({ searchParams }: PageProps) {
  const me = await requireOwnSalaryPage(MY_SALARY_PERMISSION);
  const sp = await searchParams;
  const today = localDateString(me.timezone || "Asia/Kolkata");
  const current = today.slice(0, 7);
  const raw = typeof sp.month === "string" ? sp.month : undefined;
  const month = raw && MONTH_RE.test(raw) && raw <= current ? raw : current;

  const data = await loadMySalary(me, month, today);
  const slipAccess = await canViewOwnSalary(me, SALARY_SLIP_PERMISSION);
  const title = monthTitle(month);
  const breakdown = data.run ? buildBreakdown(data.run) : null;
  const cards = data.attendance ? attendanceCards(data.attendance.summary) : null;
  const report = buildDailyReport(data.attendance?.days ?? [], data.year, data.monthNumber, today, data.run);

  const hrefFor = (m: string) => (m === current ? PATH : `${PATH}?month=${m}`);
  const prev = shiftMonthKey(month, -1);
  const next = shiftMonthKey(month, 1);
  const selector = <SalaryMonthPicker key={month} month={month} min={data.bounds.earliest} max={data.bounds.latest} />;
  // Recalculate is a Salary section action, so it is offered exactly to those the action accepts (admins by default).
  const action = (await canAccessSalarySection(me)) ? (
    <RecalculateButton month={month} employeeId={me.id} monthLabel={title} disabledReason={!data.profile.hasProfile ? "No salary profile (CTC) is set for your login." : undefined} />
  ) : undefined;

  return (
    <>
      <DashboardHeader generatedAt={new Date()} title="Employees ▸ My Salary" fullWidth />
      <div style={{ background: PAGE_GROUND }}>
        {/* Full width: the page uses everything after the sidebar, with responsive gutters and no centred cap. */}
        <main className="w-full px-6 pt-4 pb-10 max-md:px-4 lg:px-8 grid grid-cols-[minmax(0,1fr)] gap-4 emp-compact-page" data-testid="my-salary-main">
          {/* The title: heading and subtitle on the left, the (admin-only) recalculate action on the right — the same header as /salary. */}
          <section aria-labelledby="my-salary-title" data-testid="my-salary-title-panel" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 print:hidden">
            <div className="flex min-w-0 flex-1 basis-[320px] items-start gap-3">
              <SectionIcon icon={IndianRupee} tone="amber" />
              <div className="min-w-0">
                <h1 id="my-salary-title" className="text-ink-strong">My Salary</h1>
                <p className="mt-1 text-[13.5px] leading-relaxed text-ink-muted">Your monthly pay, deductions and attendance — visible only to you.</p>
              </div>
            </div>
            {action && <div className="flex justify-end max-md:w-full">{action}</div>}
          </section>

          <NetPayCard
            slipAccess={slipAccess}
            run={data.run}
            monthTitle={title}
            hasProfile={data.profile.hasProfile}
            designation={data.run?.designationName ?? data.profile.designationName}
            entity={data.run?.payingEntityName ?? data.profile.payingEntityName}
            stale={data.stale}
            selector={selector}
          />

          {breakdown && data.run && <BreakdownCard b={breakdown} source={data.run.source} />}

          <AttendanceSummaryCards a={cards} error={data.attendance === null} />

          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(340px,1fr)]">
            <MonthCalendar
              days={data.attendance?.days ?? []}
              year={data.year}
              month={data.monthNumber}
              today={today}
              prevHref={prev >= data.bounds.earliest ? hrefFor(prev) : null}
              nextHref={next <= data.bounds.latest ? hrefFor(next) : null}
              todayHref={hrefFor(current)}
              error={data.attendance === null}
            />
            <SalaryHistoryCard history={data.history} current={month} />
          </div>

          {data.attendance && <DailySalaryReport key={month} report={report} hasRun={Boolean(data.run)} today={today} perDayPaise={breakdown?.detail.perDayPaise ?? null} />}
        </main>
      </div>
    </>
  );
}
