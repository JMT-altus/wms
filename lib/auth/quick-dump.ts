import { canEditTaskFields } from "@/lib/auth/task-permissions";
import { isSuperAdmin } from "@/lib/auth/super-admin";
import type { TaskStatus } from "@/db/enums";

/**
 * Quick Dump itself is open to every signed-in user who can reach New Task:
 * it only creates ownerless tasks in the creator's own name, with Personal or
 * Everyone visibility (see quickDumpTasks). There is no Quick Dump allowlist.
 *
 * May this viewer open the "Complete task" panel for this task and save it
 * (completePooledTask)?
 *
 *  - Admins and the super-admins (the MD / owner accounts, who see every task
 *    anyway): any task, as before. They were the old Quick Dump allowlist,
 *    which held exactly the super-admin addresses.
 *  - Everyone else: only an UNASSIGNED task they may already edit under the
 *    normal task rules (creator / initiator while it is pending), which is
 *    exactly a task they quick-dumped themselves. Assigning its first doer
 *    is no wider than New Task, which lets anyone pick any doer.
 */
export function canCompletePoolTask(
  viewer: { id: string; isAdmin: boolean; email: string | null | undefined },
  task: {
    doerId: string | null;
    createdById: string | null;
    initiatorId: string;
    status: TaskStatus;
  },
): boolean {
  if (viewer.isAdmin || isSuperAdmin(viewer.email)) return true;
  if (task.doerId !== null) return false;
  return canEditTaskFields({
    employee: { id: viewer.id, isAdmin: viewer.isAdmin },
    task,
  });
}
