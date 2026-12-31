import "server-only";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { collectionBalanceLines, collectionBalanceSnapshots, collectionClosures, collectionCompanyMarks } from "@/db/schema";
import type { CapabilityProof } from "@/lib/auth/capability";
import { TRACKER_BALANCES_SOURCE } from "@/lib/queries/collection-master";
import { recordRemainingAsPaid } from "@/lib/queries/collection-commitment-balance";
import { COLLECTION_DONE_SOURCE, paiseText, planClosures, type CompletionOrigin, type UploadedLine } from "@/lib/collections/balances/closures";

/**
 * The ONLY writer of collection_closures. Two ways in, one table, one rule
 * for "in Collection Logs" (an open episode):
 *
 *   - applyClosureMovement — a confirmed balance upload. Called inside the
 *     upload's own transaction, after its lines are written, so the new
 *     balances and the movement commit together or not at all. A refused,
 *     previewed or failed upload never gets here.
 *   - closeAsCollectionDone — Collection Done (Collection Tracker) and Payment
 *     Done (Commitments): a person moves companies to Collection Logs. Its own
 *     transaction, holding the upload's lock, so the two never interleave.
 *
 * Append-only, as migration 0119 intends. Moving to Logs INSERTS an open
 * closure episode; returning to the Tracker sets that episode's reopening
 * fields. Nothing is deleted, and no company, coordinator, payment terms,
 * follow-up, comment, commitment, confirmation or escalation is touched: the
 * company keeps its one Collection Master id throughout. The database itself
 * allows at most one open episode per company (collection_closures_one_open_uq).
 *
 * Without the table (0119 not applied in this database), nothing moves and the
 * upload itself still completes; the result says so. Without migration 0144,
 * Collection Done writes nothing (uploads follow the same rule either way).
 */

type Tx = Pick<typeof db, "select" | "insert" | "update" | "execute">;

export interface ClosureMovement {
  status: "ok" | "not-installed";
  /** Companies moved to Collection Logs by this upload. */
  toLogs: number;
  /** Companies returned from Collection Logs to the Tracker by this upload. */
  toTracker: number;
}

type Row = Record<string, unknown>;
const rowsOf = (res: unknown): Row[] => (res as { rows?: Row[] }).rows ?? (res as Row[]);

type MovementTable = "collection_closures" | "collection_balance_snapshots" | "collection_balance_lines" | "collection_company_marks";

/** Whether one of this module's tables exists here (a fixed name, never user input). */
async function tableInstalled(tx: Tx, table: MovementTable): Promise<boolean> {
  const res = await tx.execute(sql`select to_regclass(${sql.raw(`'public.${table}'`)}) is not null as ok`);
  return rowsOf(res)[0]?.ok === true;
}

/**
 * Whether migration 0144 is applied here: its two widened constraints are in place. Read from the catalogue inside
 * the caller's transaction, so code deployed before the migration keeps the rules the database can hold.
 */
async function completionRulesInstalled(tx: Tx): Promise<boolean> {
  const res = await tx.execute(sql`
    select count(*)::int as n
    from pg_constraint
    where conrelid = to_regclass('public.collection_closures')
      and (
        (conname = 'collection_closures_close_reason_check' and pg_get_constraintdef(oid) like '%collection_done%')
        or (conname = 'collection_closures_reopen_reason_check' and pg_get_constraintdef(oid) like '%listed_in_upload%')
      )`);
  return Number(rowsOf(res)[0]?.n ?? 0) === 2;
}

/** One balance upload, or one Collection Done, at a time (the same lock the backfill script takes). */
export const lockMovement = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(hashtext('collection_balance_snapshots'))`);

export async function applyClosureMovement(
  tx: Tx,
  input: { snapshotId: string; asOfDate: string | null; uploadedById: string; lines: readonly UploadedLine[] },
): Promise<ClosureMovement> {
  if (!(await tableInstalled(tx, "collection_closures"))) return { status: "not-installed", toLogs: 0, toTracker: 0 };
  const ids = [...new Set(input.lines.map((l) => l.companyId))];
  if (ids.length === 0) return { status: "ok", toLogs: 0, toTracker: 0 };

  const open = new Set<string>();
  for (let i = 0; i < ids.length; i += 1000) {
    const rows = await tx
      .select({ companyId: collectionClosures.companyId })
      .from(collectionClosures)
      .where(and(inArray(collectionClosures.companyId, ids.slice(i, i + 1000)), isNull(collectionClosures.reopenedAt)));
    for (const r of rows) open.add(r.companyId);
  }

  // A logged company (₹0 rule, Collection Done or Payment Done) returns only on a non-zero Debit or Credit.
  const plan = planClosures(input.lines, open);

  for (let i = 0; i < plan.close.length; i += 500) {
    await tx.insert(collectionClosures).values(
      plan.close.slice(i, i + 500).map((l) => ({
        companyId: l.companyId,
        closeReason: "outstanding_zero" as const,
        closeSourceKey: TRACKER_BALANCES_SOURCE,
        closeSourceRef: input.snapshotId,
        finalOutstanding: "0.00",
        finalDebit: paiseText(l.debitPaise),
        finalCredit: paiseText(l.creditPaise),
        asOfDate: input.asOfDate,
        closedById: input.uploadedById,
      })),
    );
  }

  let reopened = 0;
  for (const l of plan.reopen) {
    const done = await tx
      .update(collectionClosures)
      .set({
        reopenedAt: sql`now()`,
        reopenReason: "outstanding_positive" as const,
        reopenSourceRef: input.snapshotId,
        reopenedById: input.uploadedById,
      })
      .where(and(eq(collectionClosures.companyId, l.companyId), isNull(collectionClosures.reopenedAt)))
      .returning({ id: collectionClosures.id });
    reopened += done.length;
  }

  return { status: "ok", toLogs: plan.close.length, toTracker: reopened };
}

export type CompletionResult = { status: "ok"; closed: string[] } | { status: "not-installed" };

/**
 * Collection Done / Payment Done: moves each company to Collection Logs with an open 'collection_done' episode —
 * who (the proof's employee), when (the database clock), where (Tracker or Commitments), and the Debit / Credit the
 * latest confirmed upload gave it, if any. No outstanding is recorded (it is never worked out).
 *
 * A company already in Logs is left as it is: the one-open-episode index decides, so a double click or two people
 * at once can never create two. Returns the companies actually moved. The caller checks the permission and scope.
 *
 * Payment Done (origin "commitments") also records what was still outstanding on the company's current commitment as
 * a payment, in the same transaction (lib/queries/collection-commitment-payments.ts; nothing before migration 0148).
 *
 * An older COLLECTION DONE mark (migration 0125, which only faded the row) on a moved company is cleared in the same
 * transaction, with who and when, so the company comes back to the Tracker as an ordinary row when an upload gives it a balance.
 */
export async function closeAsCollectionDone(
  actor: CapabilityProof<"collection.done.set">,
  input: { companyIds: readonly string[]; origin: CompletionOrigin },
): Promise<CompletionResult> {
  const ids = [...new Set(input.companyIds)];
  return db.transaction(async (tx) => {
    const t = tx as unknown as Tx;
    await lockMovement(t);
    const res = await closeCompaniesInTx(t, actor.employeeId, ids, input.origin);
    if (res.status === "ok" && input.origin === "commitments") await recordRemainingAsPaid(t, actor.employeeId, res.closed);
    return res;
  });
}

/** The move itself, inside the caller's transaction, which must already hold lockMovement. */
export async function closeCompaniesInTx(tx: Tx, actorId: string, ids: string[], origin: CompletionOrigin): Promise<CompletionResult> {
  const t = tx;
  if (!(await tableInstalled(t, "collection_closures")) || !(await completionRulesInstalled(t))) return { status: "not-installed" as const };
  if (ids.length === 0) return { status: "ok" as const, closed: [] };

  // The figures the Tracker shows right now: the latest confirmed upload's line, when the company has one.
  const figures = new Map<string, { debit: string | null; credit: string | null; asOf: string | null }>();
  if ((await tableInstalled(t, "collection_balance_snapshots")) && (await tableInstalled(t, "collection_balance_lines"))) {
    const [latest] = await tx
      .select({ id: collectionBalanceSnapshots.id, periodTo: collectionBalanceSnapshots.periodTo })
      .from(collectionBalanceSnapshots)
      .orderBy(desc(collectionBalanceSnapshots.uploadedAt), desc(collectionBalanceSnapshots.id))
      .limit(1);
    if (latest) {
      const lines = await tx
        .select({ companyId: collectionBalanceLines.companyId, debit: collectionBalanceLines.debit, credit: collectionBalanceLines.credit })
        .from(collectionBalanceLines)
        .where(and(eq(collectionBalanceLines.snapshotId, latest.id), inArray(collectionBalanceLines.companyId, ids)));
      for (const l of lines) figures.set(l.companyId, { debit: l.debit === null ? null : String(l.debit), credit: l.credit === null ? null : String(l.credit), asOf: latest.periodTo });
    }
  }

  const inserted = await tx
    .insert(collectionClosures)
    .values(
      ids.map((companyId) => {
        const f = figures.get(companyId);
        return {
          companyId,
          closeReason: "collection_done" as const,
          closeSourceKey: COLLECTION_DONE_SOURCE[origin],
          closeSourceRef: null,
          finalOutstanding: null,
          finalDebit: f?.debit ?? null,
          finalCredit: f?.credit ?? null,
          asOfDate: f?.asOf ?? null,
          closedById: actorId,
        };
      }),
    )
    .onConflictDoNothing({ target: collectionClosures.companyId, where: sql`${collectionClosures.reopenedAt} IS NULL` })
    .returning({ companyId: collectionClosures.companyId });
  const closed = inserted.map((r) => r.companyId);

  if (closed.length > 0 && (await tableInstalled(t, "collection_company_marks"))) {
    await tx
      .update(collectionCompanyMarks)
      .set({ clearedAt: sql`now()`, clearedById: actorId })
      .where(and(inArray(collectionCompanyMarks.companyId, closed), eq(collectionCompanyMarks.kind, "done"), isNull(collectionCompanyMarks.clearedAt)));
  }
  return { status: "ok" as const, closed };
}
