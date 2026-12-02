import { NextResponse } from "next/server";
import { APPROVAL_STATUSES, PENDING_STATUSES, PRIORITY_LABELS, TASK_PRIORITIES, TASK_STATUSES, isDeprecatedStatus } from "@/db/enums";
import { authenticateMobileRequest, MOBILE_CORS } from "@/lib/auth/mobile";
import { nextStatusesFor, type ActorRole } from "@/lib/auth/status-transitions";
import { viewerFor } from "@/lib/auth/task-visibility";
import { listActiveClientNames } from "@/lib/queries/clients";
import { listActiveDepartmentNames } from "@/lib/queries/departments";
import { listEmployeeOptions } from "@/lib/queries/employees";
import { getStatusDisplayMap } from "@/lib/queries/status-display";
import { listDistinctSubjects, listTasks } from "@/lib/queries/tasks";
import { parseTaskFilters } from "@/lib/task-filters";

// Node runtime (Firebase Admin + database) and always dynamic (per-request auth).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: MOBILE_CORS });
}

/** The Initiator Status filter's labels — the same as app/(app)/tasks/page.tsx. */
const APPROVAL_LABELS: Record<(typeof APPROVAL_STATUSES)[number], string> = {
  approved: "Approved",
  not_approved: "Not Approved",
  cancelled: "Cancelled",
  transferred: "Transferred",
};

/**
 * GET /api/mobile/task-list?<the web Tasks page's query> — the WMS Tasks list for
 * the JMT mobile app. Read-only.
 *
 * Built exactly as app/(app)/tasks/page.tsx builds it: the same query string
 * (parseTaskFilters, with the same "non-admins default to their own tasks"
 * rule), the same listTasks query and the same row visibility. The one
 * difference is where the person comes from: the phone's verified Firebase
 * token (authenticateMobileRequest), never anything the phone sends — any user
 * id in the query is only ever a filter inside what that person may see.
 *
 * Grouping, sorting, paging, search and the summary counts are done by the app
 * from these rows, as the web table does in the browser.
 */
export async function GET(req: Request) {
  const auth = await authenticateMobileRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: MOBILE_CORS });
  }
  const me = auth.employee;

  const params: Record<string, string> = {};
  new URL(req.url).searchParams.forEach((value, key) => {
    params[key] = value;
  });
  // The web page's own call: non-admins default to "assigned to me" when no ?emp= is set.
  const filters = parseTaskFilters(params, /*archived*/ false, { defaultDoerId: me.isAdmin ? undefined : me.id });

  const [rows, employees, subjects, clients, departments, statusDisplay] = await Promise.all([
    listTasks(filters, { viewer: await viewerFor(me) }),
    listEmployeeOptions(),
    listDistinctSubjects(),
    listActiveClientNames(),
    listActiveDepartmentNames(),
    getStatusDisplayMap(),
  ]);

  // Which statuses this person may move each task to — the rule the mobile status endpoint enforces.
  const roleFor = (r: { doerId: string | null; initiatorId: string; createdById: string | null }): ActorRole =>
    me.isAdmin ? "admin" : r.doerId === me.id ? "doer" : r.initiatorId === me.id ? "initiator" : r.createdById === me.id ? "creator" : "stranger";

  return NextResponse.json(
    {
      me: { id: me.id, isAdmin: me.isAdmin },
      filters: {
        start: filters.startDate ? filters.startDate.toISOString().slice(0, 10) : null,
        end: filters.endDate ? filters.endDate.toISOString().slice(0, 10) : null,
        assigneeMode: filters.assigneeMode,
        doerIds: filters.doerIds,
        statuses: filters.statuses,
        archived: filters.archived,
      },
      tasks: rows.map((r) => ({ ...r, allowedTransitions: nextStatusesFor(r.status, roleFor(r)) })),
      statusDisplay,
      pendingStatuses: PENDING_STATUSES,
      statusOptions: [
        ...TASK_STATUSES.filter((s) => !isDeprecatedStatus(s)).map((s) => ({ value: s as string, label: statusDisplay[s]?.label ?? s })),
        // The web's pseudo-status: shows archived tasks (parseTaskFilters → archived).
        { value: "archived", label: "Archived" },
      ],
      approvalOptions: APPROVAL_STATUSES.map((s) => ({ value: s as string, label: APPROVAL_LABELS[s] })),
      options: {
        employees: employees.map((e) => ({ id: e.id, name: e.name })),
        clients,
        departments,
        subjects,
        priorities: TASK_PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABELS[p] })),
      },
    },
    { headers: MOBILE_CORS },
  );
}
