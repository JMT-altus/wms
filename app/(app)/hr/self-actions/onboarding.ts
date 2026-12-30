"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { employees, hrRecords } from "@/db/schema";
import { canManageHr, requireHrUser } from "@/lib/hr/access";
import { deleteHrFile, listHrFiles } from "@/lib/hr/files";
import { sanitizeValues } from "@/lib/hr/forms/validate";
import { ensureRecord } from "@/lib/hr/self/data";
import { ONBOARDING_FILE_KEYS, ONBOARDING_SPEC, copyPermanentAddress, onboardingMissing } from "@/lib/hr/self/onboarding-spec";
import { rateLimitOrError } from "@/lib/rate-limit";

type Result = { ok: true } | { ok: false; error: string };

export async function saveOnboarding(employeeId: string, input: Record<string, unknown>, submit: boolean): Promise<Result> {
  const me = await requireHrUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  if (!z.string().uuid().safeParse(employeeId).success) return { ok: false, error: "Unknown employee." };
  if (employeeId !== me.id && !(await canManageHr(me))) return { ok: false, error: "You can only edit your own form." };
  const [person] = await db.select({ id: employees.id }).from(employees).where(eq(employees.id, employeeId)).limit(1);
  if (!person) return { ok: false, error: "Unknown employee." };

  const record = await ensureRecord("onboarding", employeeId, me.id, "Employee Onboarding Form");
  const values = copyPermanentAddress(sanitizeValues(ONBOARDING_SPEC, input));

  // A file answer must be a file that was uploaded to this form, for that field.
  const files = await listHrFiles("record", record.id);
  for (const key of ONBOARDING_FILE_KEYS) {
    if (values[key] && !files.some((f) => f.id === values[key] && f.field === key)) delete values[key];
  }

  // A submitted form stays complete: later edits are held to the same rules.
  const final = submit === true || record.status === "submitted";
  if (final) {
    const missing = onboardingMissing(values);
    if (missing.length) return { ok: false, error: `Still needed - ${missing.slice(0, 3).join(", ")}${missing.length > 3 ? ` and ${missing.length - 3} more` : ""}.` };
  }

  const now = new Date();
  await db
    .update(hrRecords)
    .set({
      data: values,
      status: final ? "submitted" : "draft",
      submittedAt: final ? (record.submittedAt ?? now) : null,
      updatedById: me.id,
      updatedAt: now,
    })
    .where(eq(hrRecords.id, record.id));

  // Replaced or removed scans are not kept once the form is final.
  if (final) {
    for (const f of files) if (values[f.field] !== f.id) await deleteHrFile(f.id, "record", record.id);
  }
  revalidatePath("/hr/post-appointment/onboarding-form");
  revalidatePath("/hr/during-employment/induction");
  revalidatePath("/hr/filled-forms");
  return { ok: true };
}
