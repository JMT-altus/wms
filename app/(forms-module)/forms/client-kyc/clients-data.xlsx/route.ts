import { z } from "zod";
import { getCurrentEmployee } from "@/lib/auth/current";
import { canAccessModule } from "@/lib/auth/module-access";
import { listClientBulkOptions } from "@/lib/queries/client-bulk-options";
import { listClientTemplateRows } from "@/lib/queries/client-template-data";
import { buildClientTemplateWorkbook } from "@/lib/forms/client-template-workbook";
import { IMPORT_MAX_ROWS } from "@/lib/forms/client-import-plan";

/**
 * POST /forms/client-kyc/clients-data.xlsx  { ids: string[] }
 *
 * "Download data in template format": the customers the Customer Master is
 * showing under its current filters, in the bulk-import template — the same
 * 52 headings and the same dropdowns — so they can be corrected offline and
 * uploaded again.
 *
 * The screen's filters run in the browser, so it sends the ids it is showing
 * (up to 5,000) rather than the filters. Each id is read again here; only
 * complete Customer Master records come back.
 *
 * POST, not GET: 5,000 ids do not fit in a URL. The guard is explicit, as on
 * the sibling template and export routes: a route handler is not wrapped by
 * the Forms layout's guard.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ ids: z.array(z.string().uuid()).min(1).max(IMPORT_MAX_ROWS) });

export async function POST(request: Request): Promise<Response> {
  const me = await getCurrentEmployee();
  if (!me || !me.isActive) return new Response("Please sign in again.", { status: 401 });
  if (!(await canAccessModule("forms"))) return new Response("Forbidden", { status: 403 });

  let parsed;
  try {
    parsed = Body.safeParse(await request.json());
  } catch {
    return new Response("Send the customers to download as { ids: [...] }.", { status: 400 });
  }
  if (!parsed.success) {
    return new Response(`Send between 1 and ${IMPORT_MAX_ROWS} customer ids.`, { status: 400 });
  }

  const [{ options }, rows] = await Promise.all([
    listClientBulkOptions(),
    listClientTemplateRows(parsed.data.ids),
  ]);
  const buffer = await buildClientTemplateWorkbook(options, rows);

  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="customer-master-data-${stamp}.xlsx"`,
      "cache-control": "no-store",
    },
  });
}
