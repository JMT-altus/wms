"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { employees, hrRecords } from "@/db/schema";
import { requireHrManager } from "@/lib/hr/access";
import { rateLimitOrError } from "@/lib/rate-limit";

type Result = { ok: true } | { ok: false; error: string };
const Id = z.string().uuid();
const Skills = z.array(z.string().trim().min(1).max(60)).max(60);

/** Merge a change into the person's one `person_file` record. */
async function patchPersonFile(meId: string, employeeId: string, patch: Record<string, unknown>): Promise<Result> {
  const [person] = await db.select({ id: employees.id }).from(employees).where(eq(employees.id, employeeId)).limit(1);
  if (!person) return { ok: false, error: "Person not found." };
  const where = and(eq(hrRecords.kind, "person_file"), eq(hrRecords.employeeId, employeeId));
  await db.insert(hrRecords).values({ kind: "person_file", employeeId, title: "HR File Checklist", createdById: meId }).onConflictDoNothing();
  const [row] = await db.select({ data: hrRecords.data }).from(hrRecords).where(where).limit(1);
  await db.update(hrRecords).set({ data: { ...row?.data, ...patch }, updatedById: meId, updatedAt: new Date() }).where(where);
  revalidatePath(`/hr/records/${employeeId}`);
  return { ok: true };
}

export async function saveSkills(employeeId: string, skills: string[], options: string[]): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = z.object({ employeeId: Id, skills: Skills, options: Skills }).safeParse({ employeeId, skills, options });
  if (!p.success) return { ok: false, error: "Check the skill list." };
  return patchPersonFile(me.id, p.data.employeeId, { skills: p.data.skills, skillOptions: p.data.options });
}

export async function setAssetsAllocated(employeeId: string, allocated: boolean): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = z.object({ employeeId: Id, allocated: z.boolean() }).safeParse({ employeeId, allocated });
  if (!p.success) return { ok: false, error: "Person not found." };
  return patchPersonFile(me.id, p.data.employeeId, { assetsAllocatedAt: p.data.allocated ? new Date().toISOString() : null });
}
