import "server-only";
import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { departments, designations, employees, hrCandidates, hrFiles, hrRecords } from "@/db/schema";
import { dataLines, describeKind, labelsFor } from "./forms";

export interface Person {
  id: string;
  name: string;
  email: string;
  phone: string;
  department: string;
  designation: string;
  avatarUrl: string | null;
  isActive: boolean;
}

export async function listPeople(id?: string): Promise<Person[]> {
  const rows = await db
    .select({
      id: employees.id,
      name: employees.name,
      email: employees.email,
      phone: employees.whatsappPhone,
      department: employees.department,
      departmentName: departments.name,
      designation: designations.name,
      avatarUrl: employees.avatarUrl,
      isActive: employees.isActive,
    })
    .from(employees)
    .leftJoin(departments, eq(employees.departmentId, departments.id))
    .leftJoin(designations, eq(employees.designationId, designations.id))
    .where(id ? eq(employees.id, id) : undefined)
    .orderBy(employees.name);
  return rows.map(({ departmentName, ...r }) => ({
    ...r,
    phone: r.phone ?? "",
    department: departmentName ?? r.department ?? "",
    designation: r.designation ?? "",
  }));
}

export interface FormRow {
  id: string;
  source: "record" | "candidate";
  kind: string;
  form: string;
  section: string;
  person: string;
  employeeId: string | null;
  status: "draft" | "submitted";
  /** ISO instant: submitted, or last saved for a draft. */
  date: string;
}

/** Every saved record and candidate form, newest first. */
export async function listFormRows(): Promise<FormRow[]> {
  const [records, candidates] = await Promise.all([
    db
      .select({
        id: hrRecords.id,
        kind: hrRecords.kind,
        title: hrRecords.title,
        status: hrRecords.status,
        submittedAt: hrRecords.submittedAt,
        updatedAt: hrRecords.updatedAt,
        employeeId: hrRecords.employeeId,
        employeeName: employees.name,
        firstName: hrCandidates.firstName,
        lastName: hrCandidates.lastName,
      })
      .from(hrRecords)
      .leftJoin(employees, eq(hrRecords.employeeId, employees.id))
      .leftJoin(hrCandidates, eq(hrRecords.candidateId, hrCandidates.id))
      .where(sql`${hrRecords.kind} not like 'template:%'`)
      .orderBy(desc(hrRecords.updatedAt)),
    db
      .select({
        id: hrCandidates.id,
        firstName: hrCandidates.firstName,
        lastName: hrCandidates.lastName,
        status: hrCandidates.formStatus,
        updatedAt: hrCandidates.updatedAt,
      })
      .from(hrCandidates)
      .where(and(isNull(hrCandidates.deletedAt), sql`${hrCandidates.formData} <> '{}'::jsonb`)),
  ]);
  return [
    ...records.map((r): FormRow => ({
      id: r.id,
      source: "record",
      kind: r.kind,
      ...describeKind(r.kind),
      person: r.employeeName ?? (`${r.firstName ?? ""} ${r.lastName ?? ""}`.trim() || "-"),
      employeeId: r.employeeId,
      status: r.status,
      date: (r.submittedAt ?? r.updatedAt).toISOString(),
    })),
    ...candidates.map((c): FormRow => ({
      id: c.id,
      source: "candidate",
      kind: "candidate",
      ...describeKind("candidate"),
      person: `${c.firstName} ${c.lastName}`.trim(),
      employeeId: null,
      status: c.status === "complete" ? "submitted" : "draft",
      date: c.updatedAt.toISOString(),
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));
}

/** File id to file name, for the records given. */
export async function filesFor(ownerIds: string[]) {
  if (!ownerIds.length) return [];
  return db.select().from(hrFiles).where(inArray(hrFiles.ownerId, ownerIds));
}

/** One saved form with its answers as lines. Callers must have authorized. */
export async function loadForm(source: "record" | "candidate", id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  let kind = "candidate";
  let person = "";
  let email: string | null = null;
  let status: "draft" | "submitted";
  let when: Date;
  let data: Record<string, unknown>;
  let employeeId: string | null = null;
  let title = "";
  if (source === "candidate") {
    const [c] = await db.select().from(hrCandidates).where(and(eq(hrCandidates.id, id), isNull(hrCandidates.deletedAt))).limit(1);
    if (!c) return null;
    person = `${c.firstName} ${c.lastName}`.trim();
    email = c.email;
    status = c.formStatus === "complete" ? "submitted" : "draft";
    when = c.updatedAt;
    data = c.formData;
  } else {
    const [r] = await db.select().from(hrRecords).where(eq(hrRecords.id, id)).limit(1);
    if (!r) return null;
    kind = r.kind;
    title = r.title;
    status = r.status;
    when = r.submittedAt ?? r.updatedAt;
    data = r.data;
    employeeId = r.employeeId;
    if (r.employeeId) {
      const [e] = await db.select({ name: employees.name, email: employees.email }).from(employees).where(eq(employees.id, r.employeeId)).limit(1);
      person = e?.name ?? "";
      email = e?.email ?? null;
    } else if (r.candidateId) {
      const [c] = await db.select().from(hrCandidates).where(eq(hrCandidates.id, r.candidateId)).limit(1);
      person = c ? `${c.firstName} ${c.lastName}`.trim() : "";
      email = c?.email ?? null;
    }
  }
  const files = await filesFor([id]);
  const info = describeKind(kind);
  return {
    id,
    source,
    kind,
    ...info,
    title: title || info.form,
    person: person || "-",
    email,
    employeeId,
    status,
    when,
    files,
    lines: dataLines(data, new Map(files.map((f) => [f.id, f.fileName])), labelsFor(kind)),
  };
}
