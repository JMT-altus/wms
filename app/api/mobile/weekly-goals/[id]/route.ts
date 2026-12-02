import { NextResponse } from "next/server";
import { authenticateMobileRequest, MOBILE_CORS } from "@/lib/auth/mobile";
import { rateLimitOrError } from "@/lib/rate-limit";
import {
  carryOverWeeklyGoalAs,
  deleteWeeklyGoalAs,
  editWeeklyGoalAs,
  setWeeklyGoalIncentiveAs,
  setWeeklyGoalPctAs,
} from "@/lib/weekly-goals/mutations";
import { goalError, revalidateGoalPages } from "../http";

// Node runtime (Firebase Admin + database) and always dynamic (per-request auth).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: MOBILE_CORS });
}

/**
 * POST /api/mobile/weekly-goals/<id> — change one goal from the JMT mobile app.
 * Body: { op, ...fields }, where op is one of the web board's actions:
 *   edit        { client?, subject?, priority?, incentive?, kpi?, targetDone?, explanation?, linkUrl? }
 *   pct         { pctDone }                       % done (Actual), 0–100
 *   carry-over  { keepProgress?, toWeekStart? }   copy into a later week
 *   delete      {}
 *   incentive   { incentive, amount }             admin only
 * Each runs the same code as the web action (lib/weekly-goals/mutations.ts):
 * only the goal's owner or an admin may write it, and the web's messages come
 * back unchanged. The person is the one the phone's Firebase token verifies.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticateMobileRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: MOBILE_CORS });
  }
  const me = { id: auth.employee.id, isAdmin: auth.employee.isAdmin };
  const { id } = await ctx.params;
  const body = (await req.json().catch(() => null)) as ({ op?: unknown } & Record<string, unknown>) | null;
  if (!body || typeof body.op !== "string") return goalError("Invalid input");
  const { op, ...fields } = body;
  const hooks = { afterWrite: revalidateGoalPages };

  try {
    let res: { ok: true; id?: string } | { ok: false; error: string };
    switch (op) {
      case "edit":
        res = await editWeeklyGoalAs(me, { ...fields, id } as never, hooks);
        break;
      case "pct":
        res = await setWeeklyGoalPctAs(me, { id, pctDone: fields.pctDone } as never, hooks);
        break;
      case "carry-over":
        res = await carryOverWeeklyGoalAs(me, { id, keepProgress: fields.keepProgress, toWeekStart: fields.toWeekStart } as never, hooks);
        break;
      case "delete":
        res = await deleteWeeklyGoalAs(me, { id }, hooks);
        break;
      case "incentive": {
        // The web action rate-limits this one.
        const limited = rateLimitOrError(me.id, "write");
        if (limited) return goalError(limited.error);
        res = await setWeeklyGoalIncentiveAs(me, { id, incentive: fields.incentive === true, amount: Number(fields.amount) }, hooks);
        break;
      }
      default:
        return goalError("Unknown action");
    }
    if (!res.ok) return goalError(res.error);
    return NextResponse.json(res.id ? { ok: true, id: res.id } : { ok: true }, { headers: MOBILE_CORS });
  } catch {
    // e.g. a carry-over week like 2026-13-45 that passes the shape check but is not a date.
    return goalError("Must be a yyyy-mm-dd date");
  }
}
