import { notFound } from "next/navigation";
import { DashboardHeader } from "@/components/layout/header";
import { requireUser } from "@/lib/auth/current";
import { canOpenSlip, canViewOwnSalary, MY_SALARY_PERMISSION } from "@/lib/auth/salary-access";
import { getRun } from "@/lib/queries/salary";
import { getOrgSettings } from "@/lib/queries/org-settings";
import { templateForRun } from "@/lib/queries/salary-slip-templates";
import { buildSlipModel } from "@/lib/salary/slip-model";
import { SalaryStatement } from "@/components/salary/my/statement";
import { SALARY_GROUND as PAGE_GROUND } from "@/components/salary/ui";

export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One salary statement (View slip). An employee may open only their OWN run, with
 * Salary Slip Access; the Salary section any run (the same rule as the PDF payslip route). Anyone else's
 * is a 404, not a 403, so the URL reveals nothing about whether a run exists.
 * Laid out by the salary slip template in force for the run — the same one, and
 * the same model, the PDF uses.
 */
export default async function SalaryStatementPage({
  params,
  searchParams,
}: {
  params: Promise<{ runId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireUser();
  const { runId } = await params;
  // `?from=salary-slip` only chooses the back link; the access rule is unchanged.
  const fromSlip = (await searchParams).from === "salary-slip";
  if (!UUID_RE.test(runId)) notFound();
  const run = await getRun(runId);
  // Your own run with Salary Slip Access, or anyone's with Salary section access (the Salary report's View slip opens this page).
  if (!run || !(await canOpenSlip(me, run.employeeId))) notFound();
  // "Back to My Salary" only for someone who can open it.
  const toSlip = fromSlip || !(await canViewOwnSalary(me, MY_SALARY_PERMISSION));
  const back =
    run.employeeId !== me.id
      ? { href: `/salary?month=${run.month}`, label: "Back to Salary" }
      : toSlip
        ? { href: `/salary-slip?month=${run.month}`, label: "Back to Salary Slip" }
        : { href: `/my-salary?month=${run.month}`, label: "Back to My Salary" };
  const [{ template }, org] = await Promise.all([templateForRun(run.createdAt), getOrgSettings()]);
  const model = buildSlipModel(run, template, { orgCompanyName: org.companyName });
  return (
    <>
      <div className="print:hidden">
        <DashboardHeader generatedAt={new Date()} title="Employees ▸ Salary statement" fullWidth />
      </div>
      <div style={{ background: PAGE_GROUND }} className="print:![background:#fff]">
        <main className="w-full px-6 pt-6 pb-10 max-md:px-4 lg:px-8 print:p-0">
          <SalaryStatement runId={run.id} model={model} backHref={back.href} backLabel={back.label} />
        </main>
      </div>
    </>
  );
}
