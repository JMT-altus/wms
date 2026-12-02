import { NextResponse } from "next/server";
import { PRIORITY_LABELS, TASK_PRIORITIES } from "@/db/enums";
import { authenticateMobileRequest, MOBILE_CORS } from "@/lib/auth/mobile";
import { rateLimitOrError } from "@/lib/rate-limit";
import { listActiveClientNames } from "@/lib/queries/clients";
import { listActiveSubjectNames } from "@/lib/queries/subjects";
import { getEmployeeCriteria, listGoalEmployees, listGoalsForWeek, listWeeklyGoals } from "@/lib/queries/weekly-goals";
import { createWeeklyGoalAs } from "@/lib/weekly-goals/mutations";
import { currentWeekStart, formatWeekLabel, mondayOf, nextWeekStart, prevWeekStart, weekEnd } from "@/lib/weekly-goals/week";
import { goalError, revalidateGoalPages } from "./http";

// Node runtime (Firebase Admin + database) and always dynamic (per-request auth).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: MOBILE_CORS });
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const validDay = (s: string) => YMD.test(s) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime()) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
const iso = (d: Date | null) => (d ? d.toISOString() : null);

/**
 * GET /api/mobile/weekly-goals?week=<yyyy-mm-dd>&emp=<all|employee id> — the WMS
 * Weekly Goals planner for the JMT mobile app. Read-only.
 *
 * Built exactly as app/(app)/weekly-goals/page.tsx builds it: the week is the
 * Monday (IST) of ?week= or of today; a non-admin is always locked to their own
 * goals whatever ?emp= says; an admin defaults to the whole team ("all") and may
 * pick one person. The person comes from the phone's verified Firebase token.
 * Each row says whether this person may change it (owner or admin, the rule the
 * write endpoints enforce).
 */
export async function GET(req: Request) {
  const auth = await authenticateMobileRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: MOBILE_CORS });
  }
  const me = auth.employee;
  const sp = new URL(req.url).searchParams;

  const thisWeek = currentWeekStart();
  const weekParam = sp.get("week");
  if (weekParam !== null && !validDay(weekParam)) {
    return NextResponse.json({ error: "Invalid week", message: "Invalid week" }, { status: 400, headers: MOBILE_CORS });
  }
  const weekStart = mondayOf(weekParam ?? thisWeek);

  // Scope: non-admins are always locked to themselves. Admins default to the
  // whole-team overview ("all") and may drill into one person.
  const empParam = sp.get("emp");
  const scopeEmp = me.isAdmin ? empParam ?? "all" : me.id;
  if (scopeEmp !== "all" && !UUID.test(scopeEmp)) {
    return NextResponse.json({ error: "Invalid team member", message: "Invalid team member" }, { status: 400, headers: MOBILE_CORS });
  }

  const [employees, clientOptions, subjectOptions] = await Promise.all([
    listGoalEmployees(),
    listActiveClientNames(),
    listActiveSubjectNames(),
  ]);
  const rows = scopeEmp === "all" ? await listGoalsForWeek(weekStart) : await listWeeklyGoals({ employeeId: scopeEmp, weekStart });
  // The criteria card shows for a specific person (yourself, or the admin's pick).
  const criteria = scopeEmp === "all" ? null : await getEmployeeCriteria(scopeEmp);

  return NextResponse.json(
    {
      me: { id: me.id, isAdmin: me.isAdmin },
      week: {
        start: weekStart,
        end: weekEnd(weekStart),
        label: formatWeekLabel(weekStart),
        prev: prevWeekStart(weekStart),
        next: nextWeekStart(weekStart),
        thisWeek,
        isCurrent: weekStart === thisWeek,
      },
      scope: scopeEmp,
      // The team-member picker is the admin's (the web shows it to admins only).
      employees: me.isAdmin ? employees : [],
      rows: rows.map((r) => ({
        ...r,
        pctUpdatedAt: iso(r.pctUpdatedAt),
        updatedAt: iso(r.updatedAt),
        canEdit: me.isAdmin || r.employeeId === me.id,
      })),
      criteria: criteria
        ? { employeeId: scopeEmp, name: criteria.name, criteria: criteria.criteria, kra: criteria.kra, isSomeoneElse: scopeEmp !== me.id }
        : null,
      // A goal can be added when one person is in view (the web's Add row).
      canAdd: scopeEmp !== "all",
      clientOptions,
      subjectOptions,
      priorities: TASK_PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABELS[p] })),
    },
    { headers: MOBILE_CORS },
  );
}

/**
 * POST /api/mobile/weekly-goals — add one goal (the web's Add row). Body: the
 * web form's fields { employeeId, weekStart, client, subject, priority,
 * incentive, kpi, targetDone, explanation?, linkUrl? }. Runs the same code as the
 * web action: a non-admin's goal is always filed against themselves, the week
 * snaps to its Monday, and the validator's messages come back unchanged.
 */
export async function POST(req: Request) {
  const auth = await authenticateMobileRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: MOBILE_CORS });
  }
  const me = auth.employee;
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return goalError(limited.error);

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return goalError("Invalid input");
  try {
    const res = await createWeeklyGoalAs({ id: me.id, isAdmin: me.isAdmin }, body as never, { afterWrite: revalidateGoalPages });
    if (!res.ok) return goalError(res.error);
    return NextResponse.json({ ok: true, id: res.id }, { headers: MOBILE_CORS });
  } catch {
    // A week like 2026-13-45 passes the shape check but is not a date.
    return goalError("Must be a yyyy-mm-dd date");
  }
}
