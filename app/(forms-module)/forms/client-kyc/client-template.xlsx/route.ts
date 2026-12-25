import { canAccessModule } from "@/lib/auth/module-access";
import { listClientBulkOptions } from "@/lib/queries/client-bulk-options";
import { buildClientTemplateWorkbook } from "@/lib/forms/client-template-workbook";

/**
 * GET /forms/client-kyc/client-template.xlsx
 *
 * The Bulk Import sheet's Template button. An .xlsx rather than a CSV
 * because the point of it is the dropdowns: every option-backed column
 * arrives with a data-validation list built from the live masters, so the
 * file opens in Google Sheets or Excel with the sales roster, customer
 * types, products and admin-managed lists already in it.
 *
 * Every column the import reads, always (see buildClientTemplateWorkbook).
 * It used to take the Bulk Import sheet's current columns as `cols`, so the
 * default download carried only the ten standard ones; any `cols` an old link
 * still sends is ignored. This is the blank template only — the customers on
 * screen, in this same layout, come from the sibling clients-data.xlsx route
 * ("Download data in template format").
 *
 * The guard is explicit even though `(forms-module)/forms/layout.tsx` already
 * calls `requireModuleAccess`: a route handler is not wrapped by the layout, so
 * inheriting that guard is an illusion — the same note the sibling
 * export.xlsx route carries.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request): Promise<Response> {
  if (!(await canAccessModule("forms"))) {
    return new Response("Forbidden", { status: 403 });
  }

  const { options } = await listClientBulkOptions();
  const buffer = await buildClientTemplateWorkbook(options);

  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": 'attachment; filename="client-master-template.xlsx"',
      "cache-control": "no-store",
    },
  });
}
