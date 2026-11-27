import { NextResponse } from "next/server";
import { authenticateMobileRequest, MOBILE_CORS } from "@/lib/auth/mobile";
import { loadDashboardData } from "@/lib/queries/dashboard";
import { parseFilters } from "@/lib/filters";
import { viewerFor } from "@/lib/auth/task-visibility";
import { getStatusDisplayMap } from "@/lib/queries/status-display";

// Node runtime (Firebase Admin + database) and always dynamic (per-request auth).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: MOBILE_CORS });
}

/**
 * GET /api/mobile/wms-dashboard?<the web dashboard's filters> — the full WMS
 * dashboard data for the phone, computed exactly as the web page computes it,
 * with the same row-level visibility for the signed-in person. Read-only.
 */
export async function GET(req: Request) {
  const auth = await authenticateMobileRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: MOBILE_CORS });
  }
  const params: Record<string, string> = {};
  new URL(req.url).searchParams.forEach((value, key) => {
    params[key] = value;
  });
  const filters = parseFilters(params);
  // The viewer is the person the phone authenticated, not the browser session.
  const [data, statusDisplay] = await Promise.all([
    loadDashboardData(filters, { viewer: await viewerFor(auth.employee) }),
    getStatusDisplayMap(),
  ]);
  // The same status names the web dashboard shows (set in Admin → Status).
  const statusLabels = Object.fromEntries(Object.entries(statusDisplay).map(([k, v]) => [k, v.label]));
  return NextResponse.json({ ...data, statusLabels, me: { name: auth.employee.name } }, { headers: MOBILE_CORS });
}
