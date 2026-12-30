"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { hrRecords } from "@/db/schema";
import { requireHrUser } from "@/lib/hr/access";
import { ensureRecord } from "@/lib/hr/self/data";
import { rateLimitOrError } from "@/lib/rate-limit";

/** On-screen agreement, only ever for the signed-in person. It does not count as the signed paper copy. */
export async function agreeDeclaration(): Promise<{ ok: true } | { ok: false; error: string }> {
  const me = await requireHrUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const record = await ensureRecord("declaration", me.id, me.id, "Declaration");
  const data = record.data as Record<string, unknown>;
  if (!data.agreedAt) {
    await db
      .update(hrRecords)
      .set({ data: { ...data, agreedAt: new Date().toISOString(), agreedName: me.name }, updatedAt: new Date(), updatedById: me.id })
      .where(eq(hrRecords.id, record.id));
  }
  revalidatePath("/hr/my-declaration");
  revalidatePath("/hr/during-employment/declaration-status");
  return { ok: true };
}
