import { and, eq, gte, inArray, isNull, isNotNull, lt, or, asc, desc, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { unstable_cache } from "next/cache";
import { db, employees, tasks } from "@/lib/db";
import { projectNodes } from "@/db/schema";
import { TASK_STATUSES, TASK_PRIORITIES, PENDING_STATUSES } from "@/db/enums";
import type { ApprovalLevel, TaskStatus, ApprovalStatus, Visibility } from "@/db/enums";
import { employeeIdsInDepartments } from "@/lib/queries/departments";
import { visibleTaskCondition } from "@/lib/auth/task-visibility";
import type { Viewer } from "@/lib/access/visibility";
import { CACHE_TAGS } from "@/lib/cache-tags";
import type { TaskListFilters, TaskListRow } from "@/lib/types";
import { dueBucketRange } from "@/lib/due-buckets";
import { effectiveDueAtSql } from "@/lib/tasks/effective-due-sql";

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * What the Tasks list's CLIENT column shows for a task that hangs off the
 * Project Plan.
 *
 * `tasks.client` is a copy written when the plan row syncs, and the plan's
 * fallback chain ends in the PROJECT'S OWN NAME when no client was ever named
 * on the project — so a project with no Client Name leaves its name in this
 * column, and the list showed "Website Development" under Client. A project
 * name is not a client.
 *
 * Read-side only; the stored value is not touched (the plan owns it):
 *
 *   - stored client differs from the project's name  → it is a real answer
 *     (typed on the row, or chosen on the form), shown as-is;
 *   - stored client is empty or just the project's name → the Client Name on
 *     the project, or nothing ("—") when the project has none;
 *   - no plan row / no project above it → the stored value, unchanged.
 *
 * One extra query for the whole page, and only when some row is plan-linked.
 */
export function resolveProjectClient(
  stored: string | null,
  projectName: string,
  projectClientName: string | null,
): string | null {
  const own = stored?.trim() || null;
  if (own && own !== projectName.trim()) return own;
  return projectClientName?.trim() || null;
}

async function applyProjectClients<
  T extends { client: string | null; projectNodeId: string | null },
>(rows: T[]): Promise<T[]> {
  const nodeIds = [
    ...new Set(rows.map((r) => r.projectNodeId).filter((v): v is string => !!v)),
  ];
  if (nodeIds.length === 0) return rows;

  let found: { start_id: string; name: string; client_name: string | null }[];
  try {
    found = await db.execute<{
      start_id: string;
      name: string;
      client_name: string | null;
    }>(sql`
      with recursive chain as (
        select n.id as start_id, n.parent_id, n.kind, n.name, n.client_name, 0 as depth
          from project_nodes n
         where n.id in (${sql.join(nodeIds.map((id) => sql`${id}::uuid`), sql`, `)})
        union all
        select c.start_id, p.parent_id, p.kind, p.name, p.client_name, c.depth + 1
          from chain c
          join project_nodes p on p.id = c.parent_id
         where c.depth < 6
      )
      select distinct on (start_id) start_id, name, client_name
        from chain
       where kind = 'project'
       order by start_id, depth
    `) as unknown as typeof found;
  } catch (err) {
    // The list must render even if this lookup fails; fall back to what is stored.
    console.warn("[tasks] project client lookup failed", err instanceof Error ? err.message : err);
    return rows;
  }

  const byNode = new Map(found.map((f) => [f.start_id, f]));
  return rows.map((r) => {
    const project = r.projectNodeId ? byNode.get(r.projectNodeId) : undefined;
    if (!project) return r;
    return { ...r, client: resolveProjectClient(r.client, project.name, project.client_name) };
  });
}

// A task's "effective" status spans two columns: the working `status` and the
// admin `approval_status` verdict. The dashboard counts treat a task as e.g.
// Not Approved when EITHER column says so (lib/queries/dashboard.ts), so the
// list filter must match the same way — otherwise the "Not Approved" KPI
// filtered on `status` alone and showed almost nothing (sir's changes #14).
const APPROVAL_VERDICTS = new Set<TaskStatus>(["approved", "not_approved"]);

function statusFilterCondition(statuses: TaskStatus[]) {
  if (statuses.length === 0) return undefined;
  const byStatus = inArray(tasks.status, statuses);
  const verdicts = statuses.filter((s) => APPROVAL_VERDICTS.has(s));
  if (verdicts.length === 0) return byStatus;
  return or(byStatus, inArray(tasks.approvalStatus, verdicts as ApprovalStatus[]));
}

/**
 * Initiator Status (the verdict column) and "All Due Dates" for the list views.
 * Due dates use the EFFECTIVE due date (a rescheduled task counts by its new
 * date) and only open tasks, the same meaning the dashboard's due filter has.
 */
function approvalAndDueConditions(filters: TaskListFilters) {
  const out = [];
  if (filters.approvals && filters.approvals.length > 0) {
    out.push(inArray(tasks.approvalStatus, filters.approvals));
  }
  if (filters.dueBucket) {
    const { from, to } = dueBucketRange(filters.dueBucket, new Date());
    const eff = effectiveDueAtSql();
    out.push(inArray(tasks.status, [...PENDING_STATUSES]));
    if (from) out.push(sql`${eff} >= ${from.toISOString()}::timestamptz`);
    if (to) out.push(sql`${eff} < ${to.toISOString()}::timestamptz`);
  }
  return out;
}

/**
 * `opts.viewer`: the person the rows are for. The web pages pass nothing and the
 * viewer comes from the signed-in session, as before. The mobile task list
 * passes the employee it authenticated from the phone's Firebase token (it has
 * no session cookie); the same visibility rule then applies to them.
 */
export async function listTasks(
  filters: TaskListFilters,
  opts?: { viewer?: Viewer | null },
): Promise<TaskListRow[]> {
  const conditions = [
    eq(tasks.archived, filters.archived),
    // 0102 — abandoned tasks live only in the Recycle Bin. They are not
    // deleted (the row and its whole timeline survive), they just stop
    // appearing in every list until someone restores them.
    isNull(tasks.abandonedAt),
  ];

  if (filters.startDate) conditions.push(gte(tasks.createdAt, filters.startDate));
  if (filters.endDate)
    conditions.push(lt(tasks.createdAt, new Date(filters.endDate.getTime() + MS_PER_DAY)));
  const statusCond = statusFilterCondition(filters.statuses);
  if (statusCond)                    conditions.push(statusCond);
  conditions.push(...approvalAndDueConditions(filters));
  // Pool lens vs normal views: `emp=unassigned` shows ONLY ownerless tasks;
  // every other lens HIDES them so the pool never clutters a person's list
  // or the team view. Assigned tasks always have a doer, so IS NOT NULL is a
  // no-op for them.
  if (filters.assigneeMode === "unassigned") {
    conditions.push(isNull(tasks.doerId));
  } else {
    conditions.push(isNotNull(tasks.doerId));
  }
  if (filters.doerIds.length > 0)    conditions.push(inArray(tasks.doerId, filters.doerIds));
  if (filters.initiatorIds.length > 0)
    conditions.push(inArray(tasks.initiatorId, filters.initiatorIds));
  if (filters.priorities.length > 0) conditions.push(inArray(tasks.priority, filters.priorities));
  if (filters.subjects.length > 0)   conditions.push(inArray(tasks.subject, filters.subjects));
  if (filters.clients.length > 0)    conditions.push(inArray(tasks.client, filters.clients));
  if (filters.taskId)                conditions.push(eq(tasks.id, filters.taskId));
  // Row-level visibility. Undefined for super-admins (no restriction), so the
  // guard is not optional-looking sloppiness — pushing `undefined` would be a
  // no-op anyway, but skipping keeps their query plan unchanged.
  const visible = await (opts && "viewer" in opts ? visibleTaskCondition(opts.viewer ?? null) : visibleTaskCondition());
  if (visible) conditions.push(visible);

  if (filters.departments.length > 0) {
    // Match tasks whose doer belongs to ANY selected department, via the
    // membership join table (not just their primary department).
    const ids = await employeeIdsInDepartments(filters.departments);
    if (ids.length === 0) return [];
    conditions.push(inArray(tasks.doerId, ids));
  }

  // Single query with both doer + initiator joined inline. The previous
  // implementation fetched initiator names in a second round-trip after
  // collecting the IDs from the first result; on a remote Postgres that
  // doubled the wall-clock cost of the list view for no functional gain.
  const doerEmp = alias(employees, "doer_emp");
  const initEmp = alias(employees, "init_emp");
  /** The project a task hangs off, for the list's Project column. */
  const projectNode = alias(projectNodes, "task_project_node");

  const rows = await db
    .select({
      id: tasks.id,
      taskNo: tasks.taskNo,
      title: tasks.title,
      subject: tasks.subject,
      client: tasks.client,
      description: tasks.description,
      status: tasks.status,
      priority: tasks.priority,
      createdAt: tasks.createdAt,
      dueAt: tasks.dueAt,
      revisedTargetDate: tasks.revisedTargetDate,
      archived: tasks.archived,
      doerId: tasks.doerId,
      doerName: doerEmp.name,
      doerDept: doerEmp.department,
      initiatorId: tasks.initiatorId,
      initiatorName: initEmp.name,
      createdById: tasks.createdById,
      updatedAt: tasks.updatedAt,
      approvalStatus: tasks.approvalStatus,
      firstReadAt: tasks.firstReadAt,
      completedAt: tasks.completedAt,
      // The project the task hangs off, resolved to its name here rather than
      // in the table — the id alone is not something anyone can read.
      projectNodeId: tasks.projectNodeId,
      projectName: projectNode.name,
      // Was it approved after its due date? The approval moment is
      // `approved_at` when the Approve action stamped it, else the audit row
      // the status dropdown left behind — the two paths record it in
      // different places. NULL when the task isn't approved at all, which
      // reads as "not late" rather than a false alarm.
      approvedLate: sql<boolean | null>`(
        CASE WHEN ${tasks.approvalStatus} = 'approved' OR ${tasks.status} = 'approved'
          THEN COALESCE(
                 ${tasks.approvedAt},
                 (SELECT max(e.created_at) FROM task_events e
                   WHERE e.task_id = ${tasks.id}
                     AND ((e.event_type = 'status_changed'
                            AND e.to_value ->> 'status' = 'approved')
                       OR (e.event_type = 'field_updated'
                            AND e.to_value ->> 'field' = 'approvalStatus'
                            AND e.to_value ->> 'value' = 'approved')))
               ) > ${tasks.dueAt}
          ELSE NULL END
      )`,
    })
    .from(tasks)
    .leftJoin(doerEmp, eq(tasks.doerId, doerEmp.id))
    .leftJoin(initEmp, eq(tasks.initiatorId, initEmp.id))
    .leftJoin(projectNode, eq(tasks.projectNodeId, projectNode.id))
    .where(and(...conditions))
    .orderBy(desc(tasks.createdAt))
    .limit(1000);

  const now = Date.now();
  return applyProjectClients(rows.map((r) => ({
    id: r.id,
    taskNo: r.taskNo,
    title: r.title,
    subject: r.subject,
    client: r.client,
    description: r.description,
    status: r.status,
    priority: r.priority,
    doerId: r.doerId,
    doerName: r.doerName ?? null,
    doerDept: r.doerDept ?? null,
    initiatorId: r.initiatorId,
    initiatorName: r.initiatorName ?? null,
    projectNodeId: r.projectNodeId ?? null,
    projectName: r.projectName ?? null,
    createdAt: r.createdAt,
    dueAt: r.dueAt,
    revisedTargetDate: r.revisedTargetDate ?? null,
    ageDays: Math.floor((now - r.createdAt.getTime()) / MS_PER_DAY),
    archived: r.archived,
    createdById: r.createdById,
    updatedAt: r.updatedAt,
    approvalStatus: r.approvalStatus,
    firstReadAt: r.firstReadAt,
    completedAt: r.completedAt,
    approvedLate: r.approvedLate ?? null,
  })));
}

// ─── Phase 4.2 — cursor pagination ────────────────────────────────────────
//
// `listTasks()` above keeps its existing "flat array up to 1000 rows"
// contract so we don't break the 9 existing callers (exports, kanban,
// agenda, archived, etc.) in a single sweep. The new `listTasksPage()`
// returns `{ rows, nextCursor }` and is the path forward — adopt at each
// caller incrementally.
//
// Cursor shape: base64(`${createdAt-iso}|${id}`). The query orders by
// `createdAt desc, id desc` so the cursor encodes BOTH columns to break
// the (rare) tie when two tasks share a millisecond. Forward-only.

export interface TaskListPageOpts {
  /** Default: 50. Hard-capped at 200 server-side so a misbehaving caller
   *  can't request a 10k payload. */
  pageSize?: number;
  /** Opaque cursor from the previous page's `nextCursor`. Null = first page. */
  cursor?: string | null;
}

export interface TaskListPage {
  rows: TaskListRow[];
  nextCursor: string | null;
}

const MAX_PAGE_SIZE = 200;

function encodeCursor(row: { createdAt: Date; id: string }): string {
  // Buffer is fine in the Node runtime; the cursor is opaque so the
  // encoding could change later without breaking callers.
  return Buffer.from(`${row.createdAt.toISOString()}|${row.id}`, "utf8").toString("base64url");
}

function decodeCursor(c: string): { createdAt: Date; id: string } | null {
  try {
    const raw = Buffer.from(c, "base64url").toString("utf8");
    const [iso, id] = raw.split("|");
    if (!iso || !id) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return { createdAt: d, id };
  } catch {
    return null;
  }
}

export async function listTasksPage(
  filters: TaskListFilters,
  opts: TaskListPageOpts = {},
): Promise<TaskListPage> {
  const pageSize = Math.max(1, Math.min(MAX_PAGE_SIZE, opts.pageSize ?? 50));
  const cursor = opts.cursor ? decodeCursor(opts.cursor) : null;

  const conditions = [
    eq(tasks.archived, filters.archived),
    // 0102 — abandoned tasks live only in the Recycle Bin. They are not
    // deleted (the row and its whole timeline survive), they just stop
    // appearing in every list until someone restores them.
    isNull(tasks.abandonedAt),
  ];
  if (filters.startDate) conditions.push(gte(tasks.createdAt, filters.startDate));
  if (filters.endDate)
    conditions.push(lt(tasks.createdAt, new Date(filters.endDate.getTime() + MS_PER_DAY)));
  const statusCond = statusFilterCondition(filters.statuses);
  if (statusCond) conditions.push(statusCond);
  conditions.push(...approvalAndDueConditions(filters));
  if (filters.doerIds.length > 0) conditions.push(inArray(tasks.doerId, filters.doerIds));
  if (filters.initiatorIds.length > 0)
    conditions.push(inArray(tasks.initiatorId, filters.initiatorIds));
  if (filters.priorities.length > 0)
    conditions.push(inArray(tasks.priority, filters.priorities));
  if (filters.subjects.length > 0) conditions.push(inArray(tasks.subject, filters.subjects));
  if (filters.taskId) conditions.push(eq(tasks.id, filters.taskId));
  const visible = await visibleTaskCondition();
  if (visible) conditions.push(visible);

  if (filters.departments.length > 0) {
    const ids = await employeeIdsInDepartments(filters.departments);
    if (ids.length === 0) return { rows: [], nextCursor: null };
    conditions.push(inArray(tasks.doerId, ids));
  }

  // Cursor predicate: (createdAt, id) < (cursor.createdAt, cursor.id).
  // Expressed as the standard SQL keyset comparison so the existing
  // (createdAt) index still helps.
  if (cursor) {
    conditions.push(
      or(
        lt(tasks.createdAt, cursor.createdAt),
        and(eq(tasks.createdAt, cursor.createdAt), lt(tasks.id, cursor.id)),
      )!,
    );
  }

  const doerEmp = alias(employees, "doer_emp");
  const initEmp = alias(employees, "init_emp");
  /** Same Project column as `listTasks` — see the note there. */
  const projectNode = alias(projectNodes, "task_project_node");

  // Fetch one extra row so we know whether a next page exists without a
  // separate `count(*)` round-trip.
  const fetched = await db
    .select({
      id: tasks.id,
      taskNo: tasks.taskNo,
      title: tasks.title,
      subject: tasks.subject,
      client: tasks.client,
      description: tasks.description,
      status: tasks.status,
      priority: tasks.priority,
      createdAt: tasks.createdAt,
      dueAt: tasks.dueAt,
      revisedTargetDate: tasks.revisedTargetDate,
      archived: tasks.archived,
      doerId: tasks.doerId,
      doerName: doerEmp.name,
      doerDept: doerEmp.department,
      initiatorId: tasks.initiatorId,
      initiatorName: initEmp.name,
      createdById: tasks.createdById,
      updatedAt: tasks.updatedAt,
      approvalStatus: tasks.approvalStatus,
      firstReadAt: tasks.firstReadAt,
      completedAt: tasks.completedAt,
      projectNodeId: tasks.projectNodeId,
      projectName: projectNode.name,
      // Same "approved after its due date?" expression as listTasks above.
      approvedLate: sql<boolean | null>`(
        CASE WHEN ${tasks.approvalStatus} = 'approved' OR ${tasks.status} = 'approved'
          THEN COALESCE(
                 ${tasks.approvedAt},
                 (SELECT max(e.created_at) FROM task_events e
                   WHERE e.task_id = ${tasks.id}
                     AND ((e.event_type = 'status_changed'
                            AND e.to_value ->> 'status' = 'approved')
                       OR (e.event_type = 'field_updated'
                            AND e.to_value ->> 'field' = 'approvalStatus'
                            AND e.to_value ->> 'value' = 'approved')))
               ) > ${tasks.dueAt}
          ELSE NULL END
      )`,
    })
    .from(tasks)
    .leftJoin(doerEmp, eq(tasks.doerId, doerEmp.id))
    .leftJoin(initEmp, eq(tasks.initiatorId, initEmp.id))
    .leftJoin(projectNode, eq(tasks.projectNodeId, projectNode.id))
    .where(and(...conditions))
    .orderBy(desc(tasks.createdAt), desc(tasks.id))
    .limit(pageSize + 1);

  const hasMore = fetched.length > pageSize;
  const pageRows = hasMore ? fetched.slice(0, pageSize) : fetched;
  const last = pageRows[pageRows.length - 1];
  const nextCursor = hasMore && last ? encodeCursor(last) : null;

  const now = Date.now();
  const rows: TaskListRow[] = await applyProjectClients(pageRows.map((r) => ({
    id: r.id,
    taskNo: r.taskNo,
    title: r.title,
    subject: r.subject,
    client: r.client,
    description: r.description,
    status: r.status,
    priority: r.priority,
    doerId: r.doerId,
    doerName: r.doerName ?? null,
    doerDept: r.doerDept ?? null,
    initiatorId: r.initiatorId,
    initiatorName: r.initiatorName ?? null,
    projectNodeId: r.projectNodeId ?? null,
    projectName: r.projectName ?? null,
    createdAt: r.createdAt,
    dueAt: r.dueAt,
    revisedTargetDate: r.revisedTargetDate ?? null,
    ageDays: Math.floor((now - r.createdAt.getTime()) / MS_PER_DAY),
    archived: r.archived,
    createdById: r.createdById,
    updatedAt: r.updatedAt,
    approvalStatus: r.approvalStatus,
    firstReadAt: r.firstReadAt,
    completedAt: r.completedAt,
    approvedLate: r.approvedLate ?? null,
  })));

  return { rows, nextCursor };
}

/** How many unassigned (ownerless, non-archived) tasks are in the pool.
 *  Drives the "Unassigned · N" count on the Tasks list + Kanban. */
export async function countUnassignedTasks(): Promise<number> {
  // The pool badge must not count private tasks the viewer can't open —
  // otherwise the number never reconciles with the list it links to.
  const visible = await visibleTaskCondition();
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tasks)
    .where(
      and(
        isNull(tasks.doerId),
        eq(tasks.archived, false),
        isNull(tasks.abandonedAt),
        visible,
      ),
    );
  return row?.n ?? 0;
}

/** Minimal card shape for the status Kanban board. */
export interface BoardTask {
  id: string;
  taskNo: number | null;
  title: string;
  subject: string | null;
  client: string | null;
  description: string | null;
  status: (typeof TASK_STATUSES)[number];
  /** The INITIATOR's ruling — the board's second half buckets by this, and it
   *  is a different column from `status` on purpose. Null = nobody has ruled. */
  approvalStatus: "approved" | "not_approved" | "cancelled" | "transferred" | null;
  priority: (typeof TASK_PRIORITIES)[number];
  /** Null = unassigned (a quick-dumped pool task awaiting assignment). */
  doerId: string | null;
  doerName: string | null;
  archived: boolean;
  dueAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
}

/**
 * Tasks for the Kanban board, lightest possible payload. Optionally filtered by
 * the same `TaskListFilters` the list view uses (so the board can carry the
 * full filter bar). The `archived` flag is deliberately NOT applied — the board
 * renders archived tasks in a dedicated "Archived" column — but every other
 * dimension (date range, status, doer, priority, subject, client, department)
 * narrows the board.
 */
/**
 * `opts.viewer`: as for listTasks — the web Kanban page passes nothing (the
 * viewer comes from the session, as before); the mobile Kanban passes the
 * employee it authenticated from the phone's Firebase token, and the same
 * visibility applies to them.
 */
export async function listBoardTasks(
  filters?: TaskListFilters,
  opts?: { viewer?: Viewer | null },
): Promise<BoardTask[]> {
  // 0102 — same rule as the list: the board never shows a binned task, not
  // even in its Archived column.
  const conditions = [isNull(tasks.abandonedAt)];
  const visible = await (opts && "viewer" in opts ? visibleTaskCondition(opts.viewer ?? null) : visibleTaskCondition());
  if (visible) conditions.push(visible);
  if (filters) {
    if (filters.startDate) conditions.push(gte(tasks.createdAt, filters.startDate));
    if (filters.endDate)
      conditions.push(lt(tasks.createdAt, new Date(filters.endDate.getTime() + MS_PER_DAY)));
    const statusCond = statusFilterCondition(filters.statuses);
    if (statusCond) conditions.push(statusCond);
    if (filters.doerIds.length > 0) conditions.push(inArray(tasks.doerId, filters.doerIds));
    if (filters.initiatorIds.length > 0)
      conditions.push(inArray(tasks.initiatorId, filters.initiatorIds));
    if (filters.priorities.length > 0) conditions.push(inArray(tasks.priority, filters.priorities));
    if (filters.subjects.length > 0) conditions.push(inArray(tasks.subject, filters.subjects));
    if (filters.clients.length > 0) conditions.push(inArray(tasks.client, filters.clients));
    if (filters.departments.length > 0) {
      const ids = await employeeIdsInDepartments(filters.departments);
      if (ids.length === 0) return [];
      conditions.push(inArray(tasks.doerId, ids));
    }
  }
  const rows = await db
    .select({
      id: tasks.id,
      taskNo: tasks.taskNo,
      title: tasks.title,
      subject: tasks.subject,
      client: tasks.client,
      description: tasks.description,
      status: tasks.status,
      approvalStatus: tasks.approvalStatus,
      priority: tasks.priority,
      doerId: tasks.doerId,
      dueAt: tasks.dueAt,
      updatedAt: tasks.updatedAt,
      archived: tasks.archived,
      completedAt: tasks.completedAt,
      doerName: employees.name,
    })
    .from(tasks)
    .leftJoin(employees, eq(tasks.doerId, employees.id))
    .where(conditions.length > 0 ? and(...conditions) : undefined)
    .orderBy(desc(tasks.createdAt))
    .limit(1000);
  return rows.map((r) => ({ ...r, doerName: r.doerName ?? null }));
}

/**
 * A non-admin's own Unassigned pool on the Kanban board: the open, ownerless
 * tasks they created or initiated (their Quick Dumps), newest first. The board
 * itself is self-scoped by doer, so these never reach it any other way.
 *
 * Limited to what they may complete (canCompletePoolTask): still pending, and
 * theirs. Other people's "Everyone" dumps stay out, even though they can see
 * them, because only an admin or a super-admin may assign those.
 */
export async function listOwnPoolBoardTasks(employeeId: string): Promise<BoardTask[]> {
  const rows = await db
    .select({
      id: tasks.id,
      taskNo: tasks.taskNo,
      title: tasks.title,
      subject: tasks.subject,
      client: tasks.client,
      description: tasks.description,
      status: tasks.status,
      approvalStatus: tasks.approvalStatus,
      priority: tasks.priority,
      doerId: tasks.doerId,
      dueAt: tasks.dueAt,
      updatedAt: tasks.updatedAt,
      archived: tasks.archived,
      completedAt: tasks.completedAt,
    })
    .from(tasks)
    .where(
      and(
        isNull(tasks.doerId),
        eq(tasks.archived, false),
        isNull(tasks.abandonedAt),
        inArray(tasks.status, [...PENDING_STATUSES]),
        or(eq(tasks.createdById, employeeId), eq(tasks.initiatorId, employeeId)),
        await visibleTaskCondition(),
      ),
    )
    .orderBy(desc(tasks.createdAt))
    .limit(1000);
  return rows.map((r) => ({ ...r, doerName: null }));
}

/**
 * A user's pending tasks (as doer) for the day-wise agenda board, soonest
 * due first. Same light shape as the Kanban board.
 */
export async function listAgendaTasks(employeeId: string): Promise<BoardTask[]> {
  const rows = await db
    .select({
      id: tasks.id,
      taskNo: tasks.taskNo,
      title: tasks.title,
      subject: tasks.subject,
      client: tasks.client,
      description: tasks.description,
      status: tasks.status,
      approvalStatus: tasks.approvalStatus,
      priority: tasks.priority,
      doerId: tasks.doerId,
      dueAt: tasks.dueAt,
      updatedAt: tasks.updatedAt,
      archived: tasks.archived,
      completedAt: tasks.completedAt,
      doerName: employees.name,
    })
    .from(tasks)
    .leftJoin(employees, eq(tasks.doerId, employees.id))
    .where(
      and(
        eq(tasks.archived, false),
        isNull(tasks.abandonedAt),
        eq(tasks.doerId, employeeId),
        inArray(tasks.status, [...PENDING_STATUSES]),
        // Redundant when you're viewing your own agenda (you're the doer, so
        // the participant rule already covers it), but this is also reachable
        // for another person's id — so it stays.
        await visibleTaskCondition(),
      ),
    )
    .orderBy(asc(tasks.dueAt))
    .limit(1000);
  return rows.map((r) => ({ ...r, doerName: r.doerName ?? null }));
}

/**
 * Row shape for CSV export — superset of TaskListRow with `completedAt`,
 * `approvedAt`, `shortId`, `updatedAt`, and department included. Kept
 * separate from TaskListRow to avoid bloating the UI hot path.
 */
export interface TaskExportRow {
  id: string;
  shortId: string | null;
  subject: string | null;
  title: string;
  status: (typeof TASK_STATUSES)[number];
  priority: (typeof TASK_PRIORITIES)[number];
  doerName: string | null;
  initiatorName: string | null;
  department: string | null;
  createdAt: Date;
  dueAt: Date;
  completedAt: Date | null;
  approvedAt: Date | null;
  updatedAt: Date;
  archived: boolean;
  // Tier-3 (2026-05-20) additions — surfaced for XLSX/PDF exports.
  tags: string[] | null;
  approvalStatus: "approved" | "not_approved" | "cancelled" | "transferred" | null;
  revisedTargetDate: Date | null;
}

/**
 * Same filter semantics as `listTasks` but projects the columns the CSV
 * export needs (including completed_at + approved_at) and accepts a
 * larger row cap. Defaults to 10_000 rows — far above the dashboard's
 * 1k UI ceiling — to keep the response bounded.
 */
export async function listTasksForExport(
  filters: TaskListFilters,
  opts: { limit?: number } = {},
): Promise<TaskExportRow[]> {
  const limit = opts.limit ?? 10_000;
  const conditions = [
    eq(tasks.archived, filters.archived),
    // 0102 — abandoned tasks live only in the Recycle Bin. They are not
    // deleted (the row and its whole timeline survive), they just stop
    // appearing in every list until someone restores them.
    isNull(tasks.abandonedAt),
  ];

  if (filters.startDate) conditions.push(gte(tasks.createdAt, filters.startDate));
  if (filters.endDate)
    conditions.push(lt(tasks.createdAt, new Date(filters.endDate.getTime() + MS_PER_DAY)));
  const statusCond = statusFilterCondition(filters.statuses);
  if (statusCond)                    conditions.push(statusCond);
  conditions.push(...approvalAndDueConditions(filters));
  // Pool lens vs normal views: `emp=unassigned` shows ONLY ownerless tasks;
  // every other lens HIDES them so the pool never clutters a person's list
  // or the team view. Assigned tasks always have a doer, so IS NOT NULL is a
  // no-op for them.
  if (filters.assigneeMode === "unassigned") {
    conditions.push(isNull(tasks.doerId));
  } else {
    conditions.push(isNotNull(tasks.doerId));
  }
  if (filters.doerIds.length > 0)    conditions.push(inArray(tasks.doerId, filters.doerIds));
  if (filters.initiatorIds.length > 0)
    conditions.push(inArray(tasks.initiatorId, filters.initiatorIds));
  if (filters.priorities.length > 0) conditions.push(inArray(tasks.priority, filters.priorities));
  if (filters.subjects.length > 0)   conditions.push(inArray(tasks.subject, filters.subjects));
  if (filters.clients.length > 0)    conditions.push(inArray(tasks.client, filters.clients));
  if (filters.taskId)                conditions.push(eq(tasks.id, filters.taskId));
  // Row-level visibility. Undefined for super-admins (no restriction), so the
  // guard is not optional-looking sloppiness — pushing `undefined` would be a
  // no-op anyway, but skipping keeps their query plan unchanged.
  const visible = await visibleTaskCondition();
  if (visible) conditions.push(visible);

  if (filters.departments.length > 0) {
    // Match tasks whose doer belongs to ANY selected department, via the
    // membership join table (not just their primary department).
    const ids = await employeeIdsInDepartments(filters.departments);
    if (ids.length === 0) return [];
    conditions.push(inArray(tasks.doerId, ids));
  }

  const doerEmp = alias(employees, "doer_emp");
  const initEmp = alias(employees, "init_emp");

  const rows = await db
    .select({
      id: tasks.id,
      shortId: tasks.shortId,
      title: tasks.title,
      subject: tasks.subject,
      status: tasks.status,
      priority: tasks.priority,
      createdAt: tasks.createdAt,
      dueAt: tasks.dueAt,
      completedAt: tasks.completedAt,
      approvedAt: tasks.approvedAt,
      updatedAt: tasks.updatedAt,
      archived: tasks.archived,
      doerName: doerEmp.name,
      department: doerEmp.department,
      initiatorName: initEmp.name,
      tags: tasks.tags,
      approvalStatus: tasks.approvalStatus,
      revisedTargetDate: tasks.revisedTargetDate,
    })
    .from(tasks)
    .leftJoin(doerEmp, eq(tasks.doerId, doerEmp.id))
    .leftJoin(initEmp, eq(tasks.initiatorId, initEmp.id))
    .where(and(...conditions))
    .orderBy(desc(tasks.createdAt))
    .limit(limit);

  return rows.map((r) => ({
    id: r.id,
    shortId: r.shortId ?? null,
    title: r.title,
    subject: r.subject,
    status: r.status,
    priority: r.priority,
    doerName: r.doerName ?? null,
    initiatorName: r.initiatorName ?? null,
    department: r.department ?? null,
    createdAt: r.createdAt,
    dueAt: r.dueAt,
    completedAt: r.completedAt,
    approvedAt: r.approvedAt,
    updatedAt: r.updatedAt,
    archived: r.archived,
    tags: r.tags ?? null,
    approvalStatus: r.approvalStatus,
    revisedTargetDate: r.revisedTargetDate,
  }));
}

/**
 * Distinct task subjects for the filter-bar dropdown. Backed by a full
 * `SELECT DISTINCT subject FROM tasks`, which grows linearly with the
 * tasks table — wrapping in `unstable_cache` so the hot path on /tasks
 * doesn't repeat the scan on every navigation. Invalidated by task
 * create/edit/delete via revalidateTag(CACHE_TAGS.subjects) and by
 * the subjects admin actions.
 */
export const listDistinctSubjects = unstable_cache(
  async (): Promise<string[]> => {
    const rows = await db
      .selectDistinct({ subject: tasks.subject })
      .from(tasks);
    return rows
      .map((r) => r.subject)
      .filter((s): s is string => typeof s === "string" && s.length > 0)
      .sort();
  },
  ["list-distinct-subjects"],
  { tags: [CACHE_TAGS.subjects, CACHE_TAGS.tasks], revalidate: 600 },
);

/** Distinct non-empty `client` values across all tasks, for the filter bar's
 *  Clients picker. Mirrors listDistinctSubjects. */
export const listDistinctClients = unstable_cache(
  async (): Promise<string[]> => {
    const rows = await db
      .selectDistinct({ client: tasks.client })
      .from(tasks);
    return rows
      .map((r) => r.client)
      .filter((c): c is string => typeof c === "string" && c.length > 0)
      .sort();
  },
  ["list-distinct-clients"],
  { tags: [CACHE_TAGS.clients, CACHE_TAGS.tasks], revalidate: 600 },
);

export type TaskDetail = {
  id: string;
  taskNo: number | null;
  title: string;
  client: string | null;
  description: string | null;
  subject: string | null;
  notes: string | null;
  status: (typeof TASK_STATUSES)[number];
  priority: (typeof TASK_PRIORITIES)[number];
  createdAt: Date;
  dueAt: Date;
  completedAt: Date | null;
  archived: boolean;
  doerId: string;
  doerName: string | null;
  doerManagerId: string | null;
  initiatorId: string;
  initiatorName: string | null;
  createdById: string | null;
  creatorName: string | null;
  updatedAt: Date;
  // Tier-3 (2026-05-20) additions
  tags: string[] | null;
  approvalStatus: "approved" | "not_approved" | "cancelled" | "transferred" | null;
  revisedTargetDate: Date | null;
  // Tier-4 (2026-05-20) — GCal-style scheduling
  startsAt: Date | null;
  endsAt: Date | null;
  allDay: boolean;
  recurrence: string | null;
  recurrenceRule: string | null;
  // Phase 5.2 — set on materialized recurrence children; the UI shows
  // a small "↻ recurring" badge with a click-through to the template.
  recurrenceParentId: string | null;
  recurrenceOccurrenceDate: string | null;
  projectNodeId: string | null;
  visibility: Visibility;
  // 0102 — two-stage sign-off. `approvalStatus` above is the verdict; this is
  // how far it has travelled, plus who granted each stage (resolved to names
  // so the panel doesn't need a second round of employee lookups).
  approvalLevel: ApprovalLevel;
  managerApprovedByName: string | null;
  managerApprovedAt: Date | null;
  managerApprovalNote: string | null;
  adminApprovedByName: string | null;
  adminApprovedAt: Date | null;
  adminApprovalNote: string | null;
  // 0102 — the planned half of Estimated vs Actual.
  estimatedMinutes: number | null;
  // 0102 — Recycle Bin.
  abandonedAt: Date | null;
};

/**
 * `opts.viewer`: as for listTasks — the web pages pass nothing (the viewer comes
 * from the session, as before); the mobile task detail passes the employee it
 * authenticated from the phone's Firebase token, and the same visibility applies.
 */
export async function getTaskById(taskId: string, opts?: { viewer?: Viewer | null }): Promise<TaskDetail | null> {
  const doerEmp      = alias(employees, "doer_emp");
  const initEmp      = alias(employees, "init_emp");
  const creatorEmp   = alias(employees, "creator_emp");
  const mgrEmp       = alias(employees, "mgr_approve_emp");
  const adminEmp     = alias(employees, "admin_approve_emp");

  const [row] = await db
    .select({
      id: tasks.id,
      taskNo: tasks.taskNo,
      title: tasks.title,
      client: tasks.client,
      description: tasks.description,
      subject: tasks.subject,
      notes: tasks.notes,
      status: tasks.status,
      priority: tasks.priority,
      createdAt: tasks.createdAt,
      dueAt: tasks.dueAt,
      completedAt: tasks.completedAt,
      archived: tasks.archived,
      doerId: tasks.doerId,
      doerName: doerEmp.name,
      doerManagerId: doerEmp.managerId,
      initiatorId: tasks.initiatorId,
      initiatorName: initEmp.name,
      createdById: tasks.createdById,
      creatorName: creatorEmp.name,
      updatedAt: tasks.updatedAt,
      tags: tasks.tags,
      approvalStatus: tasks.approvalStatus,
      revisedTargetDate: tasks.revisedTargetDate,
      startsAt: tasks.startsAt,
      endsAt: tasks.endsAt,
      allDay: tasks.allDay,
      recurrence: tasks.recurrence,
      recurrenceRule: tasks.recurrenceRule,
      recurrenceParentId: tasks.recurrenceParentId,
      recurrenceOccurrenceDate: tasks.recurrenceOccurrenceDate,
      projectNodeId: tasks.projectNodeId,
      // 0085 — the detail screen now lets you change who can see the task, so
      // it has to know what the answer currently is.
      visibility: tasks.visibility,
      // 0102 — two-stage sign-off, joined to names so the panel renders
      // "Approved by Priya" without a second query per stage.
      approvalLevel: tasks.approvalLevel,
      managerApprovedByName: mgrEmp.name,
      managerApprovedAt: tasks.managerApprovedAt,
      managerApprovalNote: tasks.managerApprovalNote,
      adminApprovedByName: adminEmp.name,
      adminApprovedAt: tasks.adminApprovedAt,
      adminApprovalNote: tasks.adminApprovalNote,
      estimatedMinutes: tasks.estimatedMinutes,
      abandonedAt: tasks.abandonedAt,
    })
    .from(tasks)
    .leftJoin(doerEmp,    eq(tasks.doerId,      doerEmp.id))
    .leftJoin(initEmp,    eq(tasks.initiatorId, initEmp.id))
    .leftJoin(creatorEmp, eq(tasks.createdById, creatorEmp.id))
    .leftJoin(mgrEmp,     eq(tasks.managerApprovedById, mgrEmp.id))
    .leftJoin(adminEmp,   eq(tasks.adminApprovedById,   adminEmp.id))
    // Visibility is enforced in the QUERY, not after it: a caller that forgets
    // to check gets null rather than a populated object it might render.
    .where(and(eq(tasks.id, taskId), await (opts && "viewer" in opts ? visibleTaskCondition(opts.viewer ?? null) : visibleTaskCondition())))
    .limit(1);

  if (!row) return null;
  return row as TaskDetail;
}
