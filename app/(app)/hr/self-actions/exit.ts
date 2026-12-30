"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { employees, hrRecords } from "@/db/schema";
import { requireHrManager } from "@/lib/hr/access";
import { missingIn, sanitizeValues } from "@/lib/hr/forms/validate";
import { latestRecord } from "@/lib/hr/self/data";
import { HANDOVER_SPEC, INTERVIEW_SPEC, pendingItems } from "@/lib/hr/self/exit-spec";
import { rateLimitOrError } from "@/lib/rate-limit";

type Result = { ok: true } | { ok: false; error: string };

export async function saveExitForm(kind: "exit_interview" | "handover", employeeId: string, input: Record<string, unknown>, submit: boolean): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = z.object({ kind: z.enum(["exit_interview", "handover"]), employeeId: z.string().uuid() }).safeParse({ kind, employeeId });
  if (!p.success) return { ok: false, error: "Unknown form or employee." };
  const [person] = await db.select({ name: employees.name }).from(employees).where(eq(employees.id, employeeId)).limit(1);
  if (!person) return { ok: false, error: "Unknown employee." };

  const spec = p.data.kind === "handover" ? HANDOVER_SPEC : INTERVIEW_SPEC;
  const values = sanitizeValues(spec, input);
  const record = await latestRecord(p.data.kind, employeeId);
  const final = submit === true || record?.status === "submitted";
  if (final) {
    if (p.data.kind === "handover") {
      const missing = spec.sections.flatMap((s) => missingIn(s, values));
      if (missing.length) return { ok: false, error: `Still needed - ${missing.slice(0, 3).join(", ")}.` };
      const pending = pendingItems(values);
      if (pending.length) return { ok: false, error: `${pending.length} item(s) still pending: ${pending[0]}.` };
    } else if (Object.keys(values).filter((k) => /^(q|r_)/.test(k)).length === 0) {
      return { ok: false, error: "Answer at least one question before submitting." };
    }
  }

  const now = new Date();
  const row = {
    title: p.data.kind === "handover" ? "Handover & Clearance Checklist" : "Exit Interview",
    data: values,
    status: final ? ("submitted" as const) : ("draft" as const),
    submittedAt: final ? (record?.submittedAt ?? now) : null,
    updatedById: me.id,
    updatedAt: now,
  };
  if (record) await db.update(hrRecords).set(row).where(eq(hrRecords.id, record.id));
  else await db.insert(hrRecords).values({ ...row, kind: p.data.kind, employeeId, createdById: me.id });
  revalidatePath("/hr/exit/exit-interview-handover");
  revalidatePath("/hr/filled-forms");
  return { ok: true };
}
