import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { collectionFollowups, employeeEvents } from "@/db/schema";
import { COMMENT_DELETED_EVENT, COMMENT_EDITED_EVENT } from "@/lib/queries/collection-followups";

/**
 * The ONE way a Collection comment (a follow-up's note) is edited or deleted.
 * Both the Collection Tracker's actions (your own comments) and the Commitments
 * page's actions (any comment on that page, for Commitments page access) call
 * these, each with its own `rule` deciding who may change which comment. The
 * storage, the checks around the rule, the audit trail and what every screen
 * shows afterwards are the same for both.
 *
 * Edit — one transaction: the row is locked, the rule is checked, its current
 * note must still equal the text the editor started from (`expectedNote`) —
 * otherwise someone changed it meanwhile and nothing is overwritten — then the
 * note is updated and an employee_events row records the editor (the session),
 * the time (database clock) and the text before and after. If either write
 * fails, neither happens. The same edit sent twice saves once. The comment's
 * author and its date and time are never changed.
 *
 * Delete — SOFT: the follow-up row is never changed or removed. One transaction:
 * the row is locked (so an edit or a second delete can't interleave), the rule
 * is checked, then an employee_events row records who deleted it, when, the
 * company, the original author and time, and the full text. That event hides
 * the comment everywhere (lib/queries/collection-followups.ts). Deleting an
 * already deleted comment changes nothing.
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The stored comment, locked for the rest of the transaction. */
export interface LockedComment {
  note: string | null;
  createdById: string | null;
  partyName: string;
  nextFollowupDate: string | null;
  createdAt: Date;
}

/** Who may change this comment: null = allowed; otherwise the refusal shown to the person, and nothing is changed. */
export type CommentRule = (row: LockedComment, tx: Tx) => Promise<string | null> | string | null;

export type CommentWriteOutcome = { ok: true; changed: boolean } | { ok: false; error: string };

/** Whether a deletion of this follow-up's comment is already recorded (read inside the caller's transaction). */
async function isCommentDeleted(tx: Pick<typeof db, "select">, followupId: string): Promise<boolean> {
  const [hit] = await tx
    .select({ id: employeeEvents.id })
    .from(employeeEvents)
    .where(and(eq(employeeEvents.eventType, COMMENT_DELETED_EVENT), sql`${employeeEvents.toValue}->>'followupId' = ${followupId}`))
    .limit(1);
  return !!hit;
}

async function lockComment(tx: Tx, id: string): Promise<LockedComment | undefined> {
  const [row] = await tx
    .select({
      note: collectionFollowups.note,
      createdById: collectionFollowups.createdById,
      partyName: collectionFollowups.partyName,
      nextFollowupDate: collectionFollowups.nextFollowupDate,
      createdAt: collectionFollowups.createdAt,
    })
    .from(collectionFollowups)
    .where(eq(collectionFollowups.id, id))
    .for("update");
  return row;
}

/**
 * Edit one comment's text. `audit` is added to the event's "before" record (e.g. which page it was edited from);
 * nothing else about the event depends on the caller. Throws only on a database failure (the caller reports it).
 */
export async function editCommentNote(input: {
  id: string;
  expectedNote: string;
  note: string;
  actorId: string;
  rule: CommentRule;
  audit?: Record<string, unknown>;
}): Promise<CommentWriteOutcome> {
  const { id, expectedNote, note, actorId, rule, audit } = input;
  return db.transaction(async (tx): Promise<CommentWriteOutcome> => {
    const row = await lockComment(tx, id);
    if (!row) return { ok: false, error: "That comment no longer exists, so nothing was changed." };
    const refused = await rule(row, tx);
    if (refused) return { ok: false, error: refused };
    if (!row.note) return { ok: false, error: "This entry has no comment to edit." };
    if (await isCommentDeleted(tx, id)) return { ok: false, error: "That comment has been deleted, so it can't be edited." };
    if (row.note === note) return { ok: true, changed: false };
    if (row.note !== expectedNote) {
      return { ok: false, error: "This comment was changed by someone else after you opened it. Nothing was saved — reload to see the latest text." };
    }
    await tx.update(collectionFollowups).set({ note }).where(eq(collectionFollowups.id, id));
    await tx.insert(employeeEvents).values({
      employeeId: actorId,
      actorId,
      eventType: COMMENT_EDITED_EVENT,
      fromValue: { followupId: id, partyName: row.partyName, note: row.note, ...audit },
      toValue: { followupId: id, note },
      note: `Collection comment edited (${row.partyName})`,
    });
    return { ok: true, changed: true };
  });
}

/** Delete one comment (soft). `audit` is added to the event's "before" record. Throws only on a database failure. */
export async function deleteCommentSoft(input: {
  id: string;
  expectedNote: string;
  actorId: string;
  rule: CommentRule;
  audit?: Record<string, unknown>;
}): Promise<CommentWriteOutcome> {
  const { id, expectedNote, actorId, rule, audit } = input;
  return db.transaction(async (tx): Promise<CommentWriteOutcome> => {
    const row = await lockComment(tx, id);
    if (!row) return { ok: false, error: "That comment no longer exists, so nothing was deleted." };
    const refused = await rule(row, tx);
    if (refused) return { ok: false, error: refused };
    if (!row.note) return { ok: false, error: "This entry has no comment to delete." };
    if (await isCommentDeleted(tx, id)) return { ok: true, changed: false };
    if (row.note !== expectedNote) {
      return { ok: false, error: "This comment was changed after you opened it. Nothing was deleted — reload to see the latest text." };
    }
    await tx.insert(employeeEvents).values({
      employeeId: actorId,
      actorId,
      eventType: COMMENT_DELETED_EVENT,
      fromValue: {
        followupId: id,
        partyName: row.partyName,
        note: row.note,
        nextFollowupDate: row.nextFollowupDate,
        createdById: row.createdById,
        createdAt: row.createdAt.toISOString(),
        ...audit,
      },
      toValue: { followupId: id, deleted: true },
      note: `Collection comment deleted (${row.partyName})`,
    });
    return { ok: true, changed: true };
  });
}
