import "server-only";
import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/db";
import { employees, type Employee } from "@/db/schema";
import { getFieldAccessFor } from "@/lib/auth/field-access";
import { getModuleAccessFor } from "@/lib/auth/module-access";

/** The same test as canManageHr, for somebody other than the caller. */
export async function canBeAssigned(person: Employee): Promise<boolean> {
  if (!person.isActive) return false;
  const [modules, fields] = await Promise.all([getModuleAccessFor(person), getFieldAccessFor(person)]);
  return Boolean(modules.hr?.allowed && fields["hr.manage"]?.allowed);
}

export async function listAssignees(): Promise<{ id: string; name: string }[]> {
  const staff = await db.select().from(employees).where(eq(employees.isActive, true)).orderBy(asc(employees.name));
  const out: { id: string; name: string }[] = [];
  for (let i = 0; i < staff.length; i += 8) {
    const chunk = staff.slice(i, i + 8);
    const allowed = await Promise.all(chunk.map(canBeAssigned));
    chunk.forEach((p, n) => allowed[n] && out.push({ id: p.id, name: p.name }));
  }
  return out;
}
