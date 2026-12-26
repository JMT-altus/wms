"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Employee } from "@/db/schema";
import { getCurrentEmployee } from "@/lib/auth/current";
import { canAccessModule } from "@/lib/auth/module-access";
import { rateLimitOrError } from "@/lib/rate-limit";
import { checkCustomersForDelete as checkFor, deleteCustomersFor, setCustomersActiveFor } from "@/lib/masters/customer-manage";
import {
  DELETE_WORD,
  MANAGE_LIMITS,
  ONLY_ADMINS_MANAGE,
  type CheckForDeleteResult,
  type DeleteResult,
  type SetActiveResult,
} from "@/lib/masters/customer-manage-shared";

/**
 * Deactivate / Activate and Delete permanently, from the Customer Master's
 * filter band. Admin-only, checked here on every call — the screen hides the
 * buttons from everyone else, but a server action can be called without the
 * screen. The same table opens at /forms/client-kyc/clients (Forms),
 * /masters/customers (Masters) and /master-setup/customer-master, so either
 * module grant lets an admin in.
 */

type Denied = { ok: false; error: string };

async function adminGuard(kind: "write" | "read"): Promise<{ me: Employee } | { error: Denied }> {
  const me = await getCurrentEmployee();
  if (!me || !me.isActive) return { error: { ok: false, error: "Please sign in again." } };
  if (!me.isAdmin) return { error: { ok: false, error: ONLY_ADMINS_MANAGE } };
  if (!(await canAccessModule("forms")) && !(await canAccessModule("masters"))) {
    return { error: { ok: false, error: "You don't have access to the Customer Master." } };
  }
  const limited = rateLimitOrError(me.id, kind);
  if (limited) return { error: limited };
  return { me };
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ids = (max: number) =>
  z
    .array(z.string().regex(UUID_RE, "Invalid customer id."))
    .min(1, "Select customers first.")
    .max(max, `At most ${max} customers at a time.`)
    .transform((list) => [...new Set(list)]);

const SetActiveInput = z.object({ ids: ids(MANAGE_LIMITS.setActive), active: z.boolean() });
const CheckInput = z.object({ ids: ids(MANAGE_LIMITS.check) });
const DeleteInput = z.object({ ids: ids(MANAGE_LIMITS.delete), confirm: z.string() });

function firstIssue(err: z.ZodError): string {
  return err.issues[0]?.message ?? "Please check the selection and try again.";
}

function failure(err: unknown): string {
  const e = err as { message?: string; cause?: { message?: string } };
  return `Could not save: ${e?.cause?.message ?? e?.message ?? String(err)}`;
}

function revalidateCustomerScreens(): void {
  revalidatePath("/forms/client-kyc/clients");
  revalidatePath("/forms/client-kyc/credit-limit");
  revalidatePath("/masters/customers");
  revalidatePath("/master-setup/customer-master");
}

/** Mark the ticked customers inactive (or active again). Only those not already so change. */
export async function setCustomersActive(input: unknown): Promise<SetActiveResult> {
  const g = await adminGuard("write");
  if ("error" in g) return g.error;
  const parsed = SetActiveInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    const res = await setCustomersActiveFor(parsed.data.ids, parsed.data.active, g.me.id);
    if (res.changed.length > 0) revalidateCustomerScreens();
    return { ok: true, ...res };
  } catch (err) {
    return { ok: false, error: failure(err) };
  }
}

/** Which ticked customers can be deleted, and why the others cannot. Changes nothing. */
export async function checkCustomersForDelete(input: unknown): Promise<CheckForDeleteResult> {
  const g = await adminGuard("read");
  if ("error" in g) return g.error;
  const parsed = CheckInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  try {
    return { ok: true, ...(await checkFor(parsed.data.ids)) };
  } catch (err) {
    return { ok: false, error: `Could not check: ${(err as Error)?.message ?? String(err)}` };
  }
}

/**
 * Delete the ticked customers that have no linked records, with their
 * contacts, addresses, bank accounts, products, sales lines and credit-limit
 * history. Each is checked again at the moment of deleting; a linked one is
 * skipped, never deleted, and none of its links are cleared.
 */
export async function deleteCustomersPermanently(input: unknown): Promise<DeleteResult> {
  const g = await adminGuard("write");
  if ("error" in g) return g.error;
  const parsed = DeleteInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: firstIssue(parsed.error) };
  if (parsed.data.confirm.trim() !== DELETE_WORD) {
    return { ok: false, error: `Type ${DELETE_WORD} to confirm. Nothing was deleted.` };
  }
  try {
    const res = await deleteCustomersFor(parsed.data.ids, g.me.id);
    if (res.deleted.length > 0) revalidateCustomerScreens();
    return { ok: true, deletedBy: g.me.name, deletedAt: new Date().toISOString(), ...res };
  } catch (err) {
    return { ok: false, error: `Nothing was deleted: ${(err as Error)?.message ?? String(err)}` };
  }
}
