import "server-only";
import { desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { employees, hrRecords } from "@/db/schema";
import { defaultDesign, LetterDesignSchema, type LetterDesign } from "./design";
import type { LetterTemplate } from "./types";

/** Saved versions live in hr_records as `template:<key>`; every save adds a row, so earlier wording is never lost. */
export const templateKind = (key: string) => `template:${key}`;

export async function loadDesign(template: LetterTemplate) {
  const rows = await db
    .select({ data: hrRecords.data, createdAt: hrRecords.createdAt, by: employees.name })
    .from(hrRecords)
    .leftJoin(employees, eq(hrRecords.createdById, employees.id))
    .where(eq(hrRecords.kind, templateKind(template.key)))
    .orderBy(desc(hrRecords.createdAt));
  const saved = LetterDesignSchema.safeParse(rows[0]?.data.design);
  return {
    design: saved.success ? saved.data : (defaultDesign(template) as LetterDesign),
    versions: rows.map((r, i) => ({ versionNo: rows.length - i, createdAt: r.createdAt.toISOString(), createdByName: r.by ?? "-" })),
  };
}
