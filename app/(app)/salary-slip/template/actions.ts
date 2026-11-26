"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentEmployee } from "@/lib/auth/current";
import { requireCapability } from "@/lib/auth/capability";
import { canAccessModule } from "@/lib/auth/module-access";
import { rateLimitOrError } from "@/lib/rate-limit";
import { SLIP_TEMPLATES_NOT_READY, SlipTemplateSchema } from "@/lib/salary/slip-template";
import { saveTemplateVersion, slipTemplatesReady } from "@/lib/queries/salary-slip-templates";

/**
 * Employees → Salary Slip → Edit template: saving a new version of the salary slip template. Checked here from the signed
 * session on every call — the Employees module and the sensitive `salary.slip.template` permission, which no admin or
 * super-admin holds without an explicit grant. Nothing here touches a salary figure.
 */

const SaveInput = z.object({ template: SlipTemplateSchema, appliesToEarlier: z.boolean() }).strict();

/** The Employees module and the template permission, or "Forbidden" before anything is read or written. */
async function editor() {
  const proof = await requireCapability("salary.slip.template");
  if (!(await canAccessModule("employees"))) throw new Error("Forbidden");
  return proof;
}

export async function saveSalarySlipTemplate(raw: unknown): Promise<{ ok: true; versionNo: number } | { ok: false; error: string }> {
  const proof = await editor();
  const limited = rateLimitOrError(proof.employeeId, "write");
  if (limited) return limited;
  const p = SaveInput.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "That template couldn't be read." };
  try {
    if (!(await slipTemplatesReady())) return { ok: false, error: `The template wasn't saved. ${SLIP_TEMPLATES_NOT_READY}` };
    const me = await getCurrentEmployee();
    const versionNo = await saveTemplateVersion({ id: proof.employeeId, name: me?.name ?? "—" }, p.data.template, p.data.appliesToEarlier);
    revalidatePath("/salary-slip", "layout");
    revalidatePath("/my-salary", "layout");
    return { ok: true, versionNo };
  } catch (err) {
    const ref = crypto.randomUUID().slice(0, 8);
    console.error(`[salary-slip] template save failed (ref ${ref})`, err instanceof Error ? err.message : err);
    return { ok: false, error: `The template couldn't be saved. Nothing was changed. If it keeps failing, give an administrator the reference ${ref}.` };
  }
}
