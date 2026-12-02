import { NextResponse } from "next/server";
import { PRIORITY_LABELS, TASK_PRIORITIES, TASK_STATUSES, isDeprecatedStatus } from "@/db/enums";
import { authenticateMobileRequest, MOBILE_CORS } from "@/lib/auth/mobile";
import { viewerFor } from "@/lib/auth/task-visibility";
import { goalColumn, resolveAdminColumnOrder, splitBySide, USER_COLUMN_ORDER } from "@/lib/kanban-columns";
import { listActiveClientNames } from "@/lib/queries/clients";
import { listActiveDepartmentNames } from "@/lib/queries/departments";
import { listEmployeeOptions } from "@/lib/queries/employees";
import { getOrgSettings } from "@/lib/queries/org-settings";
import { getStatusDisplayMap } from "@/lib/queries/status-display";
import { listBoardTasks, listDistinctSubjects } from "@/lib/queries/tasks";
import { listBoardGoals } from "@/lib/queries/weekly-goals";
import { parseTaskFilters } from "@/lib/task-filters";
import { isDoneLate } from "@/lib/task-late";
import { istYmd } from "@/lib/weekly-goals/week";

// Node runtime (Firebase Admin + database) and always dynamic (per-request auth).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: MOBILE_CORS });
}

/**
 * GET /api/mobile/task-board?<the web Kanban page's query> — the WMS Kanban
 * board for the JMT mobile app. Read-only.
 *
 * Built exactly as app/(app)/tasks/kanban/page.tsx builds it: the same query
 * string (parseTaskFilters, with the same "non-admins default to their own
 * tasks" rule), the same listBoardTasks query and row visibility, the same
 * weekly goals (listBoardGoals, locked to the person for non-admins), and the
 * same columns (an admin's configured order, everyone else the curated list),
 * split into the Doer and Initiator halves the board switches between. The one
 * difference is where the person comes from: the phone's verified Firebase
 * token, never anything the phone sends.
 *
 * Bucketing cards into columns, the search box and "Show more" are done by the
 * app from these rows, as the web board does in the browser.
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

  const [tasks, goals, statusDisplay, employees, org, subjects, clients, departments] = await Promise.all([
    listBoardTasks(filters, { viewer: await viewerFor(me) }),
    // Non-admins see only their own goals — the lock the web board applies.
    listBoardGoals(filters, me.isAdmin ? undefined : me.id),
    getStatusDisplayMap(),
    listEmployeeOptions(),
    getOrgSettings(),
    listDistinctSubjects(),
    listActiveClientNames(),
    listActiveDepartmentNames(),
  ]);

  // Admins see the admin-configurable order; everyone else the curated list.
  const columnOrder = me.isAdmin ? resolveAdminColumnOrder(org.boardColumnOrder) : USER_COLUMN_ORDER;
  // Today in IST, as the web page stamps it: overdue is decided against this.
  const today = istYmd(new Date());

  return NextResponse.json(
    {
      me: { id: me.id, isAdmin: me.isAdmin },
      filters: {
        start: filters.startDate ? filters.startDate.toISOString().slice(0, 10) : null,
        end: filters.endDate ? filters.endDate.toISOString().slice(0, 10) : null,
        assigneeMode: filters.assigneeMode,
        doerIds: filters.doerIds,
        statuses: filters.statuses,
      },
      today,
      columns: splitBySide(columnOrder),
      tasks: tasks.map((t) => ({
        id: t.id,
        taskNo: t.taskNo,
        title: t.title,
        subject: t.subject,
        client: t.client,
        description: t.description,
        status: t.status,
        approvalStatus: t.approvalStatus,
        priority: t.priority,
        doerId: t.doerId,
        doerName: t.doerName,
        archived: t.archived,
        dueAt: t.dueAt.toISOString(),
        updatedAt: t.updatedAt.toISOString(),
        completedAt: t.completedAt ? t.completedAt.toISOString() : null,
        // The card's "Late" badge (lib/task-late.ts) and its due chip's overdue
        // rule (DueChip in components/tasks/kanban-board.tsx), worked out here so
        // the phone does not need its own copy of either.
        late: isDoneLate({ status: t.status, completedAt: t.completedAt, dueAt: t.dueAt }),
        overdue: t.status !== "done" && istYmd(t.dueAt) < today,
      })),
      goals: goals.map((g) => ({ ...g, column: goalColumn(g.pctDone) })),
      statusDisplay,
      // The Kanban filter bar's Status options (no Archived pseudo-status there).
      statusOptions: TASK_STATUSES.filter((s) => !isDeprecatedStatus(s)).map((s) => ({ value: s as string, label: statusDisplay[s]?.label ?? s })),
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
