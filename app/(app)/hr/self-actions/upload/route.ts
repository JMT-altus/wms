import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { employees, hrRecords } from "@/db/schema";
import { canManageHr, requireHrUser } from "@/lib/hr/access";
import { listHrFiles, saveHrFile, signedHrFileUrl } from "@/lib/hr/files";
import { ensureRecord } from "@/lib/hr/self/data";
import { ONBOARDING_FILE_KEYS } from "@/lib/hr/self/onboarding-spec";
import { rateLimitOrError } from "@/lib/rate-limit";

/** A route handler rather than a server action: actions cap request bodies at 1 MB, too small for scans. */
const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });
const MAX_FILES_PER_RECORD = 100;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(req: Request) {
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !URL.canParse(origin) || new URL(origin).host !== host) return fail("Forbidden", 403);
  let me;
  try {
    me = await requireHrUser();
  } catch (err) {
    if (err instanceof Error && err.message === "Forbidden") return fail("Forbidden", 403);
    throw err;
  }
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return fail(limited.error, 429);

  const form = await req.formData().catch(() => null);
  if (!form) return fail("The upload could not be read.");
  const purpose = form.get("purpose");
  const employeeId = String(form.get("employeeId") ?? "");
  const field = String(form.get("field") ?? "");
  const file = form.get("file");
  if (!UUID.test(employeeId) || !(file instanceof File)) return fail("Pick a file.");

  const manager = await canManageHr(me);
  if (purpose === "onboarding") {
    if (employeeId !== me.id && !manager) return fail("Forbidden", 403);
    if (!ONBOARDING_FILE_KEYS.includes(field)) return fail("Unknown field.");
  } else if (purpose === "declaration") {
    // Only HR files the signed scan.
    if (!manager) return fail("Forbidden", 403);
    if (field !== "signed_copy") return fail("Unknown field.");
  } else {
    return fail("Unknown upload.");
  }
  const [person] = await db.select({ id: employees.id }).from(employees).where(eq(employees.id, employeeId)).limit(1);
  if (!person) return fail("That employee was not found.", 404);

  const record = await ensureRecord(purpose, employeeId, me.id, purpose === "onboarding" ? "Employee Onboarding Form" : "Declaration");
  // Replaced scans stay until the form is final, so the number of uploads needs its own limit.
  if ((await listHrFiles("record", record.id)).length >= MAX_FILES_PER_RECORD) return fail("Upload limit reached. Submit the form, or ask HR.");
  const saved = await saveHrFile({ ownerKind: "record", ownerId: record.id, field, file, uploadedById: me.id });
  if (!saved.ok) return fail(saved.error);

  if (purpose === "declaration") {
    const now = new Date();
    await db.update(hrRecords).set({ status: "submitted", submittedAt: now, updatedAt: now, updatedById: me.id }).where(eq(hrRecords.id, record.id));
    revalidatePath("/hr/my-declaration");
    revalidatePath("/hr/during-employment/declaration-status");
    revalidatePath("/hr/filled-forms");
  }
  return NextResponse.json({ ok: true, file: { id: saved.file.id, fileName: saved.file.fileName, url: await signedHrFileUrl(saved.file.storagePath) } });
}
