import "server-only";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { hrCandidates } from "@/db/schema";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function listCandidates() {
  return db.select().from(hrCandidates).where(isNull(hrCandidates.deletedAt)).orderBy(desc(hrCandidates.updatedAt)).limit(2000);
}

export async function getCandidate(id: string | undefined) {
  if (!id || !UUID.test(id)) return null;
  const [row] = await db.select().from(hrCandidates).where(and(eq(hrCandidates.id, id), isNull(hrCandidates.deletedAt))).limit(1);
  return row ?? null;
}

export const candidateName = (c: { firstName: string; lastName: string }) => `${c.firstName} ${c.lastName}`.trim() || "Unnamed";
export const candidateOption = (c: { id: string; firstName: string; lastName: string; position: string | null }) => ({
  value: c.id,
  label: c.position ? `${candidateName(c)} · ${c.position}` : candidateName(c),
});
