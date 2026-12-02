import Link from "next/link";
import type { Route } from "next";
import { ArrowLeft } from "lucide-react";
import { DashboardHeader } from "@/components/layout/header";
import { requireSalaryPage } from "@/lib/auth/salary-access";
import { localDateString } from "@/lib/format";
import { listReportEmployees } from "@/lib/salary/employee-report";
import { EmployeeReportPicker } from "@/components/salary/admin/employee-report-picker";
import { PAGE_GROUND } from "@/components/attendance/overview/theme";
import { NAVY, SLATE, SURFACE } from "@/components/salary/ui";

export const dynamic = "force-dynamic";

/**
 * Employee Salary Report — the admin's starting point: choose an employee to
 * open their salary report. Same access as the Salary page (requireSalaryPage: HR and Salary module + the Salary section permission).
 */
export default async function EmployeeSalaryReportIndex() {
  await requireSalaryPage();
  const month = localDateString("Asia/Kolkata").slice(0, 7);
  const people = await listReportEmployees();
  return (
    <>
      <DashboardHeader generatedAt={new Date()} title="HR and Salary ▸ Salary ▸ Employee report" fullWidth />
      <div style={{ background: PAGE_GROUND }}>
        <main className="w-full px-6 pt-4 pb-10 max-md:px-4 lg:px-8 grid grid-cols-[minmax(0,1fr)] gap-4 emp-compact-page">
          <section className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-4 py-3.5" style={SURFACE} aria-labelledby="emp-report-title">
            <div className="min-w-0">
              <Link href={"/salary" as Route} className="inline-flex items-center gap-1 text-[12.5px] font-semibold hover:text-[#0B4FB8]" style={{ color: SLATE }}>
                <ArrowLeft size={13} aria-hidden /> Salary
              </Link>
              <h1 id="emp-report-title" className="mt-0.5" style={{ color: NAVY }}>
                Employee Salary Report
              </h1>
              <p className="mt-1 text-[12.5px]" style={{ color: SLATE }}>
                Choose an employee to see their pay, deductions and day-by-day attendance for a month.
              </p>
            </div>
            <EmployeeReportPicker employees={people} selectedId={null} month={month} />
          </section>
        </main>
      </div>
    </>
  );
}
