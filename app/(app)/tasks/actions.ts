"use server";

import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { revalidatePath, updateTag } from "next/cache";
import { afterResponse } from "@/lib/after";
import { db, tasks } from "@/lib/db";
import { reconcileTaskEvent, removeTaskEvent } from "@/lib/google/sync";
import { CACHE_TAGS } from "@/lib/cache-tags";
import {
  TASK_STATUSES,
  TASK_PRIORITIES,
  APPROVAL_STATUSES,
  PENDING_STATUSES,
  type TaskStatus,
  type TaskPriority,
  type ApprovalStatus,
  type Visibility,
} from "@/db/enums";
import {
  CreateTaskSchema,
  type CreateTaskInput,
  EditTaskFieldsSchema,
  type EditTaskFieldsInput,
  ApproveSchema,
  type ApproveInput,
  type ApproveParsed,
  ReassignSchema,
  type ReassignInput,
  CommentSchema,
  type CommentInput,
  SetApprovalStatusSchema,
  type SetApprovalStatusInput,
  SetRevisedTargetDateSchema,
  type SetRevisedTargetDateInput,
  SetVisibilitySchema,
  type SetVisibilityInput,
} from "@/lib/validators/task";
import { taskEvents, taskAudience, clients, subjects, employees } from "@/db/schema";
import { isSuperAdmin } from "@/lib/auth/super-admin";
import { isProtectedWeeklyTask, protectedWeeklyTaskIds, PROTECTED_TASK_MESSAGE } from "@/lib/collections/weekly-upload/server";
import { CreateClientSchema } from "@/lib/validators/client";
import { CreateSubjectSchema } from "@/lib/validators/subject";
import { requireUser } from "@/lib/auth/current";
import { rateLimitOrError } from "@/lib/rate-limit";
import {
  canEditTaskFields,
  canApprove,
  canDecline,
  canReassign,
  canComment,
} from "@/lib/auth/task-permissions";
import { canTransitionTo, type ActorRole } from "@/lib/auth/status-transitions";
import { mirrorTaskToNode, mirrorTasksToNodes } from "@/lib/plan/task-sync";
import {
  EDITABLE_TASK_FIELDS,
  type EditableTaskField,
} from "@/lib/events";
import {
  notify,
  notifyManyForTask,
  dedupeRecipients,
} from "@/lib/notifications/dispatch";
import { deriveShortId, nextShortIdCandidate } from "@/lib/import/short-id";
import { getStatusDisplayMap } from "@/lib/queries/status-display";
import {
  applyTaskStatusChange,
  optimisticLockMatches,
  taskLabel,
} from "@/lib/tasks/set-status";
import { addTaskComment } from "@/lib/tasks/add-comment";
import { createTasksCore, createUnassignedTasks } from "@/lib/tasks/create-task";
import { canCompletePoolTask } from "@/lib/auth/quick-dump";
import { archiveIfApproved } from "@/lib/tasks/auto-archive";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(v: string): boolean {
  return UUID_RE.test(v);
}

/**
 * Optimistic-lock predicate that survives Postgres↔JS timestamp drift.
 *
 * Postgres stores `timestamptz` at microsecond precision; postgres.js parses
 * timestamps into JS Date (millisecond precision, sub-ms truncated) and
 * serializes Date parameters back via `.toISOString()` (also ms). So
 * `eq(tasks.updated_at, expectedDate)` fails for any row whose `updated_at`
 * was written by Postgres `now()` (defaultNow inserts, legacy imports, etc.) —
 * the stored `.123456` never equals the round-tripped `.123000`. Truncating
 * the stored column to milliseconds before comparing closes the gap without
 * needing to migrate every row or alter the column type.
 *
 * We pass the parameter as an ISO-8601 string with an explicit `::timestamptz`
 * cast because raw `Date` interpolation inside `sql\`\`` would call
 * `.toString()` ("Fri May 15 2026 12:43:38 GMT+0530") which Postgres cannot
 * parse — Drizzle only knows to call `.toISOString()` when the column type
 * is in scope, which it isn't inside an arbitrary SQL fragment.
 */
function revalidateTaskRoutes(): void {
  revalidatePath("/tasks");
  revalidatePath("/archived");
  revalidatePath("/"); // dashboard counts change too
  // Drop cached task aggregates (nav-count totals, distinct-subject list).
  // Subject cache is touched too because creating a task with a new free-text
  // subject expands the dropdown's distinct list. `updateTag` is the Next 16
  // server-action-scoped variant that gives read-your-own-writes — the
  // redirect/refresh that follows this action will see fresh data.
  updateTag(CACHE_TAGS.tasks);
  updateTag(CACHE_TAGS.subjects);
}

export async function archiveTask(
  taskId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isUuid(taskId)) return { ok: false, error: "Invalid task id." };
  const me = await requireUser();
  if (!me.isAdmin) {
    return { ok: false, error: "Only admins can archive a task." };
  }
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  // The compulsory weekly Bulk Upload task stays in sight until its upload is confirmed.
  if (await isProtectedWeeklyTask(taskId)) return { ok: false, error: PROTECTED_TASK_MESSAGE };
  try {
    const found = await db.transaction(async (tx) => {
      const updated = await tx
        .update(tasks)
        .set({ archived: true })
        .where(eq(tasks.id, taskId))
        .returning({ id: tasks.id });
      if (updated.length === 0) return false;
      await tx.insert(taskEvents).values({
        taskId,
        actorId: me.id,
        eventType: "archived",
        fromValue: null,
        toValue: null,
      });
      return true;
    });
    if (!found) return { ok: false, error: "Task not found — it may already be gone." };
  } catch (err) {
    return { ok: false, error: `Could not archive: ${(err as Error).message}` };
  }
  afterResponse(() => reconcileTaskEvent(taskId)); // remove from the doer's calendar
  revalidateTaskRoutes();
  return { ok: true };
}

/**
 * Permanently delete a task. Destructive + irreversible — so it is
 * ADMIN-ONLY (everyone else uses Archive or Cancel). FK constraints handle
 * the cleanup: task_events + notifications cascade-delete with the row, and
 * any linked documents are unlinked (task_id → null). For the soft path,
 * use archiveTask / setTaskStatus("cancelled").
 */
export async function deleteTask(
  taskId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isUuid(taskId)) return { ok: false, error: "Invalid task id." };
  const me = await requireUser();
  if (!me.isAdmin) {
    return { ok: false, error: "Only admins can permanently delete a task." };
  }
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  // The compulsory weekly Bulk Upload task is never deleted (the database
  // refuses too: the week row references it ON DELETE RESTRICT).
  if (await isProtectedWeeklyTask(taskId)) return { ok: false, error: PROTECTED_TASK_MESSAGE };

  // Grab the calendar pointers before the row (and its columns) are gone.
  const doomed = await db.query.tasks.findFirst({
    where: eq(tasks.id, taskId),
    columns: { googleEventId: true, googleSyncedDoerId: true },
  });

  try {
    const deleted = await db
      .delete(tasks)
      .where(eq(tasks.id, taskId))
      .returning({ id: tasks.id });
    if (deleted.length === 0) {
      return { ok: false, error: "Task not found — it may already be deleted." };
    }
  } catch (err) {
    return { ok: false, error: `Could not delete: ${(err as Error).message}` };
  }

  if (doomed?.googleEventId) {
    afterResponse(() =>
      removeTaskEvent({
        googleEventId: doomed.googleEventId,
        googleSyncedDoerId: doomed.googleSyncedDoerId,
      }),
    );
  }
  revalidateTaskRoutes();
  return { ok: true };
}

export async function unarchiveTask(
  taskId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isUuid(taskId)) return { ok: false, error: "Invalid task id." };
  const me = await requireUser();
  if (!me.isAdmin) {
    return { ok: false, error: "Only admins can restore a task from the archive." };
  }
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  try {
    const found = await db.transaction(async (tx) => {
      const updated = await tx
        .update(tasks)
        .set({ archived: false })
        .where(eq(tasks.id, taskId))
        .returning({ id: tasks.id });
      if (updated.length === 0) return false;
      await tx.insert(taskEvents).values({
        taskId,
        actorId: me.id,
        eventType: "restored",
        fromValue: null,
        toValue: null,
      });
      return true;
    });
    if (!found) return { ok: false, error: "Task not found — it may already be gone." };
  } catch (err) {
    return { ok: false, error: `Could not restore: ${(err as Error).message}` };
  }
  afterResponse(() => reconcileTaskEvent(taskId)); // re-add to the doer's calendar
  revalidateTaskRoutes();
  return { ok: true };
}

/**
 * Move the task to a new status.  Honours the transition matrix
 * (lib/auth/status-transitions.ts) — refuses transitions the actor's
 * role can't perform.  Writes a `status_changed` audit event with the
 * from + to values.  Optimistic-lock: caller passes the expected
 * updated_at so concurrent edits cleanly fail with "stale".
 */
export async function setTaskStatus(
  taskId: string,
  status: TaskStatus,
  expectedUpdatedAt: string,
  note?: string,
): Promise<
  // `updatedAt` is the row's NEW optimistic-lock token. Returning it lets a
  // client chain a second write (the kanban's Undo, say) without waiting for
  // the router refresh to hand back a fresh row — otherwise the follow-up
  // ships the pre-move token and is correctly rejected as stale.
  | { ok: true; updatedAt: string }
  | {
      ok: false;
      error: "invalid" | "not-found" | "forbidden" | "stale";
      message?: string;
    }
> {
  const me = await requireUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return { ok: false, error: "invalid", message: limited.error };

  // Delegate to the transport-agnostic core (shared with the mobile API so the
  // permission matrix + audit + notifications never diverge between clients).
  const result = await applyTaskStatusChange(
    { id: me.id, name: me.name, isAdmin: me.isAdmin },
    taskId,
    status,
    expectedUpdatedAt,
    note,
  );
  if (!result.ok) return result;

  revalidateTaskRoutes();
  revalidatePath(`/tasks/${taskId}`);
  return { ok: true, updatedAt: result.updatedAt };
}

export async function setTaskPriority(
  taskId: string,
  priority: TaskPriority,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isUuid(taskId)) return { ok: false, error: "Invalid task id." };
  if (!TASK_PRIORITIES.includes(priority))
    return { ok: false, error: "Unknown priority." };
  const me = await requireUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  try {
    const outcome = await db.transaction(async (tx) => {
      // SELECT ... FOR UPDATE serialises concurrent edits on the same row:
      // two simultaneous priority changes would otherwise both read the same
      // `priority`, both pass the idempotency check, and both write — last
      // writer silently wins. The row lock blocks the second txn until the
      // first commits.
      const locked = await tx
        .select({ priority: tasks.priority })
        .from(tasks)
        .where(eq(tasks.id, taskId))
        .for("update");
      const current = locked[0];
      if (!current) return "not-found" as const;
      if (current.priority === priority) return "noop" as const; // idempotent
      const updated = await tx
        .update(tasks)
        .set({ priority })
        .where(eq(tasks.id, taskId))
        .returning({ id: tasks.id });
      if (updated.length === 0) return "not-found" as const;
      await tx.insert(taskEvents).values({
        taskId,
        actorId: me.id,
        eventType: "priority_changed",
        fromValue: { priority: current.priority },
        toValue: { priority },
      });
      return "ok" as const;
    });
    if (outcome === "not-found") return { ok: false, error: "Task not found." };
  } catch (err) {
    return { ok: false, error: `Could not change priority: ${(err as Error).message}` };
  }
  revalidateTaskRoutes();
  return { ok: true };
}

/**
 * #7 — My Day kanban: drag a task onto a day column to reschedule it.
 * Sets due_at to noon IST of the target calendar day. Returns a typed
 * result so the board can toast on failure instead of crashing.
 */
export async function rescheduleTask(
  taskId: string,
  dueYmd: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isUuid(taskId)) return { ok: false, error: "Invalid task id." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueYmd))
    return { ok: false, error: "Invalid date." };
  const me = await requireUser();
  if (!me.isAdmin) {
    return { ok: false, error: "Only admins can reschedule a task." };
  }
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;

  const dueAt = new Date(`${dueYmd}T12:00:00+05:30`);
  if (isNaN(dueAt.getTime())) return { ok: false, error: "Invalid date." };

  try {
    const updated = await db
      .update(tasks)
      .set({ dueAt })
      .where(eq(tasks.id, taskId))
      .returning({ id: tasks.id });
    if (updated.length === 0) return { ok: false, error: "Task not found." };
  } catch (err) {
    return { ok: false, error: `Could not reschedule: ${(err as Error).message}` };
  }

  // A reschedule moves the plan row's target date with it — otherwise the
  // register kept showing the old one and pushed it straight back the next
  // time anything on the row was edited.
  afterResponse(() => mirrorTaskToNode(taskId));
  revalidateTaskRoutes();
  return { ok: true };
}

export async function reassignDoer(
  taskId: string,
  doerId: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isUuid(taskId)) return { ok: false, error: "Invalid task id." };
  if (!isUuid(doerId)) return { ok: false, error: "Invalid employee id." };
  const me = await requireUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  // The weekly Bulk Upload task follows the employee configured in Admin &
  // Master Setup, as in reassignTask and bulkReassignDoer.
  if (await isProtectedWeeklyTask(taskId)) return { ok: false, error: PROTECTED_TASK_MESSAGE };
  try {
    const outcome = await db.transaction(async (tx) => {
      // FOR UPDATE so two concurrent reassigns serialise — see
      // setTaskPriority for the rationale.
      const locked = await tx
        .select({ doerId: tasks.doerId })
        .from(tasks)
        .where(eq(tasks.id, taskId))
        .for("update");
      const current = locked[0];
      if (!current) return "not-found" as const;
      if (current.doerId === doerId) return "noop" as const; // idempotent
      const updated = await tx
        .update(tasks)
        .set({ doerId })
        .where(eq(tasks.id, taskId))
        .returning({ id: tasks.id });
      if (updated.length === 0) return "not-found" as const;
      await tx.insert(taskEvents).values({
        taskId,
        actorId: me.id,
        eventType: "reassigned",
        fromValue: { doerId: current.doerId },
        toValue: { doerId },
      });
      return "ok" as const;
    });
    if (outcome === "not-found") return { ok: false, error: "Task not found." };
  } catch (err) {
    return { ok: false, error: `Could not reassign: ${(err as Error).message}` };
  }
  // Move the event off the old doer's calendar and onto the new doer's.
  afterResponse(() => reconcileTaskEvent(taskId));
  // …and the plan row's Doer with it, so the register does not still name the
  // person who handed the work on.
  afterResponse(() => mirrorTaskToNode(taskId));
  revalidateTaskRoutes();
  return { ok: true };
}

// ───────────────────────── Bulk / multi-select actions ─────────────────────
//
// Power the task-list "select many → act" toolbar. Each takes an array of
// task ids, applies ONE rate-limit check (not per-row), batches the DB writes
// (`inArray`), writes one audit row per task, and revalidates once.
//
// Permissions mirror the single-task actions: status honours the transition
// matrix per task (rows the actor can't move are skipped, not failed);
// priority + reassign are open to any signed-in user; archive + delete are
// admin-only. Bulk ops intentionally DON'T fan out per-task notifications — a
// 50-task sweep would flood every participant's inbox (single-task actions
// still notify).

const MAX_BULK = 500;

type BulkResult =
  | { ok: true; updated: number; skipped: number }
  | { ok: false; error: string };

function parseBulkIds(taskIds: unknown): string[] | null {
  if (!Array.isArray(taskIds)) return null;
  const ids = Array.from(
    new Set(taskIds.filter((x): x is string => typeof x === "string")),
  );
  if (ids.length === 0 || ids.length > MAX_BULK) return null;
  if (!ids.every(isUuid)) return null;
  return ids;
}

export async function bulkSetStatus(
  taskIds: string[],
  status: TaskStatus,
): Promise<BulkResult> {
  const ids = parseBulkIds(taskIds);
  if (!ids) return { ok: false, error: "Invalid selection." };
  if (!TASK_STATUSES.includes(status))
    return { ok: false, error: "Unknown status." };
  const me = await requireUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;

  const rows = await db
    .select({
      id: tasks.id,
      status: tasks.status,
      doerId: tasks.doerId,
      initiatorId: tasks.initiatorId,
      createdById: tasks.createdById,
    })
    .from(tasks)
    .where(inArray(tasks.id, ids));

  // Honour the transition matrix per task; silently skip rows this actor's
  // role can't move (reported back as `skipped`). A compulsory weekly Bulk
  // Upload task is skipped for the closing statuses, as in the single path.
  const protectedIds = ["done", "abandoned", "cancelled", "transferred"].includes(status) ? await protectedWeeklyTaskIds(rows.map((r) => r.id)) : new Set<string>();
  const prevStatus = new Map(rows.map((r) => [r.id, r.status]));
  const allowed = rows
    .filter((r) => !protectedIds.has(r.id))
    .filter((r) => {
      const role: ActorRole = me.isAdmin
        ? "admin"
        : r.doerId === me.id
          ? "doer"
          : r.initiatorId === me.id
            ? "initiator"
            : r.createdById === me.id
              ? "creator"
              : "stranger";
      return canTransitionTo(r.status, status, role);
    })
    .map((r) => r.id);

  if (allowed.length === 0) return { ok: true, updated: 0, skipped: ids.length };

  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      await tx
        .update(tasks)
        .set({ status, updatedAt: now, completedAt: status === "done" ? now : null })
        .where(inArray(tasks.id, allowed));
      await tx.insert(taskEvents).values(
        allowed.map((id) => ({
          taskId: id,
          actorId: me.id,
          eventType: "status_changed" as const,
          fromValue: { status: prevStatus.get(id) },
          toValue: { status },
        })),
      );
    });
  } catch (err) {
    return { ok: false, error: `Could not update: ${(err as Error).message}` };
  }
  for (const id of allowed) afterResponse(() => reconcileTaskEvent(id));
  // Same rule as the single-task path: approving archives immediately when the
  // setting is on.
  if (status === "approved") {
    for (const id of allowed) await archiveIfApproved(id);
  }
  revalidateTaskRoutes();
  return { ok: true, updated: allowed.length, skipped: ids.length - allowed.length };
}

export async function bulkSetPriority(
  taskIds: string[],
  priority: TaskPriority,
): Promise<BulkResult> {
  const ids = parseBulkIds(taskIds);
  if (!ids) return { ok: false, error: "Invalid selection." };
  if (!TASK_PRIORITIES.includes(priority))
    return { ok: false, error: "Unknown priority." };
  const me = await requireUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;

  const rows = await db
    .select({ id: tasks.id, priority: tasks.priority })
    .from(tasks)
    .where(inArray(tasks.id, ids));
  const prev = new Map(rows.map((r) => [r.id, r.priority]));
  const changed = rows.filter((r) => r.priority !== priority).map((r) => r.id);
  if (changed.length === 0) return { ok: true, updated: 0, skipped: ids.length };

  try {
    await db.transaction(async (tx) => {
      await tx.update(tasks).set({ priority }).where(inArray(tasks.id, changed));
      await tx.insert(taskEvents).values(
        changed.map((id) => ({
          taskId: id,
          actorId: me.id,
          eventType: "priority_changed" as const,
          fromValue: { priority: prev.get(id) },
          toValue: { priority },
        })),
      );
    });
  } catch (err) {
    return { ok: false, error: `Could not update: ${(err as Error).message}` };
  }
  revalidateTaskRoutes();
  return { ok: true, updated: changed.length, skipped: ids.length - changed.length };
}

export async function bulkReassignDoer(
  taskIds: string[],
  doerId: string,
): Promise<BulkResult> {
  const ids = parseBulkIds(taskIds);
  if (!ids) return { ok: false, error: "Invalid selection." };
  if (!isUuid(doerId)) return { ok: false, error: "Invalid doer." };
  const me = await requireUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;

  const [target] = await db
    .select({ id: employees.id })
    .from(employees)
    .where(and(eq(employees.id, doerId), eq(employees.isActive, true)))
    .limit(1);
  if (!target) return { ok: false, error: "That employee can't take tasks." };

  const rows = await db
    .select({ id: tasks.id, doerId: tasks.doerId })
    .from(tasks)
    .where(inArray(tasks.id, ids));
  const prev = new Map(rows.map((r) => [r.id, r.doerId]));
  // The weekly Bulk Upload task follows its configured assignee, not a bulk reassign.
  const protectedIds = await protectedWeeklyTaskIds(rows.map((r) => r.id));
  const changed = rows.filter((r) => r.doerId !== doerId && !protectedIds.has(r.id)).map((r) => r.id);
  if (changed.length === 0) return { ok: true, updated: 0, skipped: ids.length };

  try {
    await db.transaction(async (tx) => {
      await tx.update(tasks).set({ doerId }).where(inArray(tasks.id, changed));
      await tx.insert(taskEvents).values(
        changed.map((id) => ({
          taskId: id,
          actorId: me.id,
          eventType: "reassigned" as const,
          fromValue: { doerId: prev.get(id) },
          toValue: { doerId },
        })),
      );
    });
  } catch (err) {
    return { ok: false, error: `Could not reassign: ${(err as Error).message}` };
  }
  for (const id of changed) afterResponse(() => reconcileTaskEvent(id));
  // Plan rows behind any of these follow their task's doer — see
  // `mirrorTaskToNode`. One query decides which ids are linked at all.
  afterResponse(() => mirrorTasksToNodes(changed));
  revalidateTaskRoutes();
  return { ok: true, updated: changed.length, skipped: ids.length - changed.length };
}

export async function bulkSetSubject(
  taskIds: string[],
  subject: string,
): Promise<BulkResult> {
  const ids = parseBulkIds(taskIds);
  if (!ids) return { ok: false, error: "Invalid selection." };
  const value = typeof subject === "string" ? subject.trim() : "";
  if (!value || value.length > 80)
    return { ok: false, error: "Invalid subject." };
  const me = await requireUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;

  const rows = await db
    .select({ id: tasks.id, subject: tasks.subject })
    .from(tasks)
    .where(inArray(tasks.id, ids));
  const prev = new Map(rows.map((r) => [r.id, r.subject]));
  const changed = rows.filter((r) => r.subject !== value).map((r) => r.id);
  if (changed.length === 0) return { ok: true, updated: 0, skipped: ids.length };

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(tasks)
        .set({ subject: value, updatedAt: new Date() })
        .where(inArray(tasks.id, changed));
      await tx.insert(taskEvents).values(
        changed.map((id) => ({
          taskId: id,
          actorId: me.id,
          eventType: "field_updated" as const,
          fromValue: { field: "subject", value: prev.get(id) ?? null },
          toValue: { field: "subject", value },
        })),
      );
    });
  } catch (err) {
    return { ok: false, error: `Could not update: ${(err as Error).message}` };
  }
  afterResponse(() => mirrorTasksToNodes(changed));
  revalidateTaskRoutes();
  return { ok: true, updated: changed.length, skipped: ids.length - changed.length };
}

export async function bulkSetClient(
  taskIds: string[],
  client: string,
): Promise<BulkResult> {
  const ids = parseBulkIds(taskIds);
  if (!ids) return { ok: false, error: "Invalid selection." };
  const value = typeof client === "string" ? client.trim() : "";
  if (!value || value.length > 120)
    return { ok: false, error: "Invalid client." };
  const me = await requireUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;

  const rows = await db
    .select({ id: tasks.id, client: tasks.client })
    .from(tasks)
    .where(inArray(tasks.id, ids));
  const prev = new Map(rows.map((r) => [r.id, r.client]));
  const changed = rows.filter((r) => r.client !== value).map((r) => r.id);
  if (changed.length === 0) return { ok: true, updated: 0, skipped: ids.length };

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(tasks)
        .set({ client: value, updatedAt: new Date() })
        .where(inArray(tasks.id, changed));
      await tx.insert(taskEvents).values(
        changed.map((id) => ({
          taskId: id,
          actorId: me.id,
          eventType: "field_updated" as const,
          fromValue: { field: "client", value: prev.get(id) ?? null },
          toValue: { field: "client", value },
        })),
      );
    });
  } catch (err) {
    return { ok: false, error: `Could not update: ${(err as Error).message}` };
  }
  revalidateTaskRoutes();
  return { ok: true, updated: changed.length, skipped: ids.length - changed.length };
}

/**
 * The manager's verdict over a selection — the second half of the bulk bar's
 * "Manager Status" menu.
 *
 * Deliberately a SEPARATE action from `bulkSetStatus`: the two write two
 * different columns. `status` is the doer's progress report; `approval_status`
 * is the manager's ruling on finished work, and collapsing them is the classic
 * mistake this module is built to avoid. The bar routes "Mark Hold On" and
 * "Mark Done" to bulkSetStatus and the three verdicts here.
 *
 * Admin-only, mirroring the single-task `setTaskApprovalStatus`. Rows already
 * carrying the verdict are counted as skipped rather than rewritten, so the
 * toast's number matches what actually changed.
 */
export async function bulkSetApprovalStatus(
  taskIds: string[],
  approvalStatus: ApprovalStatus,
): Promise<BulkResult> {
  const ids = parseBulkIds(taskIds);
  if (!ids) return { ok: false, error: "Invalid selection." };
  if (!APPROVAL_STATUSES.includes(approvalStatus))
    return { ok: false, error: "Invalid approval status." };
  const me = await requireUser();
  if (!me.isAdmin)
    return { ok: false, error: "Only admins can set an approval status." };
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;

  const rows = await db
    .select({ id: tasks.id, approvalStatus: tasks.approvalStatus })
    .from(tasks)
    .where(inArray(tasks.id, ids));
  const prev = new Map(rows.map((r) => [r.id, r.approvalStatus]));
  const changed = rows
    .filter((r) => r.approvalStatus !== approvalStatus)
    .map((r) => r.id);
  if (changed.length === 0) return { ok: true, updated: 0, skipped: ids.length };

  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      await tx
        .update(tasks)
        .set({ approvalStatus, updatedAt: now })
        .where(inArray(tasks.id, changed));
      await tx.insert(taskEvents).values(
        changed.map((id) => ({
          taskId: id,
          actorId: me.id,
          eventType: "field_updated" as const,
          fromValue: { field: "approvalStatus", value: prev.get(id) ?? null },
          toValue: { field: "approvalStatus", value: approvalStatus },
        })),
      );
    });
  } catch (err) {
    return { ok: false, error: `Could not update: ${(err as Error).message}` };
  }

  // Same rule as the single-task path: approving archives immediately. Run
  // outside the transaction so a slow follow-up never holds the row locks.
  if (approvalStatus === "approved") {
    for (const id of changed) await archiveIfApproved(id);
  }

  revalidateTaskRoutes();
  return { ok: true, updated: changed.length, skipped: ids.length - changed.length };
}

export async function bulkArchive(taskIds: string[]): Promise<BulkResult> {
  const ids = parseBulkIds(taskIds);
  if (!ids) return { ok: false, error: "Invalid selection." };
  const me = await requireUser();
  if (!me.isAdmin) return { ok: false, error: "Only admins can archive tasks." };
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;

  const rows = await db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(inArray(tasks.id, ids), eq(tasks.archived, false)));
  const protectedIds = await protectedWeeklyTaskIds(rows.map((r) => r.id));
  const toArchive = rows.map((r) => r.id).filter((id) => !protectedIds.has(id));
  if (toArchive.length === 0) return { ok: true, updated: 0, skipped: ids.length };

  try {
    await db.transaction(async (tx) => {
      await tx.update(tasks).set({ archived: true }).where(inArray(tasks.id, toArchive));
      await tx.insert(taskEvents).values(
        toArchive.map((id) => ({
          taskId: id,
          actorId: me.id,
          eventType: "archived" as const,
          fromValue: null,
          toValue: null,
        })),
      );
    });
  } catch (err) {
    return { ok: false, error: `Could not archive: ${(err as Error).message}` };
  }
  for (const id of toArchive) afterResponse(() => reconcileTaskEvent(id));
  revalidateTaskRoutes();
  return { ok: true, updated: toArchive.length, skipped: ids.length - toArchive.length };
}

export async function bulkDelete(taskIds: string[]): Promise<BulkResult> {
  const ids = parseBulkIds(taskIds);
  if (!ids) return { ok: false, error: "Invalid selection." };
  const me = await requireUser();
  if (!me.isAdmin) return { ok: false, error: "Only admins can delete tasks." };
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;

  // Capture calendar pointers before the rows (and their columns) are gone.
  // A compulsory weekly Bulk Upload task is left out (never deleted).
  const protectedIds = await protectedWeeklyTaskIds(ids);
  const doomed = (
    await db
      .select({
        id: tasks.id,
        googleEventId: tasks.googleEventId,
        googleSyncedDoerId: tasks.googleSyncedDoerId,
      })
      .from(tasks)
      .where(inArray(tasks.id, ids))
  ).filter((d) => !protectedIds.has(d.id));
  if (doomed.length === 0) return { ok: true, updated: 0, skipped: ids.length };

  try {
    await db.delete(tasks).where(inArray(tasks.id, doomed.map((d) => d.id)));
  } catch (err) {
    return { ok: false, error: `Could not delete: ${(err as Error).message}` };
  }
  for (const d of doomed) {
    if (d.googleEventId) {
      afterResponse(() =>
        removeTaskEvent({
          googleEventId: d.googleEventId,
          googleSyncedDoerId: d.googleSyncedDoerId,
        }),
      );
    }
  }
  revalidateTaskRoutes();
  return { ok: true, updated: doomed.length, skipped: ids.length - doomed.length };
}

/**
 * Change who can see an existing task.
 *
 * Restricted to people who are ON the task (or a super-admin): visibility is
 * not an ordinary editable field, because widening it is a disclosure and
 * narrowing it can hide a task from the person doing the work.
 */
/**
 * Turn a thrown driver error into something worth showing a user.
 *
 * The remote pool drops connections and its hostname intermittently fails to
 * resolve; both surface as `ECONNRESET` / `ENOTFOUND` wrapped in drizzle's
 * "Failed query: select ..." message. Dumping that whole SQL string into a
 * toast tells the user nothing and leaks the schema, so connection faults get
 * a plain sentence and anything else keeps its own message.
 */
function dbErrorMessage(err: unknown, doing: string): string {
  const text = `${(err as Error)?.message ?? ""} ${
    ((err as { cause?: Error })?.cause?.message ?? "")
  }`;
  const transient = /ECONNRESET|ENOTFOUND|ETIMEDOUT|ECONNREFUSED|EPIPE|CONNECTION_|timeout/i.test(
    text,
  );
  return transient
    ? `Couldn't reach the database to ${doing}. Try again in a moment.`
    : `Couldn't ${doing}: ${(err as Error)?.message ?? "unknown error"}`;
}

export async function setTaskVisibility(
  taskId: string,
  input: SetVisibilityInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isUuid(taskId)) return { ok: false, error: "Invalid task id." };
  const me = await requireUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;

  const parsed = SetVisibilitySchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  // "Specific people" is admin-only, on the edit path as well as create.
  if (parsed.data.visibility === "restricted" && !me.isAdmin) {
    return { ok: false, error: "Only an admin can share a task with specific people." };
  }

  // Guarded: an unhandled throw from here does NOT become a toast, it escapes
  // the action, and React re-throws it inside the caller's `useTransition` —
  // which lands on the (app) error boundary and replaces the whole screen with
  // "That didn't go through". A read that failed is worth a message, not the
  // user losing their place.
  let current: {
    id: string;
    visibility: Visibility;
    doerId: string | null;
    initiatorId: string | null;
    createdById: string | null;
  } | undefined;
  try {
    current = await db.query.tasks.findFirst({
      where: eq(tasks.id, taskId),
      columns: {
        id: true,
        visibility: true,
        doerId: true,
        initiatorId: true,
        createdById: true,
      },
    });
  } catch (err) {
    console.error("[setTaskVisibility] could not load task", { taskId, err });
    return { ok: false, error: dbErrorMessage(err, "load this task") };
  }
  if (!current) return { ok: false, error: "Task not found." };

  const onTheTask =
    current.doerId === me.id ||
    current.initiatorId === me.id ||
    current.createdById === me.id;
  if (!onTheTask && !me.isAdmin && !isSuperAdmin(me.email)) {
    return { ok: false, error: "Only someone on this task, or an admin, can change who sees it." };
  }

  try {
    await db.transaction(async (tx) => {
      await tx
        .update(tasks)
        .set({ visibility: parsed.data.visibility, updatedAt: new Date() })
        .where(eq(tasks.id, taskId));
      // Rewrite the audience wholesale rather than diffing — the list is tiny
      // and a partial update is how stale grants survive a narrowing edit.
      await tx.delete(taskAudience).where(eq(taskAudience.taskId, taskId));
      if (parsed.data.visibility === "restricted" && parsed.data.audience.length > 0) {
        await tx.insert(taskAudience).values(
          parsed.data.audience.map((a) => ({
            taskId,
            kind: a.kind,
            refId: a.kind === "management" ? null : a.refId,
          })),
        );
      }
    });
  } catch (err) {
    console.error("[setTaskVisibility] write failed", { taskId, err });
    return { ok: false, error: dbErrorMessage(err, "save who can see this task") };
  }

  try {
    await db.insert(taskEvents).values({
      taskId,
      actorId: me.id,
      eventType: "visibility_changed",
      fromValue: { visibility: current.visibility },
      toValue: { visibility: parsed.data.visibility, audience: parsed.data.audience },
    });
  } catch (err) {
    console.error("[setTaskVisibility] audit write failed", err);
  }

  // Also guarded, and deliberately AFTER the write is already committed: if
  // busting the caches fails, the change still happened. Reporting failure
  // here would tell the user their task did not change when it did, and
  // throwing would take the screen down over a stale cache entry.
  try {
    revalidateTaskRoutes();
    revalidatePath(`/tasks/${taskId}`);
  } catch (err) {
    console.error("[setTaskVisibility] revalidate failed", { taskId, err });
  }
  return { ok: true };
}

export async function createTask(input: CreateTaskInput): Promise<
  | { ok: true; id: string; ids: string[] }
  | { ok: false; error: string }
> {
  const me = await requireUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;

  // Delegate to the shared core (same rules as the mobile create API).
  const result = await createTasksCore(
    { id: me.id, name: me.name, isAdmin: me.isAdmin },
    input,
  );
  if (!result.ok) return result;

  revalidateTaskRoutes();
  return result;
}

/**
 * Quick Dump — create a batch of UNASSIGNED tasks from bare titles. Open to
 * every signed-in user (the same people who can open New Task): the tasks are
 * created in the caller's own name (creator + initiator), with Personal or
 * Everyone visibility only, so it grants nothing New Task doesn't. A doer is
 * assigned later from the Kanban's Unassigned column (admins see the whole
 * pool; everyone else sees their own dumps there).
 */
export async function quickDumpTasks(
  titles: string[],
  visibility: Visibility = "private",
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const me = await requireUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  if (!Array.isArray(titles)) return { ok: false, error: "Invalid input." };
  // 'restricted' needs an audience, which quick dump has no UI for — it's a
  // capture box, not a sharing dialog. Personal or Everyone only.
  if (visibility !== "private" && visibility !== "internal") {
    return { ok: false, error: "Quick Dump supports Personal or Everyone only." };
  }

  const result = await createUnassignedTasks(
    { id: me.id, name: me.name },
    titles,
    visibility,
  );
  if (!result.ok) return result;

  revalidateTaskRoutes();
  return { ok: true, count: result.ids.length };
}

/** Fields for completing a pool task (filling in the details Mihir skipped at
 *  quick-dump time, and optionally assigning a doer). */
export interface CompletePooledInput {
  title: string; // the task title (editable — seeded from the quick-dump text)
  client: string | null; // the client name (separate from the title)
  subject: string | null;
  description: string | null;
  priority: string;
  dueAt: string | null; // ISO; null keeps the existing due date
  doerId: string | null; // null keeps it unassigned
}

/**
 * Complete a pool task — the "New Task-like panel" that opens when you click an
 * unassigned task. Fills in client/subject/description/priority/due and,
 * optionally, assigns a doer (first assignment out of the pool). Admins and
 * the super-admins may complete any task; everyone else only an unassigned
 * task they may already edit (canCompletePoolTask: their own quick dump).
 */
export async function completePooledTask(
  taskId: string,
  input: CompletePooledInput,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!isUuid(taskId)) return { ok: false, error: "Invalid task id." };
  const me = await requireUser();
  // Admins and the super-admins may complete any task (canCompletePoolTask).
  const privileged = me.isAdmin || isSuperAdmin(me.email);
  if (!privileged) {
    // Checked before anything else, and a missing task gets the same answer,
    // so a stranger learns nothing about the task from this action.
    const own = await db.query.tasks.findFirst({
      where: eq(tasks.id, taskId),
      columns: { doerId: true, createdById: true, initiatorId: true, status: true },
    });
    if (!own || !canCompletePoolTask(me, own)) {
      return { ok: false, error: "You don't have access to complete pool tasks." };
    }
  }
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;

  const title = (input.title ?? "").trim();
  if (!title) return { ok: false, error: "Title is required." };
  const client = input.client?.trim() || null;
  if (!(TASK_PRIORITIES as readonly string[]).includes(input.priority)) {
    return { ok: false, error: "Invalid priority." };
  }
  const doerId = input.doerId ?? null;
  if (doerId !== null && !isUuid(doerId)) return { ok: false, error: "Invalid doer." };
  let dueAt: Date | null = null;
  if (input.dueAt) {
    const d = new Date(input.dueAt);
    if (Number.isNaN(d.getTime())) return { ok: false, error: "Invalid due date." };
    dueAt = d;
  }
  const subject = input.subject?.trim() || null;
  const description = input.description?.trim() || null;

  const current = await db.query.tasks.findFirst({ where: eq(tasks.id, taskId) });
  if (!current) return { ok: false, error: "Task not found." };
  // Never a pool task, but this action can write any task's doer: keep the
  // weekly Bulk Upload task on its configured assignee.
  if (await isProtectedWeeklyTask(taskId)) return { ok: false, error: PROTECTED_TASK_MESSAGE };

  const now = new Date();
  try {
    const saved = await db
      .update(tasks)
      .set({
        title,
        client, // the client name, entered separately from the title
        subject,
        description,
        priority: input.priority as (typeof TASK_PRIORITIES)[number],
        ...(dueAt ? { dueAt } : {}),
        doerId,
        updatedAt: now,
      })
      .where(
        and(
          eq(tasks.id, taskId),
          // Everyone else's right rests on the task still being their own
          // unassigned, pending one: re-check that in the write itself, so a
          // doer assigned (or a status change) in the meantime isn't overwritten.
          privileged
            ? undefined
            : and(isNull(tasks.doerId), inArray(tasks.status, [...PENDING_STATUSES])),
        ),
      )
      .returning({ id: tasks.id });
    if (saved.length === 0) {
      return { ok: false, error: "This task changed in the meantime. Reload and try again." };
    }
    await db.insert(taskEvents).values({
      taskId,
      actorId: me.id,
      eventType: "field_updated",
      fromValue: { doerId: current.doerId, title: current.title },
      toValue: { doerId, title },
    });
  } catch (err) {
    return { ok: false, error: `Could not save: ${(err as Error).message}` };
  }

  // Notify the newly-assigned doer — first assignment out of the pool.
  if (doerId && doerId !== me.id && doerId !== current.doerId) {
    const label = taskLabel({ subject, title });
    afterResponse(() =>
      notify({
        userId: doerId,
        kind: "task_assigned",
        title: `${me.name} assigned you '${label}'`,
        taskId,
        actorId: me.id,
      }),
    );
  }
  afterResponse(() => reconcileTaskEvent(taskId));
  revalidateTaskRoutes();
  return { ok: true };
}

/**
 * Appends a new client to the shared roster, used by the "+ Add new
 * client…" affordance on the task forms. Any authenticated user may add
 * one (see migration 0022 RLS). Case-insensitive dedupe: if the name
 * already exists we return the canonical stored spelling instead of
 * erroring, so the picker can just select it.
 */
export async function quickAddClient(
  rawName: string,
): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  await requireUser();

  const parsed = CreateClientSchema.safeParse({ name: rawName });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid name" };
  }
  const name = parsed.data.name;

  const existing = await db
    .select({ name: clients.name })
    .from(clients)
    .where(sql`lower(${clients.name}) = lower(${name})`)
    .limit(1);
  if (existing[0]) {
    return { ok: true, name: existing[0].name };
  }

  try {
    const [row] = await db
      .insert(clients)
      .values({ name })
      .returning({ name: clients.name });
    if (!row) return { ok: false, error: "Insert returned no row" };
    revalidateTaskRoutes();
    revalidatePath("/tasks/new");
    // Bust the cached client list so the picker picks up the new name.
    updateTag(CACHE_TAGS.clients);
    return { ok: true, name: row.name };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    // Lost a race to a concurrent insert — fetch the winner and return it.
    if (msg.includes("clients_name_unique")) {
      const [winner] = await db
        .select({ name: clients.name })
        .from(clients)
        .where(sql`lower(${clients.name}) = lower(${name})`)
        .limit(1);
      if (winner) return { ok: true, name: winner.name };
    }
    return { ok: false, error: `DB: ${msg}` };
  }
}

/**
 * Appends a new subject to the shared roster, used by the "+ Add new
 * subject…" affordance on the task forms. Mirrors quickAddClient.
 */
export async function quickAddSubject(
  rawName: string,
): Promise<{ ok: true; name: string } | { ok: false; error: string }> {
  await requireUser();

  const parsed = CreateSubjectSchema.safeParse({ name: rawName });
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid name" };
  }
  const name = parsed.data.name;

  const existing = await db
    .select({ name: subjects.name })
    .from(subjects)
    .where(sql`lower(${subjects.name}) = lower(${name})`)
    .limit(1);
  if (existing[0]) {
    return { ok: true, name: existing[0].name };
  }

  try {
    const [row] = await db
      .insert(subjects)
      .values({ name })
      .returning({ name: subjects.name });
    if (!row) return { ok: false, error: "Insert returned no row" };
    revalidateTaskRoutes();
    revalidatePath("/tasks/new");
    return { ok: true, name: row.name };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes("subjects_name_unique")) {
      const [winner] = await db
        .select({ name: subjects.name })
        .from(subjects)
        .where(sql`lower(${subjects.name}) = lower(${name})`)
        .limit(1);
      if (winner) return { ok: true, name: winner.name };
    }
    return { ok: false, error: `DB: ${msg}` };
  }
}

/**
 * Edits the editable subset of fields on a task.
 *
 * Optimistic-concurrency: caller passes `expectedUpdatedAt`; if the
 * row's current `updated_at` differs, the update affects zero rows
 * and we return `{ ok: false, error: "stale" }`.  The caller should
 * reload the page.
 *
 * Permission: creator OR initiator (while pending) OR admin.
 * RLS is the canonical defense; we also guard in app code so the
 * user gets a sensible message instead of an opaque DB error.
 */
export async function editTaskFields(
  taskId: string,
  fields: EditTaskFieldsInput,
  expectedUpdatedAt: string,
): Promise<
  | { ok: true }
  | { ok: false; error: "invalid" | "not-found" | "forbidden" | "stale"; message?: string }
> {
  if (!isUuid(taskId)) return { ok: false, error: "invalid", message: "Bad task id" };

  const me = await requireUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return { ok: false, error: "invalid", message: limited.error };

  let parsed;
  try {
    parsed = EditTaskFieldsSchema.parse(fields);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Invalid input";
    return { ok: false, error: "invalid", message: msg };
  }

  const current = await db.query.tasks.findFirst({
    where: eq(tasks.id, taskId),
  });
  if (!current) return { ok: false, error: "not-found" };

  if (
    !canEditTaskFields({
      employee: { id: me.id, isAdmin: me.isAdmin },
      task: {
        createdById: current.createdById,
        initiatorId: current.initiatorId,
        doerId: current.doerId,
        status: current.status,
      },
    })
  ) {
    return { ok: false, error: "forbidden" };
  }

  const expectedDate = new Date(expectedUpdatedAt);
  if (Number.isNaN(expectedDate.getTime())) {
    return { ok: false, error: "invalid", message: "Bad expectedUpdatedAt" };
  }

  // Compute diff against current row.  Only changed fields go into the
  // update + audit rows.  zod has already trimmed strings and parsed
  // dueAt into a Date.
  const diff: Partial<Record<EditableTaskField, unknown>> = {};
  for (const field of EDITABLE_TASK_FIELDS) {
    if (!(field in parsed)) continue;
    const next = (parsed as Record<string, unknown>)[field];
    const prev = (current as Record<string, unknown>)[field];

    const a = next instanceof Date ? next.toISOString() : next;
    const b = prev instanceof Date ? prev.toISOString() : prev;
    if (a !== b) diff[field] = next;
  }

  if (Object.keys(diff).length === 0) {
    // No-op: nothing to update.  Treat as success.
    return { ok: true };
  }

  // Optimistic lock + bump updated_at in one statement.
  const now = new Date();
  const updated = await db
    .update(tasks)
    // The "Client Name" field edits `title`; mirror it into `client` (not an
    // audited field of its own) so sort/group stay correct after an edit.
    .set({
      ...(diff as Partial<typeof tasks.$inferInsert>),
      ...("title" in diff ? { client: parsed.title } : {}),
      updatedAt: now,
    })
    .where(and(eq(tasks.id, taskId), optimisticLockMatches(expectedDate)))
    .returning({ id: tasks.id });

  if (updated.length === 0) {
    return { ok: false, error: "stale" };
  }

  // One audit row per changed field.
  for (const [field, value] of Object.entries(diff)) {
    const fromValue = (current as Record<string, unknown>)[field];
    await db.insert(taskEvents).values({
      taskId,
      actorId: me.id,
      eventType: "field_updated",
      fromValue: {
        field,
        value: fromValue instanceof Date ? fromValue.toISOString() : fromValue,
      },
      toValue: {
        field,
        value: value instanceof Date ? (value as Date).toISOString() : value,
      },
    });
  }

  afterResponse(() => reconcileTaskEvent(taskId)); // push edits to the calendar event
  // The return leg of the plan link: a task that came from an Action or a
  // Sub-Action writes these same fields back onto its plan row, so the two
  // never disagree about a date, a doer or a subject. A no-op for a task with
  // no plan row behind it.
  afterResponse(() => mirrorTaskToNode(taskId));
  revalidateTaskRoutes();
  revalidatePath(`/tasks/${taskId}`);
  return { ok: true };
}

/**
 * Approve or decline a task that the doer has marked done.
 * - Permission: initiator OR admin, status must be "done".
 * - Optimistic-lock: caller passes expectedUpdatedAt.
 * - Side effect: writes approved_by_id, approved_at, approval_note +
 *   a `status_changed` task_events row.
 *
 * Note: M2.2 deliberately does NOT permit edits to an approval after the
 * fact (per spec "Edit audit rows (any) — — (no one)").  If the
 * initiator changes their mind, they decline the existing decision and
 * the doer reworks, producing a second `status_changed` row.
 */
export async function approveTask(
  taskId: string,
  input: ApproveInput,
  expectedUpdatedAt: string,
): Promise<
  | { ok: true }
  | {
      ok: false;
      error: "invalid" | "not-found" | "forbidden" | "stale";
      message?: string;
    }
> {
  if (!isUuid(taskId)) return { ok: false, error: "invalid", message: "Bad task id" };

  const me = await requireUser();

  let parsed: ApproveParsed;
  try {
    parsed = ApproveSchema.parse(input) as ApproveParsed;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Invalid input";
    return { ok: false, error: "invalid", message: msg };
  }

  const current = await db.query.tasks.findFirst({
    where: eq(tasks.id, taskId),
  });
  if (!current) return { ok: false, error: "not-found" };
  if (current.doerId == null) {
    return { ok: false, error: "invalid", message: "This task isn't assigned to anyone yet." };
  }
  const currentDoerId = current.doerId;

  const doerRow = await db.query.employees.findFirst({
    where: eq(employees.id, currentDoerId),
    columns: { managerId: true },
  });
  const isDoersManager = !!doerRow?.managerId && doerRow.managerId === me.id;
  const permTask = {
    createdById: current.createdById,
    initiatorId: current.initiatorId,
    doerId: current.doerId,
    status: current.status,
  };
  const permitted =
    parsed.decision === "approved"
      ? canApprove({ employee: { id: me.id, isAdmin: me.isAdmin }, task: permTask, isDoersManager })
      : canDecline({ employee: { id: me.id, isAdmin: me.isAdmin }, task: permTask });
  if (!permitted) return { ok: false, error: "forbidden" };

  const expectedDate = new Date(expectedUpdatedAt);
  if (Number.isNaN(expectedDate.getTime())) {
    return { ok: false, error: "invalid", message: "Bad expectedUpdatedAt" };
  }

  // Atomic UPDATE + audit insert — see setTaskStatus for the
  // rationale. Notifications dispatched after the txn commits.
  const now = new Date();
  const stale = await db.transaction(async (tx) => {
    const u = await tx
      .update(tasks)
      .set({
        status: parsed.decision, // "approved" | "not_approved"
        approvedById: me.id,
        approvedAt: now,
        approvalNote: parsed.note?.trim() || null,
        updatedAt: now,
      })
      .where(and(eq(tasks.id, taskId), optimisticLockMatches(expectedDate)))
      .returning({ id: tasks.id });
    if (u.length === 0) return true;
    await tx.insert(taskEvents).values({
      taskId,
      actorId: me.id,
      eventType: "status_changed",
      fromValue: { status: current.status },
      toValue: { status: parsed.decision },
      note: parsed.note?.trim() || null,
    });
    return false;
  });
  if (stale) return { ok: false, error: "stale" };
  // Approving archives immediately when the setting is on.
  if (parsed.decision === "approved") await archiveIfApproved(taskId);

  // Fan-out: tell the doer the verdict.  Approve → "approved" kind,
  // decline → "declined" kind so the recipient's UI can colour each
  // distinctly and the email subject can differ.  Body is the note.
  const label = taskLabel({ subject: current.subject, title: current.title });
  if (currentDoerId !== me.id) {
    if (parsed.decision === "approved") {
      await notify({
        userId: currentDoerId,
        kind: "approved",
        title: `${me.name} approved '${label}'`,
        body: parsed.note?.trim() || null,
        taskId,
        actorId: me.id,
      });
    } else {
      await notify({
        userId: currentDoerId,
        kind: "declined",
        title: `${me.name} declined '${label}'`,
        body: parsed.note?.trim() || null,
        taskId,
        actorId: me.id,
      });
    }
  }

  revalidateTaskRoutes();
  revalidatePath(`/tasks/${taskId}`);
  return { ok: true };
}

/**
 * Reassign the doer.  Optionally resets status to "Not Read" (dont_know).
 * - Permission: doer OR initiator OR admin, and the task must be in the
 *   pending lane (the existing canReassign predicate enforces this).
 * - Optimistic-lock: caller passes expectedUpdatedAt.
 * - Side effect: sets transferred_from_id to the previous doer; writes
 *   a `reassigned` task_events row carrying from + to doer ids.  If
 *   resetStatus is set and the task isn't already dont_know, also
 *   writes a `status_changed` row (since the matrix treats status
 *   changes and reassigns as distinct concerns).
 */
export async function reassignTask(
  taskId: string,
  input: ReassignInput,
  expectedUpdatedAt: string,
): Promise<
  | { ok: true }
  | {
      ok: false;
      error: "invalid" | "not-found" | "forbidden" | "stale";
      message?: string;
    }
> {
  if (!isUuid(taskId)) return { ok: false, error: "invalid", message: "Bad task id" };

  const me = await requireUser();

  let parsed;
  try {
    parsed = ReassignSchema.parse(input);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Invalid input";
    return { ok: false, error: "invalid", message: msg };
  }

  const current = await db.query.tasks.findFirst({
    where: eq(tasks.id, taskId),
  });
  if (!current) return { ok: false, error: "not-found" };

  if (
    !canReassign({
      employee: { id: me.id, isAdmin: me.isAdmin },
      task: {
        createdById: current.createdById,
        initiatorId: current.initiatorId,
        doerId: current.doerId,
        status: current.status,
      },
    })
  ) {
    return { ok: false, error: "forbidden" };
  }

  if (parsed.newDoerId === current.doerId) {
    // No-op: assigning to the same doer.
    return { ok: true };
  }

  // The weekly Bulk Upload task follows the employee configured in Admin &
  // Master Setup, not a reassign on the task.
  if (await isProtectedWeeklyTask(taskId)) {
    return { ok: false, error: "forbidden", message: PROTECTED_TASK_MESSAGE };
  }

  const expectedDate = new Date(expectedUpdatedAt);
  if (Number.isNaN(expectedDate.getTime())) {
    return { ok: false, error: "invalid", message: "Bad expectedUpdatedAt" };
  }

  const now = new Date();
  // sir's changes #3 — a reassign resets the task to "Not Read" (dont_know),
  // not "Not Started", so the new doer has to actually open it first.
  const shouldReset =
    parsed.resetStatus === true && current.status !== "dont_know";

  // Atomic reassign — the UPDATE, the `reassigned` audit row, and the
  // optional `status_changed` audit row all commit together or roll
  // back together.
  const stale = await db.transaction(async (tx) => {
    const u = await tx
      .update(tasks)
      .set({
        doerId: parsed.newDoerId,
        transferredFromId: current.doerId,
        updatedAt: now,
        ...(shouldReset ? { status: "dont_know" as const } : {}),
      })
      .where(and(eq(tasks.id, taskId), optimisticLockMatches(expectedDate)))
      .returning({ id: tasks.id });
    if (u.length === 0) return true;
    await tx.insert(taskEvents).values({
      taskId,
      actorId: me.id,
      eventType: "reassigned",
      fromValue: { doerId: current.doerId },
      toValue: { doerId: parsed.newDoerId, resetStatus: shouldReset },
    });
    if (shouldReset) {
      await tx.insert(taskEvents).values({
        taskId,
        actorId: me.id,
        eventType: "status_changed",
        fromValue: { status: current.status },
        toValue: { status: "dont_know" },
      });
    }
    return false;
  });
  if (stale) return { ok: false, error: "stale" };

  // Fan-out: new doer gets "to you"; old doer gets "away from you";
  // initiator (if distinct from both) gets a generic reassigned note.
  const label = taskLabel({ subject: current.subject, title: current.title });
  if (parsed.newDoerId !== me.id) {
    await notify({
      userId: parsed.newDoerId,
      kind: "reassigned",
      title: `${me.name} reassigned '${label}' to you`,
      taskId,
      actorId: me.id,
    });
  }
  if (current.doerId && current.doerId !== me.id && current.doerId !== parsed.newDoerId) {
    await notify({
      userId: current.doerId,
      kind: "reassigned",
      title: `${me.name} reassigned '${label}' away from you`,
      taskId,
      actorId: me.id,
    });
  }
  // Loop in the initiator so they know who owns the task now.
  const initiatorRecipients = dedupeRecipients(
    [current.initiatorId],
    me.id,
  ).filter((id) => id !== parsed.newDoerId && id !== current.doerId);
  for (const userId of initiatorRecipients) {
    await notify({
      userId,
      kind: "reassigned",
      title: `${me.name} reassigned '${label}'`,
      taskId,
      actorId: me.id,
    });
  }

  // Move the calendar event to the new doer's calendar.
  afterResponse(() => reconcileTaskEvent(taskId));
  // …and the plan row's Doer with it, the same as the lighter `reassignDoer`.
  afterResponse(() => mirrorTaskToNode(taskId));
  revalidateTaskRoutes();
  revalidatePath(`/tasks/${taskId}`);
  return { ok: true };
}

/**
 * Append a comment to the task's audit timeline.
 * - Permission: any task participant (creator/initiator/doer) or admin.
 * - No status change; no optimistic-lock against tasks (comments don't
 *   mutate the task row).  Always writes one `commented` task_events row
 *   with the body in `to_value.body` (jsonb stays flexible — future
 *   commit may include mention metadata).
 */
export async function addComment(
  taskId: string,
  input: CommentInput,
): Promise<
  | { ok: true }
  | {
      ok: false;
      error: "invalid" | "not-found" | "forbidden";
      message?: string;
    }
> {
  const me = await requireUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return { ok: false, error: "invalid", message: limited.error };

  // Delegate to the shared core (same rules as the mobile comment API).
  const result = await addTaskComment(
    { id: me.id, name: me.name, isAdmin: me.isAdmin },
    taskId,
    input,
  );
  if (!result.ok) return result;

  revalidatePath(`/tasks/${taskId}`);
  return { ok: true };
}

// ───────────────────────────── Tier-3 admin-only ─────────────────────────
//
// approval_status + revised_target_date are admin-only columns added in
// migration 0019. They sit alongside the existing status column rather
// than reusing it, so the doer's "status" lifecycle stays independent
// from the initiator/admin's verdict (approved | not_approved | …).

/**
 * Set or clear `approval_status` on a task. Admin-only.
 * Pass `approvalStatus: null` to clear a previous verdict.
 */
export async function setTaskApprovalStatus(
  taskId: string,
  input: SetApprovalStatusInput,
): Promise<
  | { ok: true }
  | {
      ok: false;
      error: "invalid" | "not-found" | "forbidden";
      message?: string;
    }
> {
  if (!isUuid(taskId)) {
    return { ok: false, error: "invalid", message: "Bad task id" };
  }
  const me = await requireUser();
  if (!me.isAdmin) return { ok: false, error: "forbidden" };

  let parsed;
  try {
    parsed = SetApprovalStatusSchema.parse(input);
  } catch (err) {
    return {
      ok: false,
      error: "invalid",
      message: err instanceof Error ? err.message : "Invalid input",
    };
  }

  // Pre-flight no-op check outside the txn — cheap, lets us skip
  // touching the row lock when nothing's changing.
  const preview = await db.query.tasks.findFirst({
    where: eq(tasks.id, taskId),
    columns: { id: true, approvalStatus: true },
  });
  if (!preview) return { ok: false, error: "not-found" };
  if (preview.approvalStatus === parsed.approvalStatus) {
    return { ok: true }; // no-op
  }

  // Atomic: serialise concurrent admin verdicts via SELECT FOR UPDATE
  // (no public expectedUpdatedAt parameter to lean on for optimistic
  // locking) and pair the UPDATE with its audit row.
  const now = new Date();
  const result = await db.transaction(async (tx) => {
    const locked = await tx
      .select({ approvalStatus: tasks.approvalStatus })
      .from(tasks)
      .where(eq(tasks.id, taskId))
      .for("update");
    const row = locked[0];
    if (!row) return { ok: false as const, error: "not-found" as const };
    if (row.approvalStatus === parsed.approvalStatus) {
      return { ok: true as const, noop: true as const };
    }
    await tx
      .update(tasks)
      .set({ approvalStatus: parsed.approvalStatus, updatedAt: now })
      .where(eq(tasks.id, taskId));
    await tx.insert(taskEvents).values({
      taskId,
      actorId: me.id,
      eventType: "field_updated",
      fromValue: { field: "approvalStatus", value: row.approvalStatus },
      toValue: {
        field: "approvalStatus",
        value: parsed.approvalStatus,
        ...(parsed.note ? { note: parsed.note } : {}),
      },
    });
    return { ok: true as const, noop: false as const };
  });
  if (!result.ok) return result;

  // Same rule for the admin verdict dropdown: approving archives immediately.
  if (parsed.approvalStatus === "approved") await archiveIfApproved(taskId);

  revalidateTaskRoutes();
  revalidatePath(`/tasks/${taskId}`);
  return { ok: true };
}

/**
 * Set or clear `revised_target_date` on a task. Admin-only.
 * The original `due_at` is never modified — admins set the revised
 * target alongside it so the original commitment stays auditable.
 */
export async function setTaskRevisedTargetDate(
  taskId: string,
  input: SetRevisedTargetDateInput,
): Promise<
  | { ok: true }
  | {
      ok: false;
      error: "invalid" | "not-found" | "forbidden";
      message?: string;
    }
> {
  if (!isUuid(taskId)) {
    return { ok: false, error: "invalid", message: "Bad task id" };
  }
  const me = await requireUser();
  if (!me.isAdmin) return { ok: false, error: "forbidden" };

  let parsed;
  try {
    parsed = SetRevisedTargetDateSchema.parse(input);
  } catch (err) {
    return {
      ok: false,
      error: "invalid",
      message: err instanceof Error ? err.message : "Invalid input",
    };
  }

  const nextIso = parsed.revisedTargetDate?.toISOString() ?? null;

  // Pre-flight no-op check outside the txn.
  const preview = await db.query.tasks.findFirst({
    where: eq(tasks.id, taskId),
    columns: { id: true, revisedTargetDate: true },
  });
  if (!preview) return { ok: false, error: "not-found" };
  if ((preview.revisedTargetDate?.toISOString() ?? null) === nextIso) {
    return { ok: true }; // no-op
  }

  // Atomic UPDATE + audit, with row-level lock so two admins can't
  // race on the same revised target.
  const now = new Date();
  const result = await db.transaction(async (tx) => {
    const locked = await tx
      .select({ revisedTargetDate: tasks.revisedTargetDate })
      .from(tasks)
      .where(eq(tasks.id, taskId))
      .for("update");
    const row = locked[0];
    if (!row) return { ok: false as const, error: "not-found" as const };
    const prevIso = row.revisedTargetDate?.toISOString() ?? null;
    if (prevIso === nextIso) {
      return { ok: true as const, noop: true as const };
    }
    await tx
      .update(tasks)
      .set({ revisedTargetDate: parsed.revisedTargetDate, updatedAt: now })
      .where(eq(tasks.id, taskId));
    await tx.insert(taskEvents).values({
      taskId,
      actorId: me.id,
      eventType: "field_updated",
      fromValue: { field: "revisedTargetDate", value: prevIso },
      toValue: { field: "revisedTargetDate", value: nextIso },
    });
    return { ok: true as const, noop: false as const };
  });
  if (!result.ok) return result;

  revalidateTaskRoutes();
  revalidatePath(`/tasks/${taskId}`);
  return { ok: true };
}

// ───────────────────────────── Phase 3.2 — comment edit/delete ─────────────
//
// Authors can edit/delete their own comments within 15 minutes of posting;
// admins can edit/delete any. Beyond the 15-minute window non-admins are
// frozen out — the audit trail is supposed to be ~immutable, the grace
// window is just for typo fixes / accidental sends.
//
// Edit updates the `task_events.to_value` JSONB in place, adding an
// `editedAt` stamp so the UI can render "(edited)". Delete hard-removes
// the row (the FK in notifications is `set null`, so push-rows that
// referenced it just lose the link rather than cascading).

const COMMENT_EDIT_WINDOW_MS = 15 * 60 * 1000;

function canMutateComment(
  event: { actorId: string; eventType: string; createdAt: Date },
  me: { id: string; isAdmin: boolean },
): { ok: true } | { ok: false; error: string } {
  if (event.eventType !== "commented") {
    return { ok: false, error: "Not a comment event" };
  }
  if (me.isAdmin) return { ok: true };
  if (event.actorId !== me.id) return { ok: false, error: "Forbidden" };
  if (Date.now() - event.createdAt.getTime() > COMMENT_EDIT_WINDOW_MS) {
    return { ok: false, error: "Edit window expired (15 minutes)" };
  }
  return { ok: true };
}

export async function editComment(
  eventId: string,
  input: { body: string },
): Promise<
  | { ok: true }
  | { ok: false; error: "invalid" | "not-found" | "forbidden" | "expired"; message?: string }
> {
  if (!isUuid(eventId)) return { ok: false, error: "invalid", message: "Bad event id" };
  const parsed = CommentSchema.safeParse({ body: input.body });
  if (!parsed.success) {
    return { ok: false, error: "invalid", message: parsed.error.issues[0]?.message ?? "Invalid input" };
  }

  const me = await requireUser();
  const event = await db.query.taskEvents.findFirst({
    where: eq(taskEvents.id, eventId),
  });
  if (!event) return { ok: false, error: "not-found" };

  const gate = canMutateComment(event, { id: me.id, isAdmin: me.isAdmin });
  if (!gate.ok) {
    return {
      ok: false,
      error: gate.error.startsWith("Edit window") ? "expired" : "forbidden",
      message: gate.error,
    };
  }

  // Belt-and-braces: scope the WHERE to the same gate so a concurrent
  // ownership change between auth check and write can't bypass it.
  await db
    .update(taskEvents)
    .set({
      toValue: { body: parsed.data.body, editedAt: new Date().toISOString() },
    })
    .where(
      me.isAdmin
        ? eq(taskEvents.id, eventId)
        : and(eq(taskEvents.id, eventId), eq(taskEvents.actorId, me.id)),
    );

  revalidatePath(`/tasks/${event.taskId}`);
  return { ok: true };
}

export async function deleteComment(
  eventId: string,
): Promise<
  | { ok: true }
  | { ok: false; error: "invalid" | "not-found" | "forbidden" | "expired"; message?: string }
> {
  if (!isUuid(eventId)) return { ok: false, error: "invalid", message: "Bad event id" };

  const me = await requireUser();
  const event = await db.query.taskEvents.findFirst({
    where: eq(taskEvents.id, eventId),
  });
  if (!event) return { ok: false, error: "not-found" };

  const gate = canMutateComment(event, { id: me.id, isAdmin: me.isAdmin });
  if (!gate.ok) {
    return {
      ok: false,
      error: gate.error.startsWith("Edit window") ? "expired" : "forbidden",
      message: gate.error,
    };
  }

  await db
    .delete(taskEvents)
    .where(
      me.isAdmin
        ? eq(taskEvents.id, eventId)
        : and(eq(taskEvents.id, eventId), eq(taskEvents.actorId, me.id)),
    );

  revalidatePath(`/tasks/${event.taskId}`);
  return { ok: true };
}
