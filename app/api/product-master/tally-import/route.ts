import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { db } from "@/lib/db";
import { getCurrentEmployee } from "@/lib/auth/current";
import { rateLimitOrError } from "@/lib/rate-limit";
import { parseTallyWorkbook } from "@/lib/products/tally-parse";
import { applyImport, previewImport, StalePreviewError } from "@/lib/products/tally-apply";
import type { ImportPlan } from "@/lib/products/tally-plan";
import type { ImportLine } from "@/components/masters/product-master/tally-import-dialog";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Vercel refuses a request much over 4 MB, so say so ourselves. */
const MAX_BYTES = 4 * 1024 * 1024;
const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

function lines(plan: ImportPlan): ImportLine[] {
  return [
    ...plan.conflicts.map((n) => ({ action: "Conflict" as const, name: n.name, detail: n.reason })),
    ...plan.rejected.map((n) => ({ action: "Rejected" as const, name: n.name, detail: n.reason })),
    ...plan.skipped.map((n) => ({ action: "Skipped" as const, name: n.name, detail: n.reason })),
    ...plan.keptEdits.map((n) => ({ action: "Kept edit" as const, name: n.name, detail: n.reason })),
    ...plan.warnings.map((n) => ({ action: "Warning" as const, name: n.name, detail: n.reason })),
    ...plan.update.map((u) => ({
      action: "Update" as const,
      name: String(u.set.name ?? plan.records.find((r) => r.productId === u.id)?.applied.name ?? u.id),
      detail: [...Object.keys(u.set), ...Object.keys(u.sku?.set ?? {}).map((k) => `SKU ${k}`)].join(", ") || "SKU added",
    })),
    ...plan.create.map((p) => ({ action: "Create" as const, name: String(p.name), detail: p.code })),
  ];
}

export async function POST(request: Request) {
  const me = await getCurrentEmployee();
  if (!me?.isActive || !me.isAdmin) return fail("Only an admin can import from Tally.", 403);
  // A form on another site must not be able to start an import with this cookie.
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin && new URL(origin).host !== host) return fail("Forbidden", 403);
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return fail(limited.error, 429);

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return fail("Choose a file to import.");
  if (!/\.xlsx?$/i.test(file.name)) return fail("The file must be an Excel workbook (.xlsx).");
  if (file.size > MAX_BYTES) return fail("That file is over 4 MB. Export the stock items alone, or ask for it to be imported by script.");

  let wb;
  try {
    wb = parseTallyWorkbook(XLSX, new Uint8Array(await file.arrayBuffer()));
  } catch {
    return fail("That file couldn't be read as an Excel workbook.");
  }
  if (wb.errors.length) return fail(wb.errors.join(" "));
  if (wb.items.length > 20000) return fail("That file has more than 20,000 items.");

  try {
    if (form!.get("mode") !== "apply") {
      const { plan, summary, fingerprint } = await previewImport(db, wb);
      return NextResponse.json({ summary, fingerprint, sheets: wb.sheets, lines: lines(plan) });
    }
    const fingerprint = String(form!.get("fingerprint") ?? "");
    if (!fingerprint) return fail("Preview the file before importing it.");
    const { plan, summary } = await applyImport(db, wb, { actorId: me.id, fileName: file.name, expectFingerprint: fingerprint });
    for (const p of ["/masters/products", "/master-setup/products", "/master-setup"]) revalidatePath(p);
    return NextResponse.json({ summary, sheets: wb.sheets, lines: lines(plan) });
  } catch (err) {
    if (err instanceof StalePreviewError) return fail(err.message, 409);
    console.error("[tally product import]", err);
    return fail("The import failed and nothing was changed. If this is a new installation, check that migration 0149 is applied.", 500);
  }
}
