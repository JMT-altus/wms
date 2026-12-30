import { requireUser } from "@/lib/auth/current";
import { canOpenSlip } from "@/lib/auth/salary-access";
import { getRun } from "@/lib/queries/salary";
import { getOrgSettings } from "@/lib/queries/org-settings";
import { templateForRun } from "@/lib/queries/salary-slip-templates";
import { buildSlipModel } from "@/lib/salary/slip-model";
import { renderSalarySlipPdf } from "@/lib/salary/slip-pdf";

/**
 * GET /salary/payslip/[runId]
 *
 * The salary slip of one run as an A4 PDF — Download PDF. Laid out by the salary slip template in force for the run, from
 * the same model View slip shows (lib/salary/slip-model.ts), so the two match; every figure is the run's own stored value.
 * Authorization: an employee may fetch their OWN run with Salary Slip Access; anyone else's needs the Salary section access
 * (HR and Salary module + the hr.salary.access permission — which every admin has unless denied).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(_request: Request, { params }: { params: Promise<{ runId: string }> }): Promise<Response> {
  let me;
  try {
    me = await requireUser();
  } catch {
    return new Response("Forbidden", { status: 403 });
  }

  const { runId } = await params;
  if (!UUID_RE.test(runId)) return new Response("Not found", { status: 404 });
  const run = await getRun(runId);
  if (!run) return new Response("Not found", { status: 404 });

  // Authorization: the run's own employee with Salary Slip Access, OR Salary section access.
  if (!(await canOpenSlip(me, run.employeeId))) {
    return new Response("Forbidden", { status: 403 });
  }

  const [{ template }, org] = await Promise.all([templateForRun(run.createdAt), getOrgSettings()]);
  const model = buildSlipModel(run, template, { orgCompanyName: org.companyName });
  const buf = await renderSalarySlipPdf(model, { downloadedBy: me.name, downloadedAt: new Date(), title: `Salary Slip — ${run.employeeName} — ${run.month}` });

  const safeName = run.employeeName.replace(/[^A-Za-z0-9]+/g, "") || "employee";
  return new Response(new Uint8Array(buf), {
    status: 200,
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="payslip-${safeName}-${run.month}.pdf"`,
      "cache-control": "no-store",
    },
  });
}
