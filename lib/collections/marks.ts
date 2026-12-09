import { z } from "zod";
import { COMPLETION_ORIGINS } from "@/lib/collections/balances/closures";

/**
 * MARK AS PRIORITY and COLLECTION DONE — the Tracker's two company marks
 * (migration 0125). Pure vocabulary and rules, shared by the server and the
 * browser: no database, no clock.
 *
 * Collection Done (Tracker) and Payment Done (Commitments) now MOVE the company
 * to Collection Logs (a 'collection_done' closure episode, migration 0144 —
 * see completeCollection). The 'done' mark below is the older form, which only
 * faded the row: no new one is set, an existing one still shows and can be
 * undone, and moving the company to Logs clears it.
 *
 * A company may hold both marks. COLLECTION DONE takes precedence: a done
 * company sits at the bottom, faded, whatever its priority mark says; undoing
 * done brings an active priority mark back into force (top of the list), so
 * a mistake can be reversed without losing the earlier decision.
 */

export const MARK_KINDS = ["priority", "done"] as const;
export type MarkKind = (typeof MARK_KINDS)[number];

/** An active mark: who set it (null = not on record) and when. */
export interface MarkInfo {
  setAt: Date;
  setByName: string | null;
}

/** A company's active marks, as read from the database. */
export interface CompanyMarks {
  priority: MarkInfo | null;
  done: MarkInfo | null;
}

/** Where a company sits in the Tracker: top (priority), middle (pending) or bottom (done). */
export type MarkState = "priority" | "pending" | "done";
export const MARK_STATES: readonly MarkState[] = ["priority", "pending", "done"];

export const STATE_LABELS: Record<MarkState, string> = {
  priority: "Priority",
  pending: "Pending",
  done: "Collection done",
};

/** The one precedence rule: done beats priority; no marks = pending. */
export function markStateOf(m: CompanyMarks | null | undefined): MarkState {
  if (m?.done) return "done";
  if (m?.priority) return "priority";
  return "pending";
}

/** Group order in the Tracker; ordinary column sorting applies within a group only. */
export const STATE_RANK: Record<MarkState, number> = { priority: 0, pending: 1, done: 2 };

export const MARKS_NOT_READY = "Priority and Collection Done aren't available yet (migration 0125 is pending).";

/** The marks action's input: which companies, which mark, and whether to set (true) or clear (false) it. */
export const MarksInput = z
  .object({
    companyIds: z.array(z.string().uuid()).min(1, "Choose at least one company.").max(500, "Choose at most 500 companies at a time."),
    kind: z.enum(MARK_KINDS),
    active: z.boolean(),
  })
  .strict();
export type MarksInputT = z.infer<typeof MarksInput>;

/** Setting the older 'done' mark directly is no longer offered: Collection Done moves the company to Collection Logs. */
export const DONE_MARK_RETIRED = "Collection Done now moves the company to Collection Logs. Use Collection Done (or Payment Done) to do that.";

/** Collection Done / Payment Done before migration 0144 is applied (the database can't hold the closure yet). */
export const COLLECTION_DONE_NOT_READY = "Collection Done and Payment Done can't move companies to Collection Logs yet (migration 0144 is pending). Nothing was changed.";

/** Collection Done / Payment Done: which companies, and where it was done (recorded with the closure). */
export const CompleteInput = z
  .object({
    companyIds: z.array(z.string().uuid()).min(1, "Choose at least one company.").max(500, "Choose at most 500 companies at a time."),
    origin: z.enum(COMPLETION_ORIGINS),
  })
  .strict();
export type CompleteInputT = z.infer<typeof CompleteInput>;

const plural = (n: number) => (n === 1 ? "1 company" : `${n.toLocaleString("en-IN")} companies`);

/** The success message for a completed marks action (done + active = Collection Done, which moves to Collection Logs). */
export function marksMessage(kind: MarkKind, active: boolean, updated: number, skipped: number): string {
  if (kind === "done" && active) {
    const moved = `Moved ${plural(updated)} to Collection Logs.`;
    return skipped > 0 ? `${moved} ${skipped.toLocaleString("en-IN")} skipped (already in Collection Logs, or not in your scope).` : moved;
  }
  const verb =
    kind === "priority"
      ? active
        ? `Marked ${plural(updated)} as priority.`
        : `Removed priority from ${plural(updated)}.`
      : `Undid collection done for ${plural(updated)}.`;
  return skipped > 0 ? `${verb} ${skipped.toLocaleString("en-IN")} skipped (already in that state, or not in your scope).` : verb;
}
