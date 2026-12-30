import "server-only";
import { notFound } from "next/navigation";
import type { Employee } from "@/db/schema";
import { requireUser } from "@/lib/auth/current";
import { getMyFieldAccess } from "@/lib/auth/field-access";
import { canAccessModule } from "@/lib/auth/module-access";

/**
 * HR has two levels. Self-service (help desk, holidays, policies, one's own forms) needs the HR and Salary module.
 * Everything about other people needs the module AND the `hr.manage` permission.
 * Server actions must call these: the layout's module check never runs for an action.
 */
export async function canManageHr(me: Pick<Employee, "isActive"> | null | undefined): Promise<boolean> {
  if (!me?.isActive) return false;
  if (!(await canAccessModule("hr"))) return false;
  const access = await getMyFieldAccess();
  return access["hr.manage"]?.allowed === true;
}

export async function requireHrManagerPage(): Promise<Employee> {
  const me = await requireUser();
  if (!(await canManageHr(me))) notFound();
  return me;
}

export async function requireHrManager(): Promise<Employee> {
  const me = await requireUser();
  if (!(await canManageHr(me))) throw new Error("Forbidden");
  return me;
}

/** For self-service actions: signed in and holding the module. */
export async function requireHrUser(): Promise<Employee> {
  const me = await requireUser();
  if (!(await canAccessModule("hr"))) throw new Error("Forbidden");
  return me;
}
