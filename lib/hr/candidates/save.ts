import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { hrCandidates } from "@/db/schema";
import { sanitizeValues, missingIn, progressOf } from "@/lib/hr/forms/validate";
import { deleteHrFile, listHrFiles, saveHrFile, signedHrFileUrl } from "@/lib/hr/files";
import { FILE_FIELDS, INTERVIEW_FORM } from "./form";

export type Candidate = typeof hrCandidates.$inferSelect;
type Result = { ok: true } | { ok: false; error: string };

/** Vercel rejects request bodies above about 4.5 MB, so files are capped below that. Photos are shrunk in the browser. */
export const FORM_FILE_MAX_BYTES = 4 * 1024 * 1024;
const MAX_FILES_PER_CANDIDATE = 20;
const IMAGE = ["image/jpeg", "image/png", "image/webp"];
const DOC = ["application/pdf", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];

/** Store the interview form. The caller has already decided this person may write this candidate. */
export async function saveInterviewForm(candidate: Candidate, input: unknown, submit: boolean): Promise<Result> {
  const values = sanitizeValues(INTERVIEW_FORM, input);
  const files = await listHrFiles("candidate", candidate.id);
  const owned = new Set(files.map((f) => f.id));
  for (const key of FILE_FIELDS) {
    const v = values[key];
    if (typeof v === "string" && !owned.has(v)) delete values[key];
  }
  const missing = INTERVIEW_FORM.sections.flatMap((s) => missingIn(s, values));
  if (submit && missing.length) return { ok: false, error: `Still needed: ${missing.slice(0, 4).join(", ")}` };

  const now = new Date();
  const before = candidate.formData as Record<string, unknown>;
  const complete = missing.length === 0 && (submit || candidate.formStatus === "complete");
  const str = (k: string) => (typeof values[k] === "string" ? (values[k] as string).trim() : "");
  const [first, ...rest] = str("fullName").split(/\s+/);

  await db
    .update(hrCandidates)
    .set({
      formData: {
        ...values,
        _startedAt: before._startedAt ?? now.toISOString(),
        ...(complete ? { _submittedAt: before._submittedAt ?? now.toISOString() } : {}),
      },
      formProgress: progressOf(INTERVIEW_FORM, values),
      formStatus: complete ? "complete" : "draft",
      ...(first ? { firstName: first, lastName: rest.join(" ") } : {}),
      ...(str("mobile") ? { phone: str("mobile") } : {}),
      ...(str("email") ? { email: str("email") } : {}),
      ...(str("position") ? { position: str("position") } : {}),
      updatedAt: now,
    })
    .where(eq(hrCandidates.id, candidate.id));

  // Files no longer referenced (replaced or removed) are dropped so they do not count against the cap.
  const used = new Set(FILE_FIELDS.map((k) => values[k]));
  for (const f of files) if (!used.has(f.id)) await deleteHrFile(f.id, "candidate", candidate.id);
  return { ok: true };
}

export async function saveInterviewUpload(candidateId: string, data: FormData, uploadedById: string | null) {
  const field = data.get("field");
  const file = data.get("file");
  if (typeof field !== "string" || !(FILE_FIELDS as readonly string[]).includes(field)) return { ok: false as const, error: "Unknown field." };
  if (!(file instanceof File) || !file.size) return { ok: false as const, error: "Pick a file." };
  if (file.size > FORM_FILE_MAX_BYTES) return { ok: false as const, error: "File exceeds 4 MB. Share larger files as a link." };
  const allowed = field === "photo" ? IMAGE : field === "resume" ? DOC : [...IMAGE, ...DOC];
  if (!allowed.includes(file.type)) {
    return { ok: false as const, error: field === "photo" ? "Use a JPG, PNG or WebP photo." : field === "resume" ? "Use a PDF or Word resume." : "Use an image, PDF or Word file." };
  }
  if ((await listHrFiles("candidate", candidateId)).length >= MAX_FILES_PER_CANDIDATE) {
    return { ok: false as const, error: "Too many files uploaded. Save the form, then try again." };
  }
  const res = await saveHrFile({ ownerKind: "candidate", ownerId: candidateId, field, file, uploadedById });
  if (!res.ok) return res;
  return { ok: true as const, file: { id: res.file.id, fileName: res.file.fileName, url: await signedHrFileUrl(res.file.storagePath) } };
}

/** Attachments with short-lived links. Authorize before calling. */
export async function filesWithUrls(ownerKind: "candidate" | "assessment", ownerId: string) {
  const rows = await listHrFiles(ownerKind, ownerId);
  return Promise.all(rows.map(async (f) => ({ id: f.id, fileName: f.fileName, field: f.field, mimeType: f.mimeType, url: await signedHrFileUrl(f.storagePath) })));
}
