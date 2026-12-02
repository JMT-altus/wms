import { NextResponse } from "next/server";
import { PRIORITY_LABELS, type ApprovalStatus } from "@/db/enums";
import { authenticateMobileRequest, MOBILE_CORS } from "@/lib/auth/mobile";
import { nextStatusesFor, type ActorRole } from "@/lib/auth/status-transitions";
import { canComment } from "@/lib/auth/task-permissions";
import { viewerFor } from "@/lib/auth/task-visibility";
import { listTaskEvents } from "@/lib/queries/audit";
import { getStatusDisplayMap } from "@/lib/queries/status-display";
import { getTaskById } from "@/lib/queries/tasks";

// Node runtime (Firebase Admin + database) and always dynamic (per-request auth).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: MOBILE_CORS });
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

/** The Initiator Status labels — the same as app/(app)/tasks/page.tsx. */
const APPROVAL_LABELS: Record<ApprovalStatus, string> = {
  approved: "Approved",
  not_approved: "Not Approved",
  cancelled: "Cancelled",
  transferred: "Transferred",
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/mobile/task-detail/<id> — one task for the JMT mobile Tasks section.
 * Read-only; it marks nothing as read.
 *
 * Access is the web's row-visibility rule, applied by getTaskById exactly as the
 * web task page applies it (there for the signed-in session, here for the person
 * the phone authenticated), so a task opens exactly when it appears in the list.
 * A task they may not see answers 404, the same as one that does not exist, so
 * its existence is not revealed.
 *
 * The older /api/mobile/tasks/<id> is left unchanged for compatibility. It calls
 * getTaskById without a viewer, so with no session cookie it finds no task.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const auth = await authenticateMobileRequest(req);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: MOBILE_CORS });
  }
  const me = auth.employee;
  const { id } = await ctx.params;
  if (!UUID.test(id)) {
    return NextResponse.json({ error: "not-found" }, { status: 404, headers: MOBILE_CORS });
  }
  // getTaskById applies the web row-visibility rule in the query, for this person.
  const task = await getTaskById(id, { viewer: await viewerFor(me) });
  if (!task) {
    return NextResponse.json({ error: "not-found" }, { status: 404, headers: MOBILE_CORS });
  }

  const role: ActorRole = me.isAdmin
    ? "admin"
    : task.doerId === me.id
      ? "doer"
      : task.initiatorId === me.id
        ? "initiator"
        : task.createdById === me.id
          ? "creator"
          : "stranger";

  const [events, statusDisplay] = await Promise.all([listTaskEvents(id), getStatusDisplayMap()]);
  return NextResponse.json(
    {
      task: {
        id: task.id,
        taskNo: task.taskNo,
        title: task.title,
        subject: task.subject,
        client: task.client,
        description: task.description,
        notes: task.notes,
        status: task.status,
        priority: task.priority,
        priorityLabel: PRIORITY_LABELS[task.priority],
        approvalStatus: task.approvalStatus,
        approvalLabel: task.approvalStatus ? APPROVAL_LABELS[task.approvalStatus] : null,
        dueAt: iso(task.dueAt),
        revisedTargetDate: iso(task.revisedTargetDate),
        createdAt: iso(task.createdAt),
        completedAt: iso(task.completedAt),
        updatedAt: iso(task.updatedAt),
        archived: task.archived,
        doerName: task.doerName,
        initiatorName: task.initiatorName,
        creatorName: task.creatorName,
      },
      statusDisplay,
      allowedTransitions: nextStatusesFor(task.status, role),
      canComment: canComment({
        employee: { id: me.id, isAdmin: me.isAdmin },
        task: { createdById: task.createdById, initiatorId: task.initiatorId, doerId: task.doerId, status: task.status },
      }),
      timeline: events.map((e) => ({
        id: e.id,
        actorName: e.actorName,
        eventType: e.eventType,
        note: e.note,
        fromValue: e.fromValue,
        toValue: e.toValue,
        createdAt: e.createdAt.toISOString(),
      })),
    },
    { headers: MOBILE_CORS },
  );
}
