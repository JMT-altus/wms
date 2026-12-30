import "server-only";
import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { designations, employees, hrRecords } from "@/db/schema";
import { listHrFiles, signedHrFileUrl } from "@/lib/hr/files";

/** These helpers do not authorize: the page or action calling them must do that first. */
export interface Staff {
  id: string;
  name: string;
  department: string;
  designation: string;
  managerName: string;
  isActive: boolean;
}

export async function loadStaff(): Promise<Staff[]> {
  const rows = await db
    .select({
      id: employees.id,
      name: employees.name,
      department: employees.department,
      designation: designations.name,
      managerId: employees.managerId,
      isActive: employees.isActive,
    })
    .from(employees)
    .leftJoin(designations, eq(employees.designationId, designations.id))
    .orderBy(asc(employees.name));
  const names = new Map(rows.map((r) => [r.id, r.name]));
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    department: r.department ?? "",
    designation: r.designation ?? "",
    managerName: r.managerId ? (names.get(r.managerId) ?? "") : "",
    isActive: r.isActive,
  }));
}

export async function latestRecord(kind: string, employeeId: string) {
  const [row] = await db
    .select()
    .from(hrRecords)
    .where(and(eq(hrRecords.kind, kind), eq(hrRecords.employeeId, employeeId)))
    .orderBy(desc(hrRecords.updatedAt))
    .limit(1);
  return row ?? null;
}

export async function recordsOf(kind: string, employeeId: string) {
  return db
    .select()
    .from(hrRecords)
    .where(and(eq(hrRecords.kind, kind), eq(hrRecords.employeeId, employeeId)))
    .orderBy(asc(hrRecords.createdAt));
}

/** For kinds that are unique per employee (onboarding, declaration). */
export async function ensureRecord(kind: "onboarding" | "declaration", employeeId: string, actorId: string, title: string) {
  const found = await latestRecord(kind, employeeId);
  if (found) return found;
  await db.insert(hrRecords).values({ kind, employeeId, title, createdById: actorId, updatedById: actorId }).onConflictDoNothing();
  const row = await latestRecord(kind, employeeId);
  if (!row) throw new Error("Could not create the record.");
  return row;
}

export async function filesWithUrls(recordId: string) {
  const rows = await listHrFiles("record", recordId);
  return Promise.all(
    rows.map(async (f) => ({ id: f.id, field: f.field, fileName: f.fileName, createdAt: f.createdAt, url: await signedHrFileUrl(f.storagePath) })),
  );
}
