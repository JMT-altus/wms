"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { employeeEvents, holidays } from "@/db/schema";
import { requireHrManager } from "@/lib/hr/access";
import { isValidYmd } from "@/lib/dates";
import { rateLimitOrError } from "@/lib/rate-limit";

/*
 * The HR screen's way into the `holidays` table attendance grades from. Same writes and audit events as the admin
 * screen's actions, which stay admin-only; these admit HR managers.
 */
type Result = { ok: true } | { ok: false; error: string };

function refresh() {
  for (const p of ["/hr/holidays", "/admin/holidays", "/attendance"]) revalidatePath(p);
}

const AddSchema = z.object({
  holidayDate: z.string().refine(isValidYmd, "Pick a date."),
  label: z.string().trim().min(1, "Name the holiday.").max(120),
  isOptional: z.boolean(),
});

export async function addHrHoliday(input: z.input<typeof AddSchema>): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = AddSchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the form." };
  const [added] = await db
    .insert(holidays)
    .values({ ...p.data, createdById: me.id })
    .onConflictDoNothing({ target: holidays.holidayDate })
    .returning({ id: holidays.id });
  if (!added) return { ok: false, error: "A holiday already exists on this date." };
  await db.insert(employeeEvents).values({
    employeeId: me.id,
    actorId: me.id,
    eventType: "holiday_added",
    toValue: { holidayDate: p.data.holidayDate, label: p.data.label },
  });
  refresh();
  return { ok: true };
}

export async function deleteHrHoliday(id: string): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = z.string().uuid().safeParse(id);
  if (!p.success) return { ok: false, error: "Holiday not found." };
  const [gone] = await db.delete(holidays).where(eq(holidays.id, p.data)).returning({ date: holidays.holidayDate, label: holidays.label });
  if (!gone) return { ok: false, error: "Holiday not found." };
  await db.insert(employeeEvents).values({
    employeeId: me.id,
    actorId: me.id,
    eventType: "holiday_removed",
    fromValue: { holidayDate: gone.date, label: gone.label },
  });
  refresh();
  return { ok: true };
}
