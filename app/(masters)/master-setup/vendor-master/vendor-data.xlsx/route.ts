import { z } from "zod";
import { getCurrentEmployee } from "@/lib/auth/current";
import { canAccessModule } from "@/lib/auth/module-access";
import { listVendorTemplateRows } from "@/lib/queries/vendor-master";
import { vendor0146 } from "@/lib/vendors/vendor-0146";
import { vendorTallyRow } from "@/lib/vendors/vendor-clean";
import { VENDOR_IMPORT_MAX_ROWS } from "@/lib/vendors/vendor-import-plan";
import { buildVendorWorkbook } from "@/lib/vendors/vendor-workbook";

/**
 * POST /master-setup/vendor-master/vendor-data.xlsx  { ids: string[] }
 *
 * "Download data in template format": the vendors the screen is showing under its current search and filters, in the
 * 463 template columns — main fields and every other Tally field — ready to correct and upload again. Uploading it
 * unchanged changes nothing. The screen filters in the browser, so it sends the ids it shows; each is read again here.
 * Admins with the Forms module only: the file carries full bank account numbers.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const Body = z.object({ ids: z.array(z.string().uuid()).min(1).max(VENDOR_IMPORT_MAX_ROWS) });

export async function POST(request: Request): Promise<Response> {
  const me = await getCurrentEmployee();
  if (!me || !me.isActive) return new Response("Please sign in again.", { status: 401 });
  if (!me.isAdmin || !(await canAccessModule("forms"))) return new Response("Forbidden", { status: 403 });
  if (!(await vendor0146())) return new Response("This download starts once migration 0146 is applied.", { status: 409 });

  let parsed;
  try {
    parsed = Body.safeParse(await request.json());
  } catch {
    return new Response("Send the vendors to download as { ids: [...] }.", { status: 400 });
  }
  if (!parsed.success) return new Response(`Send between 1 and ${VENDOR_IMPORT_MAX_ROWS} vendor ids.`, { status: 400 });

  const rows = await listVendorTemplateRows(parsed.data.ids);
  const buffer = await buildVendorWorkbook(rows.map((r) => vendorTallyRow(r as unknown as Record<string, string | number | boolean | null>, r.tallyData)));
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="vendor-master-data-${stamp}.xlsx"`,
      "cache-control": "no-store",
    },
  });
}
