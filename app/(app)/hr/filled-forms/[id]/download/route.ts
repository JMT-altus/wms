import { requireUser } from "@/lib/auth/current";
import { canManageHr } from "@/lib/hr/access";
import { recordPdf } from "@/lib/hr/admin/pdf";
import { loadForm } from "@/lib/hr/admin/records";
import { safeName } from "@/lib/hr/admin/zip";
import { fmtDate } from "@/lib/dates";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const me = await requireUser();
  // Route handlers skip layouts, so the guard has to run here.
  if (!(await canManageHr(me))) return new Response("Forbidden", { status: 403 });
  const source = new URL(req.url).searchParams.get("source") === "candidate" ? "candidate" : "record";
  const form = await loadForm(source, (await params).id);
  if (!form) return new Response("Not found", { status: 404 });
  const pdf = await recordPdf({ title: form.title, subtitle: `${form.person} · ${fmtDate(form.when)}`, lines: form.lines });
  const name = safeName(`${form.person} - ${form.title}`).replace(/[^\x20-\x7e]/g, "_");
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="${name}.pdf"`, "Cache-Control": "private, no-store" },
  });
}
