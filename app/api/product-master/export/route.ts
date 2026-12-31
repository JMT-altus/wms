import { getCurrentEmployee } from "@/lib/auth/current";
import { canAccessModule } from "@/lib/auth/module-access";
import { productFilters } from "@/lib/products/filters";
import { exportProducts } from "@/lib/queries/product-catalogue";

export const dynamic = "force-dynamic";

/** CSV of every product matching the screen's filters. */
export async function GET(request: Request) {
  const me = await getCurrentEmployee();
  if (!me?.isActive || !(await canAccessModule("masters"))) return new Response("Forbidden", { status: 403 });
  const rows = await exportProducts(productFilters(Object.fromEntries(new URL(request.url).searchParams)));
  const cell = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    // A leading = + - @ would be run as a formula by a spreadsheet.
    return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
  };
  const columns = [
    ["Code", "code"], ["Name", "name"], ["Category", "categoryName"], ["Stock Category", "stockCategoryName"], ["Brand", "brand"], ["HP", "hp"],
    ["Power Rating", "powerRating"], ["Flange", "flangeType"], ["KVH", "kvh"], ["HSN Code", "hsnCode"], ["Tally Item Name", "tallyName"],
    ["Alias", "alias"], ["Mailing Name", "mailingName"], ["Specification", "specification"], ["Description", "description"], ["Active", "isActive"],
  ] as const;
  const csv = [columns.map((c) => cell(c[0])).join(","), ...rows.map((r) => columns.map((c) => cell(r[c[1]])).join(","))].join("\r\n");
  return new Response(`﻿${csv}`, {
    headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": 'attachment; filename="product-master.csv"' },
  });
}
