import { z } from "zod";
import { requireHrManager } from "@/lib/hr/access";
import { designProblem, LetterDesignSchema } from "@/lib/hr/letters/design";
import { renderLetterPdf } from "@/lib/hr/letters/pdf";
import { LETTER_TEMPLATES } from "@/lib/hr/letters/templates";
import { todayYmd } from "@/lib/dates";

/** POST: the letter template being edited, as a PDF, before it is saved. HR managers only; nothing is stored. */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ key: z.string().max(60), entity: z.string().min(1).max(200), design: LetterDesignSchema });

export async function POST(request: Request): Promise<Response> {
  try {
    await requireHrManager();
  } catch {
    return Response.json({ error: "You don't have permission to preview letter templates." }, { status: 403 });
  }
  const text = await request.text();
  if (text.length > 1_200_000) return Response.json({ error: "That template is too large." }, { status: 413 });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return Response.json({ error: "That template couldn't be read." }, { status: 400 });
  }
  const p = Body.safeParse(json);
  const template = p.success ? LETTER_TEMPLATES[p.data.key] : undefined;
  if (!p.success || !template) return Response.json({ error: "That template couldn't be read." }, { status: 400 });
  const problem = designProblem(p.data.design);
  if (problem) return Response.json({ error: problem }, { status: 400 });
  try {
    const pdf = await renderLetterPdf(p.data.design, { entity: p.data.entity, today: todayYmd(), title: template.title });
    return new Response(new Uint8Array(pdf), { headers: { "content-type": "application/pdf", "content-disposition": 'inline; filename="letter-preview.pdf"', "cache-control": "no-store" } });
  } catch (err) {
    console.error("[hr] letter preview failed", err instanceof Error ? err.message : err);
    return Response.json({ error: "The preview couldn't be made. Nothing was saved." }, { status: 500 });
  }
}
