"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { employees, hrRecords } from "@/db/schema";
import { requireHrManager } from "@/lib/hr/access";
import { rateLimitOrError } from "@/lib/rate-limit";

type Result = { ok: true } | { ok: false; error: string };

const Input = z.object({
  id: z.string().uuid().optional(),
  employeeId: z.string().uuid(),
  year: z.number().int().min(2000).max(2100),
  quarter: z.number().int().min(1).max(4),
  title: z.string().trim().min(1).max(200),
  target: z.number().positive().max(1e12),
  weight: z.number().positive().max(100),
  actual: z.number().min(0).max(1e12).nullable(),
});

function refresh() {
  revalidatePath("/hr/kpi");
  revalidatePath("/hr/appraisal-letters/appraisal");
}

export async function saveKpi(input: z.input<typeof Input>): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = Input.safeParse(input);
  if (!p.success) return { ok: false, error: "Give a name, a target above zero and a weight from 1 to 100." };
  const d = p.data;
  const [person] = await db.select({ id: employees.id }).from(employees).where(eq(employees.id, d.employeeId)).limit(1);
  if (!person) return { ok: false, error: "Unknown employee." };
  const row = {
    title: d.title,
    data: { year: d.year, quarter: d.quarter, target: d.target, weight: d.weight, actual: d.actual },
    updatedById: me.id,
    updatedAt: new Date(),
  };
  if (d.id) {
    const changed = await db
      .update(hrRecords)
      .set(row)
      .where(and(eq(hrRecords.id, d.id), eq(hrRecords.kind, "kpi"), eq(hrRecords.employeeId, d.employeeId)))
      .returning({ id: hrRecords.id });
    if (!changed.length) return { ok: false, error: "That KPI no longer exists." };
  } else {
    await db.insert(hrRecords).values({ ...row, kind: "kpi", employeeId: d.employeeId, status: "submitted", submittedAt: new Date(), createdById: me.id });
  }
  refresh();
  return { ok: true };
}

export async function deleteKpi(id: string): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: "Unknown KPI." };
  await db.delete(hrRecords).where(and(eq(hrRecords.id, id), eq(hrRecords.kind, "kpi")));
  refresh();
  return { ok: true };
}
