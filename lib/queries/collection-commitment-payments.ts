import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { collectionClosures, collectionCommitmentPayments, collectionCommitments, collectionMasterCompanies, employees } from "@/db/schema";
import type { CapabilityProof } from "@/lib/auth/capability";
import { isMissingTable } from "@/lib/queries/collection-master";
import { closeCompaniesInTx, lockMovement } from "@/lib/queries/collection-closures-write";
import { COLLECTION_DONE_SOURCE } from "@/lib/collections/balances/closures";
import { currentBalance, paymentsInstalled, rowsOf } from "@/lib/queries/collection-commitment-balance";
import { formatInrExact, paiseToText, toPaise } from "@/lib/collections/money";

/**
 * Payments received against commitments (migration 0148). Append-only: nothing here updates or deletes a payment or a
 * commitment. Total received and remaining are always summed from the rows, in whole paise.
 *
 * Every write runs under lockMovement (the lock uploads and Collection Done take), so two people can't both be told
 * the same balance is still open. Nothing here logs an amount.
 */

type Tx = Parameters<typeof closeCompaniesInTx>[0];

export interface PaymentEntry {
  id: string;
  commitmentId: string;
  /** Exact "x.yy" rupees. */
  amount: string;
  recordedAt: Date;
  recordedByName: string | null;
  collectionPerson: string | null;
}

const entryFields = {
  id: collectionCommitmentPayments.id,
  commitmentId: collectionCommitmentPayments.commitmentId,
  amount: collectionCommitmentPayments.amount,
  recordedAt: collectionCommitmentPayments.recordedAt,
  recordedByName: employees.name,
  collectionPerson: collectionCommitmentPayments.collectionPerson,
};

export interface Settlements {
  /** false = migration 0148 isn't applied: no payments to show and none can be recorded. */
  storageReady: boolean;
  /** Payments by commitment id, oldest first. */
  payments: Map<string, PaymentEntry[]>;
  /** Commitment ids already settled by a Payment Done made after they were recorded (kept even if the company reopens). */
  paidDone: Set<string>;
}

/** What has been received against each of these current commitments. */
export async function commitmentSettlements(
  _viewer: CapabilityProof<"collection.commitments.view">,
  current: readonly { commitmentId: string; companyId: string; recordedAt: Date }[],
): Promise<Settlements> {
  const out: Settlements = { storageReady: true, payments: new Map(), paidDone: new Set() };
  if (current.length === 0) return out;

  try {
    const done = await db
      .select({ companyId: collectionClosures.companyId, closedAt: collectionClosures.closedAt })
      .from(collectionClosures)
      .where(and(eq(collectionClosures.closeSourceKey, COLLECTION_DONE_SOURCE.commitments), inArray(collectionClosures.companyId, current.map((c) => c.companyId))));
    for (const c of current) {
      if (done.some((d) => d.companyId === c.companyId && d.closedAt >= c.recordedAt)) out.paidDone.add(c.commitmentId);
    }
  } catch (err) {
    if (!isMissingTable(err)) throw err;
  }

  try {
    const rows = await db
      .select(entryFields)
      .from(collectionCommitmentPayments)
      .leftJoin(employees, eq(employees.id, collectionCommitmentPayments.recordedById))
      .where(inArray(collectionCommitmentPayments.commitmentId, current.map((c) => c.commitmentId)))
      .orderBy(asc(collectionCommitmentPayments.recordedAt), asc(collectionCommitmentPayments.id));
    for (const r of rows) {
      const list = out.payments.get(r.commitmentId) ?? [];
      list.push({ ...r, amount: String(r.amount), recordedByName: r.recordedByName ?? null });
      out.payments.set(r.commitmentId, list);
    }
  } catch (err) {
    if (!isMissingTable(err)) throw err;
    out.storageReady = false;
  }
  return out;
}

/** Every payment ever recorded for a company, newest first — Collection Logs' history. */
export async function listCompanyPayments(
  _viewer: CapabilityProof<"collection.commitments.view">,
  companyId: string,
): Promise<{ storageReady: boolean; rows: PaymentEntry[] }> {
  try {
    const rows = await db
      .select(entryFields)
      .from(collectionCommitmentPayments)
      .leftJoin(employees, eq(employees.id, collectionCommitmentPayments.recordedById))
      .where(eq(collectionCommitmentPayments.companyId, companyId))
      .orderBy(desc(collectionCommitmentPayments.recordedAt), desc(collectionCommitmentPayments.id));
    return { storageReady: true, rows: rows.map((r) => ({ ...r, amount: String(r.amount), recordedByName: r.recordedByName ?? null })) };
  } catch (err) {
    if (isMissingTable(err)) return { storageReady: false, rows: [] };
    throw err;
  }
}

export type PaymentOutcome =
  | { ok: true; duplicate: boolean; completed: boolean; received: string; remaining: string }
  | { ok: false; error: string };

export const PAYMENTS_NOT_READY = "Payment storage isn't set up yet (migration 0148 is pending), so nothing was saved.";

class Refused extends Error {}

/**
 * Record one part payment. The payment that brings the remaining to zero also moves the company to Collection Logs,
 * in the same transaction — both happen or neither does. The caller checks the permissions and the company's scope.
 *
 *   - `token` identifies the save: a retry or double click stores one row;
 *   - `expectedReceived` is the total the person was looking at: if someone else has recorded a payment since, this
 *     one is refused, so one receipt can't be entered twice by two people;
 *   - `commitmentId` must still be the company's current commitment.
 */
export async function recordPayment(
  actor: CapabilityProof<"collection.done.set">,
  input: { companyId: string; commitmentId: string; amount: string; expectedReceived: string; token: string },
): Promise<PaymentOutcome> {
  try {
    return await db.transaction(async (tx): Promise<PaymentOutcome> => {
      const t = tx as unknown as Tx;
      await lockMovement(t);
      if (!(await paymentsInstalled(t))) return { ok: false, error: PAYMENTS_NOT_READY };

      const b = await currentBalance(t, input.companyId);
      if (!b || b.commitmentId !== input.commitmentId) return { ok: false, error: "This commitment has been replaced. Reload the page and try again." };
      const state = (received: bigint, duplicate: boolean): PaymentOutcome => ({
        ok: true,
        duplicate,
        completed: received >= b.committed,
        received: paiseToText(received),
        remaining: paiseToText(b.committed > received ? b.committed - received : 0n),
      });

      const [seen] = await tx.select({ commitmentId: collectionCommitmentPayments.commitmentId }).from(collectionCommitmentPayments).where(eq(collectionCommitmentPayments.requestToken, input.token)).limit(1);
      if (seen) return seen.commitmentId === b.commitmentId ? state(b.received, true) : { ok: false, error: "Reload the page and try again." };

      const [open] = rowsOf(await t.execute(sql`select exists (select 1 from collection_closures where company_id = ${input.companyId} and reopened_at is null) as x`));
      if (open?.x === true) return { ok: false, error: "This company is already in Collection Logs, so nothing was saved." };
      if (b.received !== toPaise(input.expectedReceived)) return { ok: false, error: "Another payment was recorded for this commitment just now. Check the remaining amount, then try again." };

      const amount = toPaise(input.amount);
      if (amount <= 0n) return { ok: false, error: "The amount received must be more than zero." };
      if (amount > b.committed - b.received) {
        return { ok: false, error: `The amount received can't be more than the remaining ${formatInrExact(b.committed - b.received)}.` };
      }

      await tx.insert(collectionCommitmentPayments).values({
        commitmentId: b.commitmentId,
        companyId: input.companyId,
        amount: paiseToText(amount),
        collectionPerson: b.collectionPerson,
        requestToken: input.token,
        recordedById: actor.employeeId,
      });
      const received = b.received + amount;
      if (received >= b.committed) {
        const moved = await closeCompaniesInTx(t, actor.employeeId, [input.companyId], "commitments");
        // Thrown, not returned: the payment just inserted must be rolled back with it.
        if (moved.status !== "ok") throw new Refused("The final payment moves the company to Collection Logs, which isn't set up yet (migration 0144), so nothing was saved.");
      }
      return state(received, false);
    });
  } catch (err) {
    if (err instanceof Refused) return { ok: false, error: err.message };
    throw err;
  }
}
