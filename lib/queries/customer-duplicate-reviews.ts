import "server-only";

import { desc, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { customerDuplicateReviews, employees } from "@/db/schema";
import { customer0145 } from "@/lib/masters/customer-0145";
import type { DuplicateReview } from "@/lib/masters/customer-duplicates";

/**
 * Every open "Not a duplicate" on the Customer Master — the ones nobody has
 * undone — with who marked each and when.
 *
 * Empty until migration 0145 has been run: the table does not exist before
 * it, and the badges then simply show every duplicate.
 */
export async function listDuplicateReviews(): Promise<DuplicateReview[]> {
  const has = await customer0145();
  if (!has.reviews) return [];
  const rows = await db
    .select({
      id: customerDuplicateReviews.id,
      kind: customerDuplicateReviews.kind,
      groupKey: customerDuplicateReviews.groupKey,
      memberIds: customerDuplicateReviews.memberIds,
      markedByName: employees.name,
      markedAt: customerDuplicateReviews.markedAt,
    })
    .from(customerDuplicateReviews)
    .leftJoin(employees, eq(employees.id, customerDuplicateReviews.markedById))
    .where(isNull(customerDuplicateReviews.undoneAt))
    .orderBy(desc(customerDuplicateReviews.markedAt));
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    groupKey: r.groupKey,
    memberIds: r.memberIds ?? [],
    markedByName: r.markedByName ?? null,
    markedAt: r.markedAt.toISOString(),
  }));
}
