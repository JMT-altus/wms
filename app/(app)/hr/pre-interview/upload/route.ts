import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { hrFiles } from "@/db/schema";
import { canManageHr } from "@/lib/hr/access";
import { requireUser } from "@/lib/auth/current";
import { listHrFiles, signedHrFileUrl } from "@/lib/hr/files";
import { rateLimitOrError } from "@/lib/rate-limit";
import { getSupabaseAdmin, DOCUMENTS_BUCKET } from "@/lib/supabase/admin";
import { getCandidate } from "@/lib/hr/candidates/queries";
import { FORM_FILE_MAX_BYTES, saveInterviewUpload } from "@/lib/hr/candidates/save";

const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

const ATTACHMENTS: Record<string, string> = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "audio/webm": "webm", "audio/mp4": "m4a", "audio/ogg": "ogg", "audio/mpeg": "mp3",
};

/** File uploads for HR: a route handler, because server actions stop at 1 MB. */
export async function POST(request: Request) {
  const me = await requireUser();
  if (!(await canManageHr(me))) return fail("Forbidden", 403);
  const origin = request.headers.get("origin");
  if (origin && new URL(origin).host !== (request.headers.get("x-forwarded-host") ?? request.headers.get("host"))) return fail("Forbidden", 403);
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return fail(limited.error, 429);
  if (Number(request.headers.get("content-length") ?? 0) > FORM_FILE_MAX_BYTES + 64 * 1024) return fail("File exceeds 4 MB.", 413);

  const url = new URL(request.url);
  const candidate = await getCandidate(url.searchParams.get("id") ?? undefined);
  if (!candidate) return fail("That candidate no longer exists.", 404);
  const data = await request.formData();
  if (url.searchParams.get("kind") !== "assessment") return NextResponse.json(await saveInterviewUpload(candidate.id, data, me.id));

  const file = data.get("file");
  if (!(file instanceof File) || !file.size) return fail("Pick a file.");
  if (file.size > FORM_FILE_MAX_BYTES) return fail("File exceeds 4 MB.", 413);
  const type = file.type.split(";")[0]!;
  const ext = ATTACHMENTS[type];
  if (!ext) return fail("Use a PDF, image, Word, Excel or audio file.");
  if ((await listHrFiles("assessment", candidate.id)).length >= 30) return fail("Attachment limit reached.");
  const storagePath = `hr/assessment/${candidate.id}/${crypto.randomUUID()}.${ext}`;
  const bucket = getSupabaseAdmin().storage.from(DOCUMENTS_BUCKET);
  const { error } = await bucket.upload(storagePath, Buffer.from(await file.arrayBuffer()), { contentType: type, upsert: false });
  if (error) return fail(`Upload failed: ${error.message}`, 502);
  try {
    const [row] = await db.insert(hrFiles).values({
      ownerKind: "assessment", ownerId: candidate.id, field: type.startsWith("audio/") ? "recording" : "attachment",
      storagePath, fileName: file.name.slice(0, 200), mimeType: type, sizeBytes: file.size, uploadedById: me.id,
    }).returning();
    return NextResponse.json({ ok: true, file: { id: row!.id, fileName: row!.fileName, field: row!.field, mimeType: row!.mimeType, url: await signedHrFileUrl(storagePath) } });
  } catch (err) {
    await bucket.remove([storagePath]).catch(() => {});
    throw err;
  }
}
