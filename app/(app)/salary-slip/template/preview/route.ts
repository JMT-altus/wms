import { z } from "zod";
import { getCapability } from "@/lib/auth/capability";
import { canAccessModule } from "@/lib/auth/module-access";
import { getOrgSettings } from "@/lib/queries/org-settings";
import { SlipTemplateSchema } from "@/lib/salary/slip-template";
import { buildSlipModel, sampleSlipRun } from "@/lib/salary/slip-model";
import { renderSalarySlipPdf } from "@/lib/salary/slip-pdf";

/**
 * POST /salary-slip/template/preview — the template being edited, as a PDF, BEFORE it is saved. Drawn with invented
 * sample figures, never anyone's salary. Only for someone who may edit the template (the sensitive
 * `salary.slip.template` permission and the Employees module), checked from the signed session; nothing is saved.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ template: SlipTemplateSchema, month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/) }).strict();
const MAX_BODY = 1_200_000;

export async function POST(request: Request): Promise<Response> {
  try {
    const proof = await getCapability("salary.slip.template");
    if (!proof || !(await canAccessModule("employees"))) return Response.json({ error: "You don't have the permission to preview the salary slip template." }, { status: 403 });
    const text = await request.text();
    if (text.length > MAX_BODY) return Response.json({ error: "That template is too large." }, { status: 413 });
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch {
      return Response.json({ error: "That template couldn't be read." }, { status: 400 });
    }
    const p = Body.safeParse(json);
    if (!p.success) return Response.json({ error: p.error.issues[0]?.message ?? "That template couldn't be read." }, { status: 400 });
    const org = await getOrgSettings();
    const model = buildSlipModel(sampleSlipRun(p.data.month), p.data.template, { orgCompanyName: org.companyName });
    const pdf = await renderSalarySlipPdf(model, { title: "Salary slip template — preview (sample figures)" });
    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: { "content-type": "application/pdf", "content-disposition": 'inline; filename="salary-slip-template-preview.pdf"', "cache-control": "no-store" },
    });
  } catch (err) {
    // Anything unexpected (reading the session or settings, drawing the PDF) is answered in words with a reference to
    // find in the log — never an unexplained error page. Nothing is saved either way.
    const ref = crypto.randomUUID().slice(0, 8);
    console.error(`[salary-slip] template preview failed (ref ${ref})`, err instanceof Error ? err.message : err);
    return Response.json({ error: `The preview couldn't be made. Nothing was saved. If it keeps failing, give an administrator the reference ${ref}.` }, { status: 500 });
  }
}
