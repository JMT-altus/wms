import "server-only";
import { notFound } from "next/navigation";
import type { Employee } from "@/db/schema";
import { requireUser } from "@/lib/auth/current";
import { getMyFieldAccess } from "@/lib/auth/field-access";
import { canAccessModule } from "@/lib/auth/module-access";

/**
 * Who may use HR and Salary → Salary (the admin Salary section: monthly runs,
 * generation, disbursement, history, the employee salary report, Import Salary
 * Log, the Excel export, and other employees' statements and payslips).
 *
 * Two independent grants, both required, both from Admin & Master Setup:
 *   1. the HR and Salary module (module access; admins pass through the admin
 *      bypass unless denied, staff need a grant), and
 *   2. the `hr.salary.access` permission ("HR and Salary — Salary section
 *      access" in Field Permissions; admins have it unless denied by name or
 *      department, super-admins always, staff need a grant).
 * HR access alone never opens Salary, and a Salary grant opens no other HR
 * section. Identity always comes from the signed session — nothing here reads
 * the request. Decided per request, so a revoked grant stops working at once.
 *
 * Before the move this section was admin-only (requireAdmin) under Employees;
 * with no grants set, every admin keeps exactly that access.
 */
export const SALARY_SECTION_PERMISSION = "hr.salary.access" as const;

/** Whether the signed-in employee may use the Salary section. */
export async function canAccessSalarySection(me: Pick<Employee, "isActive"> | null | undefined): Promise<boolean> {
  if (!me || !me.isActive) return false;
  if (!(await canAccessModule("hr"))) return false;
  const access = await getMyFieldAccess();
  return access[SALARY_SECTION_PERMISSION]?.allowed === true;
}

/** For pages: the signed-in employee, or a 404 (as other permission-gated pages answer) before anything is read. */
export async function requireSalaryPage(): Promise<Employee> {
  const me = await requireUser();
  if (!(await canAccessSalarySection(me))) notFound();
  return me;
}

/** For server actions: the signed-in employee, or "Forbidden" before anything is read or written. */
export async function requireSalaryAccess(): Promise<Employee> {
  const me = await requireUser();
  if (!(await canAccessSalarySection(me))) throw new Error("Forbidden");
  return me;
}
