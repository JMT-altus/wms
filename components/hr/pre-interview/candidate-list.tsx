import "server-only";
import { inArray, and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { hrFiles } from "@/db/schema";
import { signedHrFileUrl } from "@/lib/hr/files";
import { candidateName, listCandidates } from "@/lib/hr/candidates/queries";
import type { Stage } from "@/lib/hr/candidates/evaluation";
import { CandidateTable, type CandidateRow } from "./candidate-table";

/** Callers must have run requireHrManagerPage() first. */
export async function CandidateList({ stage, records, empty }: { stage?: Stage; records?: boolean; empty: string }) {
  const all = await listCandidates();
  const list = stage ? all.filter((c) => c.stage === stage) : all;
  const photoIds = list.map((c) => (c.formData as Record<string, unknown>).photo).filter((v): v is string => typeof v === "string").slice(0, 200);
  const photos = photoIds.length
    ? await db.select().from(hrFiles).where(and(inArray(hrFiles.id, photoIds), eq(hrFiles.ownerKind, "candidate")))
    : [];
  const urls = new Map(await Promise.all(photos.map(async (p) => [p.ownerId, await signedHrFileUrl(p.storagePath).catch(() => null)] as const)));
  const rows: CandidateRow[] = list.map((c) => ({
    id: c.id,
    name: candidateName(c),
    firstName: c.firstName,
    lastName: c.lastName,
    position: c.position ?? "",
    phone: c.phone ?? "",
    email: c.email ?? "",
    complete: c.formStatus === "complete",
    progress: c.formProgress,
    stage: c.stage,
    photoUrl: urls.get(c.id) ?? null,
  }));
  return <CandidateTable rows={rows} records={records} empty={empty} />;
}
