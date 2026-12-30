import { FileSpreadsheet, FileText } from "lucide-react";
import { HrPage } from "@/components/hr/page-shell";
import { card } from "@/components/hr/ui";
import { requireAdmin } from "@/lib/auth/current";
import { requireModuleAccess } from "@/lib/auth/module-access";
import { getMonthDashboard } from "@/lib/queries/attendance-status";
import { localDateString } from "@/lib/format";
import { AttendanceDashboardTable } from "@/components/attendance/dashboard/dashboard-table";
import { AttendanceMonthSelector } from "@/components/attendance/dashboard/month-selector";

export const dynamic = "force-dynamic";

/** Default reporting timezone — "today" for the live-row grading. The
 *  per-employee query still reads each employee's own tz internally. */
const DEFAULT_TZ = "Asia/Kolkata";

interface PageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/** Parse `?y=&m=`; fall back to the current month in the reporting tz. */
function resolveMonth(
  sp: Record<string, string | string[] | undefined>,
  todayISO: string,
): { year: number; month: number } {
  const [cy, cm] = todayISO.split("-").map(Number);
  const rawY = typeof sp.y === "string" ? Number(sp.y) : NaN;
  const rawM = typeof sp.m === "string" ? Number(sp.m) : NaN;
  const year =
    Number.isInteger(rawY) && rawY >= 2000 && rawY <= 2100 ? rawY : (cy ?? 2026);
  const month =
    Number.isInteger(rawM) && rawM >= 1 && rawM <= 12 ? rawM : (cm ?? 1);
  return { year, month };
}

export default async function AttendanceDashboardPage({ searchParams }: PageProps) {
  const sp = await searchParams;
  // HR and Salary → Attendance Report (moved from Employees at the same URL). Checked here as well as in the shared
  // layout, so an in-app link can't skip it: the HR and Salary module, then admin — the report's existing rule.
  await requireModuleAccess("hr");
  await requireAdmin();

  const todayISO = localDateString(DEFAULT_TZ);
  const { year, month } = resolveMonth(sp, todayISO);

  let rows: Awaited<ReturnType<typeof getMonthDashboard>>;
  let loadError = false;
  try {
    rows = await getMonthDashboard(year, month, todayISO);
  } catch (err) {
    console.error("[attendance/dashboard] load failed", err);
    rows = [];
    loadError = true;
  }

  return (
    <HrPage eyebrow="Admin · Attendance" title="Attendance Dashboard" subtitle="Monthly per-person summary. Click a row to see the daily log.">
        {/* One toolbar: the month on the left, the month-scoped actions on the right. */}
        <div className={`${card} flex flex-wrap items-center justify-between gap-2.5 p-3`}>
          <AttendanceMonthSelector year={year} month={month} />
          <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:[&>a]:flex-1 max-sm:[&>a]:justify-center">
            {/* Task A7 — month-scoped report exports. Plain links: the routes
                respond with an attachment Content-Disposition. */}
            <a href={`/attendance/export.xlsx?y=${year}&m=${month}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D7DFE7] bg-white px-3 text-[13px] font-semibold text-[#012143] shadow-[0_1px_2px_rgba(1,33,67,0.05)] transition-colors hover:border-[#0076D9] hover:text-[#0055A1] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#0076D9]/20">
              <FileSpreadsheet size={14} strokeWidth={2.2} className="text-[#0076D9]" />
              Export Excel
            </a>
            <a href={`/attendance/export.pdf?y=${year}&m=${month}`} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D7DFE7] bg-white px-3 text-[13px] font-semibold text-[#012143] shadow-[0_1px_2px_rgba(1,33,67,0.05)] transition-colors hover:border-[#0076D9] hover:text-[#0055A1] focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-[#0076D9]/20">
              <FileText size={14} strokeWidth={2.2} className="text-[#0076D9]" />
              Export PDF
            </a>
            <button
              type="button"
              disabled
              title="Coming in Phase 2"
              className="inline-flex h-9 cursor-not-allowed items-center gap-1.5 rounded-lg border border-dashed border-[#D7DFE7] bg-[#F5F8FC] px-3 text-[13px] font-semibold text-[#93A4B8]"
            >
              Generate Salary
              <span className="rounded bg-[#E1E6EB] px-1 py-px text-[9.5px] font-bold uppercase tracking-wide text-[#62758A]">Phase 2</span>
            </button>
          </div>
        </div>

        {loadError ? (
          <div
            className="rounded-section bg-surface-card border border-hairline p-10 text-center"
            style={{ boxShadow: "0 14px 32px -20px rgba(0, 118, 217, 0.16), 0 2px 6px -2px rgba(10, 24, 42, 0.06)" }}
          >
            <p className="font-bold text-ink-strong" style={{ fontSize: 18 }}>
              Could not load the attendance dashboard.
            </p>
            <p className="mt-2 font-semibold text-ink-muted" style={{ fontSize: 15 }}>
              Please refresh in a moment.
            </p>
          </div>
        ) : (
          <AttendanceDashboardTable rows={rows} year={year} month={month} />
        )}
    </HrPage>
  );
}
