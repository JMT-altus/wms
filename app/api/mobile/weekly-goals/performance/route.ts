import { NextResponse } from "next/server";
import { authenticateMobileRequest, MOBILE_CORS } from "@/lib/auth/mobile";
import { employeeRankings, globalStarOf, performerOf, weekWiseTrend } from "@/lib/queries/weekly-goals";
import { formatWeekShort } from "@/lib/weekly-goals/week";

// Node runtime (Firebase Admin + database) and always dynamic (per-request auth).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: MOBILE_CORS });
}

/**
 * GET /api/mobile/weekly-goals/performance — the Weekly Goals Performance
 * Dashboard for the JMT mobile app. Read-only.
 *
 * The same queries as app/(app)/weekly-goals/dashboard/page.tsx: Star of the
 * Month (tasks, goals, attendance and incentives), the Performer of the
 * Week / Month / Year, the org-wide leaderboards, and the 8-week average —
 * the team's for an admin, the person's own otherwise. The person comes from
 * the phone's verified Firebase token.
 */
export async function GET(req: Request) {
  const auth = await authenticateMobileRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: MOBILE_CORS });
  }
  const me = auth.employee;

  const [trend, weekRanks, monthRanks, yearRanks, performerWeek, performerMonth, performerYear, starMonth] = await Promise.all([
    weekWiseTrend({ weeks: 8, employeeId: me.isAdmin ? undefined : me.id }),
    employeeRankings("week"),
    employeeRankings("month"),
    employeeRankings("year"),
    performerOf("week"),
    performerOf("month"),
    performerOf("year"),
    globalStarOf("month"),
  ]);

  return NextResponse.json(
    {
      me: { id: me.id, isAdmin: me.isAdmin },
      trendScope: me.isAdmin ? "Team" : "Your",
      trend: trend.map((p) => ({ ...p, label: formatWeekShort(p.weekStart) })),
      rankings: { week: weekRanks, month: monthRanks, year: yearRanks },
      performers: { week: performerWeek, month: performerMonth, year: performerYear },
      starOfMonth: starMonth,
    },
    { headers: MOBILE_CORS },
  );
}
