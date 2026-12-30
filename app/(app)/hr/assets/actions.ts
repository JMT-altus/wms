"use server";

import { revalidatePath } from "next/cache";
import { eq, like } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db";
import { hrAssets } from "@/db/schema";
import { requireHrManager } from "@/lib/hr/access";
import { deleteHrFile, listHrFiles, saveHrFile } from "@/lib/hr/files";
import { decryptSecret, encryptSecret } from "@/lib/hr/secret";
import { ASSET_TYPES, nextAssetCode } from "@/lib/hr/admin/assets";
import { isValidYmd } from "@/lib/dates";
import { rateLimitOrError } from "@/lib/rate-limit";

type Result<T = unknown> = ({ ok: true } & T) | { ok: false; error: string };
const Id = z.string().uuid();
const short = z.string().trim().max(200);
const long = z.string().trim().max(3000);

const AssetSchema = z.object({
  id: z.union([Id, z.literal("")]),
  assetName: z.string().refine((v) => v in ASSET_TYPES, "Choose the asset."),
  make: short,
  model: short,
  location: short,
  description: long,
  specifications: long,
  warrantyTill: z.union([z.literal(""), z.string().refine(isValidYmd, "Check the warranty date.")]),
  underAmc: z.enum(["yes", "no"]),
  vendorName: short,
  issuedToId: z.union([z.literal(""), Id]),
  notes: long,
  username: short,
  password: z.string().max(500),
  clearPassword: z.boolean(),
});

const refresh = () => revalidatePath("/hr/assets");

export async function saveAsset(form: FormData): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const text = (k: string) => String(form.get(k) ?? "");
  const p = AssetSchema.safeParse({
    ...Object.fromEntries(Object.keys(AssetSchema.shape).map((k) => [k, text(k)])),
    clearPassword: form.get("clearPassword") === "on",
  });
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Check the form." };
  const { id, password, clearPassword, underAmc, warrantyTill, issuedToId, ...rest } = p.data;
  const values = {
    ...rest,
    underAmc: underAmc === "yes",
    warrantyTill: warrantyTill || null,
    issuedToId: issuedToId || null,
    ...(password ? { passwordEncrypted: encryptSecret(password) } : clearPassword ? { passwordEncrypted: null } : {}),
  };

  let assetId = id;
  if (id) {
    const [row] = await db.update(hrAssets).set({ ...values, updatedAt: new Date() }).where(eq(hrAssets.id, id)).returning({ id: hrAssets.id });
    if (!row) return { ok: false, error: "Asset not found." };
  } else {
    assetId = await db.transaction(async (tx) => {
      const prefix = ASSET_TYPES[values.assetName]!;
      const used = await tx.select({ code: hrAssets.code }).from(hrAssets).where(like(hrAssets.code, `${prefix}-%`));
      const [row] = await tx
        .insert(hrAssets)
        .values({ ...values, code: nextAssetCode(values.assetName, used.map((u) => u.code)), createdById: me.id })
        .returning({ id: hrAssets.id, seq: hrAssets.seq });
      // The serial number follows the table's own sequence, so it is never reused.
      await tx.update(hrAssets).set({ serialNo: `JMT-${String(row!.seq).padStart(5, "0")}` }).where(eq(hrAssets.id, row!.id));
      return row!.id;
    });
  }

  // The record is saved; a file that fails is reported without undoing it.
  const failed: string[] = [];
  for (const field of ["photo", "invoice"]) {
    const file = form.get(field);
    if (!(file instanceof File) || !file.size) continue;
    const old = (await listHrFiles("asset", assetId)).filter((f) => f.field === field);
    const saved = await saveHrFile({ ownerKind: "asset", ownerId: assetId, field, file, uploadedById: me.id });
    if (!saved.ok) failed.push(saved.error);
    else for (const f of old) await deleteHrFile(f.id, "asset", assetId);
  }
  refresh();
  return failed.length ? { ok: false, error: `Asset saved, but: ${failed.join(" ")}` } : { ok: true };
}

export async function deleteAsset(id: string): Promise<Result> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = Id.safeParse(id);
  if (!p.success) return { ok: false, error: "Asset not found." };
  for (const f of await listHrFiles("asset", p.data)) await deleteHrFile(f.id, "asset", p.data);
  await db.delete(hrAssets).where(eq(hrAssets.id, p.data));
  refresh();
  return { ok: true };
}

/** The only way a stored password leaves the server: an HR manager asks for this one. */
export async function revealAssetPassword(id: string): Promise<Result<{ password: string }>> {
  const me = await requireHrManager();
  const limited = rateLimitOrError(me.id, "write");
  if (limited) return limited;
  const p = Id.safeParse(id);
  if (!p.success) return { ok: false, error: "Asset not found." };
  const [row] = await db.select({ code: hrAssets.code, secret: hrAssets.passwordEncrypted }).from(hrAssets).where(eq(hrAssets.id, p.data)).limit(1);
  if (!row?.secret) return { ok: false, error: "No password is stored for this asset." };
  console.info(`[hr] asset password revealed: ${row.code} by ${me.id}`);
  try {
    return { ok: true, password: decryptSecret(row.secret) };
  } catch {
    return { ok: false, error: "The stored password cannot be read. Enter it again." };
  }
}
