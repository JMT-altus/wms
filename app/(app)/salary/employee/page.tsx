import Link from "next/link";
import type { Route } from "next";
import { ArrowLeft, UserSearch } from "lucide-react";
import { DashboardHeader } from "@/components/layout/header";
import { PageBanner } from "@/components/hr/page-banner";
import { requireSalaryPage } from "@/lib/auth/salary-access";
import { localDateString } from "@/lib/format";
import { listReportEmployees } from "@/lib/salary/employee-report";
import { EmployeeReportPicker } from "@/components/salary/admin/employee-report-picker";
import { SALARY_GROUND as PAGE_GROUND } from "@/components/salary/ui";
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
          <PageBanner
            eyebrow="Payroll"
            title="Employee Salary Report"
            headingId="emp-report-title"
            subtitle="Choose an employee to see their pay, deductions and day-by-day attendance for a month."
            back={
              <Link href={"/salary" as Route} className="mb-1 inline-flex items-center gap-1 text-[12.5px] font-semibold hover:text-[#0055A1]" style={{ color: SLATE }}>
                <ArrowLeft size={13} aria-hidden /> Salary
              </Link>
            }
            actions={<EmployeeReportPicker employees={people} selectedId={null} month={month} />}
          />
          <section className="grid justify-items-center gap-2 px-5 py-12 text-center" style={SURFACE}>
            <span className="mb-1 grid size-14 place-items-center rounded-2xl" style={{ background: "#E4F4FF", color: "#006693" }}>
              <UserSearch size={26} aria-hidden />
            </span>
            <p className="text-[15px] font-semibold" style={{ color: NAVY }}>
              {people.length === 0 ? "No employees to report on yet" : "Pick an employee to open their report"}
            </p>
            <p className="max-w-[46ch] text-[13px]" style={{ color: SLATE }}>
              Net pay and how it adds up, the month&apos;s attendance calendar, and every day&apos;s check-in, check-out and hours.
            </p>
          </section>
        </main>
      </div>
    </>
  );
}
