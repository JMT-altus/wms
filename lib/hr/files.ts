import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { hrFiles } from "@/db/schema";
import { getSupabaseAdmin, DOCUMENTS_BUCKET } from "@/lib/supabase/admin";

/**
 * HR attachments in the private documents bucket. These helpers do NOT authorize: every caller must first check the
 * person may touch `ownerKind`/`ownerId`.
 */
export const HR_FILE_MAX_BYTES = 25 * 1024 * 1024;
const MIME: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
};
export const HR_FILE_ACCEPT = Object.keys(MIME).join(",");

export async function saveHrFile(args: { ownerKind: string; ownerId: string; field: string; file: File; uploadedById: string | null }) {
  const { file, ownerKind, ownerId, field } = args;
  if (!file.size) return { ok: false as const, error: "Pick a file." };
  if (file.size > HR_FILE_MAX_BYTES) return { ok: false as const, error: "File exceeds 25 MB." };
  const ext = MIME[file.type];
  if (!ext) return { ok: false as const, error: "Use a PDF, JPG, PNG, WebP, Word or Excel file." };
  const storagePath = `hr/${ownerKind}/${ownerId}/${crypto.randomUUID()}.${ext}`;
  const bucket = getSupabaseAdmin().storage.from(DOCUMENTS_BUCKET);
  const { error } = await bucket.upload(storagePath, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
  if (error) return { ok: false as const, error: `Upload failed: ${error.message}` };
  try {
    const [row] = await db
      .insert(hrFiles)
      .values({ ownerKind, ownerId, field, storagePath, fileName: file.name.slice(0, 200), mimeType: file.type, sizeBytes: file.size, uploadedById: args.uploadedById })
      .returning();
    return { ok: true as const, file: row! };
  } catch (err) {
    await bucket.remove([storagePath]).catch(() => {});
    throw err;
  }
}

export async function listHrFiles(ownerKind: string, ownerId: string) {
  return db.select().from(hrFiles).where(and(eq(hrFiles.ownerKind, ownerKind), eq(hrFiles.ownerId, ownerId)));
}

/** A link that works for ten minutes. */
export async function signedHrFileUrl(storagePath: string): Promise<string | null> {
  const { data } = await getSupabaseAdmin().storage.from(DOCUMENTS_BUCKET).createSignedUrl(storagePath, 600);
  return data?.signedUrl ?? null;
}

export async function deleteHrFile(id: string, ownerKind: string, ownerId: string) {
  const [row] = await db
    .delete(hrFiles)
    .where(and(eq(hrFiles.id, id), eq(hrFiles.ownerKind, ownerKind), eq(hrFiles.ownerId, ownerId)))
    .returning();
  if (row) await getSupabaseAdmin().storage.from(DOCUMENTS_BUCKET).remove([row.storagePath]).catch(() => {});
}
