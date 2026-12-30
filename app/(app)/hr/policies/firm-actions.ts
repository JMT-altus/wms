"use server";

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { hrPolicies, hrPolicySignatures } from "@/db/schema";
import { canManageHr, requireHrManager, requireHrUser } from "@/lib/hr/access";
import { deleteHrFile, listHrFiles, saveHrFile } from "@/lib/hr/files";
import { rateLimitOrError } from "@/lib/rate-limit";

type Result<T = unknown> = ({ ok: true } & T) | { ok: false; error: string };
const PATH = "/hr/policies";
const Id = z.string().uuid();

const PolicySchema = z.object({
  id: z.union([Id, z.literal("")]),
  title: z.string().trim().min(1, "Give the policy a title.").max(200),
  description: z.string().trim().max(500),
  body: z.string().trim().max(100_000),
  publish: z.boolean(),
});

/** Create or edit a firm policy. Changing the text of a published one raises the version, so it is signed again. */
export async function savePolicy(input: z.input<typeof PolicySchema>): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = PolicySchema.safeParse(input);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the form." };
  const { id, publish, ...values } = p.data;
  if (publish && !values.body) return { ok: false, error: "Write the policy text before publishing." };

  if (!id) {
    await db.insert(hrPolicies).values({ ...values, status: publish ? "published" : "draft", createdById: me.id });
  } else {
    const [old] = await db.select().from(hrPolicies).where(eq(hrPolicies.id, id)).limit(1);
    if (!old || old.category !== "firm" || old.status === "archived") return { ok: false, error: "Policy not found." };
    if (old.status === "published" && !values.body) return { ok: false, error: "A published policy needs its text." };
    const changed = old.status === "published" && old.body !== values.body;
    await db
      .update(hrPolicies)
      .set({ ...values, status: publish ? "published" : old.status, version: changed ? old.version + 1 : old.version, updatedAt: new Date() })
      .where(eq(hrPolicies.id, id));
  }
  revalidatePath(PATH);
  if (id) revalidatePath(`${PATH}/${id}`);
  return { ok: true };
}

/** A draft is deleted; a published policy is archived, so its signatures stay on file. */
export async function removePolicy(id: string): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = Id.safeParse(id);
  if (!p.success) return { ok: false, error: "Policy not found." };
  const [row] = await db.select().from(hrPolicies).where(eq(hrPolicies.id, p.data)).limit(1);
  if (!row) return { ok: false, error: "Policy not found." };
  if (row.category === "firm" && row.status === "published") {
    await db.update(hrPolicies).set({ status: "archived", updatedAt: new Date() }).where(eq(hrPolicies.id, row.id));
  } else {
    for (const f of await listHrFiles("policy", row.id)) await deleteHrFile(f.id, "policy", row.id);
    await db.delete(hrPolicies).where(eq(hrPolicies.id, row.id));
  }
  revalidatePath(PATH);
  return { ok: true };
}

export async function uploadPolicyFile(form: FormData): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = z
    .object({ title: z.string().trim().min(1, "Give the file a title.").max(200), category: z.string().trim().min(1, "Name a category.").max(80) })
    .safeParse({ title: form.get("title"), category: form.get("category") });
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the form." };
  if (p.data.category.toLowerCase() === "firm") return { ok: false, error: "Use another category name." };
  const file = form.get("file");
  if (!(file instanceof File)) return { ok: false, error: "Pick a file." };
  const [row] = await db.insert(hrPolicies).values({ ...p.data, status: "published", createdById: me.id }).returning({ id: hrPolicies.id });
  const drop = () => db.delete(hrPolicies).where(eq(hrPolicies.id, row!.id));
  try {
    const saved = await saveHrFile({ ownerKind: "policy", ownerId: row!.id, field: "file", file, uploadedById: me.id });
    if (!saved.ok) {
      await drop();
      return saved;
    }
  } catch {
    await drop();
    return { ok: false, error: "Upload failed. Try again." };
  }
  revalidatePath(PATH);
  return { ok: true };
}

/** The signer is the session's employee and the version is the live one; neither comes from the caller. */
export async function signFirmPolicy(id: string, signedName: string, version: number): Promise<Result> {
  const me = await requireHrUser();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = z.object({ id: Id, signedName: z.string().trim().min(2, "Type your full name.").max(120) }).safeParse({ id, signedName });
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the form." };
  const [row] = await db.select().from(hrPolicies).where(eq(hrPolicies.id, p.data.id)).limit(1);
  if (!row || row.category !== "firm" || (row.status !== "published" && !(await canManageHr(me)))) return { ok: false, error: "Policy not found." };
  if (row.status !== "published") return { ok: false, error: "This policy is not published." };
  if (row.version !== version) return { ok: false, error: "This policy has changed. Reload and read the new version." };
  await db
    .insert(hrPolicySignatures)
    .values({ policyId: row.id, employeeId: me.id, version: row.version, signedName: p.data.signedName })
    .onConflictDoNothing();
  revalidatePath(PATH);
  revalidatePath(`${PATH}/${row.id}`);
  return { ok: true };
}
