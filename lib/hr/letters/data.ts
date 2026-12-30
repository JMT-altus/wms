import "server-only";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db";
import { departments, designations, employees, hrCandidates, payingEntities } from "@/db/schema";

export interface LetterRecipient {
  kind: "candidate" | "employee";
  id: string;
  label: string;
  values: Record<string, string>;
}

export async function loadLetterContext(kinds: ReadonlyArray<"candidate" | "employee">) {
  const [entities, deps, staff, candidates] = await Promise.all([
    db.select({ name: payingEntities.name }).from(payingEntities).where(eq(payingEntities.isActive, true)).orderBy(asc(payingEntities.sortOrder)),
    db.select({ name: departments.name }).from(departments).orderBy(asc(departments.name)),
    db
      .select({
        id: employees.id,
        name: employees.name,
        email: employees.email,
        phone: employees.whatsappPhone,
        department: employees.department,
        designation: designations.name,
        managerId: employees.managerId,
        isAdmin: employees.isAdmin,
      })
      .from(employees)
      .leftJoin(designations, eq(employees.designationId, designations.id))
      .where(eq(employees.isActive, true))
      .orderBy(asc(employees.name)),
    kinds.includes("candidate")
      ? db.select().from(hrCandidates).where(and(isNull(hrCandidates.deletedAt))).orderBy(desc(hrCandidates.createdAt)).limit(500)
      : Promise.resolve([]),
  ]);
  const nameOf = new Map(staff.map((s) => [s.id, s.name]));
  const recipients: LetterRecipient[] = [];
  if (kinds.includes("employee")) {
    for (const s of staff) {
      recipients.push({
        kind: "employee",
        id: s.id,
        label: s.name,
        values: {
          name: s.name,
          email: s.email,
          phone: s.phone ?? "",
          department: s.department ?? "",
          designation: s.designation ?? "",
          position: s.designation ?? "",
          managerName: s.managerId ? (nameOf.get(s.managerId) ?? "") : "",
        },
      });
    }
  }
  for (const c of candidates) {
    const name = `${c.firstName} ${c.lastName}`.trim();
    const form = c.formData as Record<string, unknown>;
    const address = ["address1", "address2", "address3", "address4", "city", "state", "pincode"].map((k) => form[k]).filter(Boolean).join(", ");
    recipients.push({
      kind: "candidate",
      id: c.id,
      label: c.position ? `${name} · ${c.position}` : name,
      values: { name, email: c.email ?? "", phone: c.phone ?? "", position: c.position ?? "", designation: c.position ?? "", address },
    });
  }
  return {
    entities: entities.length ? entities.map((e) => e.name) : ["JMT Drive Solutions"],
    departments: deps.map((d) => d.name),
    signers: ["HR Team", ...staff.filter((s) => s.isAdmin).map((s) => s.name)],
    employeeNames: staff.map((s) => s.name),
    recipients,
  };
}
