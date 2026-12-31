import "server-only";
import { desc, eq, sql } from "drizzle-orm";
import type { db } from "@/lib/db";
import { collectionCommitmentPayments, collectionCommitments, collectionMasterCompanies } from "@/db/schema";
import { paiseToText, toPaise } from "@/lib/collections/money";

/**
 * What is still owed on a company's current commitment, read inside the caller's transaction — shared by the closure
 * writer (Payment Done) and the part payments (lib/queries/collection-commitment-payments.ts).
 */

type Tx = Pick<typeof db, "select" | "insert" | "execute">;
export const rowsOf = (res: unknown) => (res as { rows?: Record<string, unknown>[] }).rows ?? (res as Record<string, unknown>[]);

/** Whether 0148 is applied here — asked inside a transaction, where a failed statement would abort everything. */
export async function paymentsInstalled(tx: Tx): Promise<boolean> {
  const res = await tx.execute(sql`select to_regclass('public.collection_commitment_payments') is not null as ok`);
  return rowsOf(res)[0]?.ok === true;
}

/** A company's current commitment (the newest row), its collection person and what has been received against it. */
export async function currentBalance(tx: Tx, companyId: string) {
  const [c] = await tx
    .select({ id: collectionCommitments.id, amount: collectionCommitments.committedAmount, collectionPerson: collectionMasterCompanies.coordinatorLabel })
    .from(collectionCommitments)
    .innerJoin(collectionMasterCompanies, eq(collectionMasterCompanies.id, collectionCommitments.companyId))
    .where(eq(collectionCommitments.companyId, companyId))
    .orderBy(desc(collectionCommitments.recordedAt), desc(collectionCommitments.id))
    .limit(1);
  if (!c) return null;
  const paid = await tx.select({ amount: collectionCommitmentPayments.amount }).from(collectionCommitmentPayments).where(eq(collectionCommitmentPayments.commitmentId, c.id));
  const received = paid.reduce((s, p) => s + toPaise(String(p.amount)), 0n);
  return { commitmentId: c.id, collectionPerson: c.collectionPerson, committed: toPaise(String(c.amount)), received };
}

/**
 * Payment Done: what was still outstanding on each just-closed company's commitment is recorded as received. Called
 * only by closeAsCollectionDone, inside its transaction. Nothing before 0148.
 */
export async function recordRemainingAsPaid(tx: Tx, actorId: string, companyIds: readonly string[]): Promise<void> {
  if (companyIds.length === 0 || !(await paymentsInstalled(tx))) return;
  for (const companyId of companyIds) {
    const b = await currentBalance(tx, companyId);
    if (!b || b.received >= b.committed) continue;
    await tx.insert(collectionCommitmentPayments).values({
      commitmentId: b.commitmentId,
      companyId,
      amount: paiseToText(b.committed - b.received),
      collectionPerson: b.collectionPerson,
      recordedById: actorId,
    });
  }
}
