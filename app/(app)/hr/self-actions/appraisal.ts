"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { employees, hrRecords } from "@/db/schema";
import { requireHrManager } from "@/lib/hr/access";
import { recordsOf } from "@/lib/hr/self/data";
import { DIMENSIONS, kpiAttainment, overallScore, unscored, type Scores } from "@/lib/hr/self/scoring";
import { kpisFor } from "@/lib/hr/self/kpi-data";
import { rateLimitOrError } from "@/lib/rate-limit";

type Result = { ok: true } | { ok: false; error: string };

const pct = z.number().min(0).max(100);
const Input = z.object({
  employeeId: z.string().uuid(),
  year: z.number().int().min(2000).max(2100),
  quarter: z.number().int().min(1).max(4),
  action: z.enum(["save", "finalize", "reopen"]),
  scores: z.record(z.string().max(20), z.object({ self: pct.optional(), manager: pct.optional(), management: pct.optional() })),
});

export async function saveAppraisal(input: z.input<typeof Input>): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = Input.safeParse(input);
  if (!p.success) return { ok: false, error: "Scores must be between 0 and 100." };
  const d = p.data;
  const [person] = await db.select({ id: employees.id }).from(employees).where(eq(employees.id, d.employeeId)).limit(1);
  if (!person) return { ok: false, error: "Unknown employee." };

  const record = (await recordsOf("appraisal", d.employeeId)).find((r) => r.data.year === d.year && r.data.quarter === d.quarter);
  const now = new Date();
  if (d.action === "reopen") {
    if (!record) return { ok: false, error: "Nothing to reopen." };
    await db.update(hrRecords).set({ status: "draft", submittedAt: null, updatedById: me.id, updatedAt: now }).where(eq(hrRecords.id, record.id));
  } else {
    if (record?.status === "submitted") return { ok: false, error: "This appraisal is finalized. Reopen it to make changes." };
    const scores: Scores = {};
    // The KPI dimension is computed, never typed in.
    for (const dim of DIMENSIONS) if (dim.key !== "kpi" && d.scores[dim.key]) scores[dim.key] = d.scores[dim.key];
    const finalize = d.action === "finalize";
    if (finalize) {
      const missing = unscored(scores);
      if (missing.length) return { ok: false, error: `Management score needed for ${missing.join(", ")}.` };
    }
    const kpi = kpiAttainment(await kpisFor(d.employeeId, d.year, d.quarter));
    const row = {
      title: `Appraisal Q${d.quarter} ${d.year}`,
      data: { year: d.year, quarter: d.quarter, scores, kpi, overall: overallScore(scores, kpi) },
      status: finalize ? ("submitted" as const) : ("draft" as const),
      submittedAt: finalize ? now : null,
      updatedById: me.id,
      updatedAt: now,
    };
    if (record) await db.update(hrRecords).set(row).where(eq(hrRecords.id, record.id));
    else await db.insert(hrRecords).values({ ...row, kind: "appraisal", employeeId: d.employeeId, createdById: me.id });
  }
  revalidatePath("/hr/appraisal-letters/appraisal");
  revalidatePath("/hr/filled-forms");
  return { ok: true };
}
