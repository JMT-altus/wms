import { getCurrentEmployee } from "@/lib/auth/current";
import { canAccessModule } from "@/lib/auth/module-access";
import { buildVendorWorkbook } from "@/lib/vendors/vendor-workbook";

/**
 * GET /master-setup/vendor-master/vendor-template.xlsx — the blank Vendor Master import template: the 463 Tally
 * headings in order, and a "How to fill this in" sheet. Admins with the Forms module, as the screen: a route handler is
 * not wrapped by the Master Setup layout's guard, so it checks for itself.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(): Promise<Response> {
  const me = await getCurrentEmployee();
  if (!me || !me.isActive) return new Response("Please sign in again.", { status: 401 });
  if (!me.isAdmin || !(await canAccessModule("forms"))) return new Response("Forbidden", { status: 403 });
  const buffer = await buildVendorWorkbook();
  return new Response(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="vendor-import-template.xlsx"`,
      "cache-control": "no-store",
    },
  });
}
