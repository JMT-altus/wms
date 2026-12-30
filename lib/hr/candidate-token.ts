import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { hrCandidates } from "@/db/schema";

const TTL_DAYS = 60;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** A fresh link token. Only its hash is stored, so a database reader cannot open anyone's form. */
export function newCandidateToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hash(token), expiresAt: new Date(Date.now() + TTL_DAYS * 86_400_000) };
}

export async function findCandidateByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(token)) return null;
  const [row] = await db
    .select()
    .from(hrCandidates)
    .where(and(eq(hrCandidates.shareTokenHash, hash(token)), gt(hrCandidates.shareTokenExpiresAt, new Date()), isNull(hrCandidates.deletedAt)))
    .limit(1);
  return row ?? null;
}
