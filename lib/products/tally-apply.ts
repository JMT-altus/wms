/**
 * The database half of a Tally import: read the snapshot, plan, and (when
 * confirmed) write everything in ONE transaction. Authorizes nothing — the
 * route and the script that call it do.
 */
import { createHash } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import {
  importBatches, productCategories, productSkus, products, productTallyRecords, tallyStockCategories,
} from "@/db/schema";
import type { db as AppDb } from "@/lib/db";
import { planImport, summarise, type ImportPlan, type ImportSummary, type Snapshot } from "./tally-plan";
import type { TallyWorkbook } from "./tally-parse";

type Db = typeof AppDb;
const CHUNK = 500;
const chunks = <T>(a: T[]) => Array.from({ length: Math.ceil(a.length / CHUNK) }, (_, i) => a.slice(i * CHUNK, (i + 1) * CHUNK));

export async function loadSnapshot(q: Db): Promise<Snapshot> {
  // One after another: inside a transaction there is a single connection.
  const categories = await q.select({ id: productCategories.id, name: productCategories.name, parentId: productCategories.parentId, tallyGuid: productCategories.tallyGuid }).from(productCategories);
  const stockCategories = await q.select({ id: tallyStockCategories.id, name: tallyStockCategories.name, parentId: tallyStockCategories.parentId, tallyGuid: tallyStockCategories.tallyGuid }).from(tallyStockCategories);
  const productRows = await q.select().from(products);
  const skus = await q.select({ id: productSkus.id, productId: productSkus.productId, skuCode: productSkus.skuCode, tallyItemName: productSkus.tallyItemName, uom: productSkus.uom, tallyGuid: productSkus.tallyGuid }).from(productSkus);
  const records = await q.select({ tallyGuid: productTallyRecords.tallyGuid, productId: productTallyRecords.productId, applied: productTallyRecords.applied }).from(productTallyRecords);
  return { categories, stockCategories, products: productRows, skus, records };
}

/** Identifies what a preview showed, so a confirm cannot apply something else. Ignores the new random ids. */
export function planFingerprint(wb: TallyWorkbook, plan: ImportPlan): string {
  const s = summarise(plan);
  const updates = plan.update.map((u) => [u.id, u.set, u.sku?.set ?? null]);
  return createHash("sha256")
    .update(JSON.stringify([wb.items.map((i) => i.raw), wb.groups, wb.categories, s, updates, plan.conflicts]))
    .digest("hex");
}

export async function previewImport(q: Db, wb: TallyWorkbook) {
  const plan = planImport(wb, await loadSnapshot(q));
  return { plan, summary: summarise(plan), fingerprint: planFingerprint(wb, plan) };
}

async function write(tx: Db, plan: ImportPlan, batchId: string, actorId: string | null) {
  const now = new Date();
  for (const [table, ops] of [[tallyStockCategories, plan.stockCategories], [productCategories, plan.categories]] as const) {
    // Parents come first in the list, so one insert at a time keeps every foreign key satisfied.
    for (const o of ops) {
      if (o.action === "create") {
        await tx.insert(table).values({ id: o.id, name: o.name, parentId: o.parentId, tallyGuid: o.guid, ...(table === productCategories && actorId ? { createdById: actorId } : {}) });
      } else if (o.action !== "unchanged") {
        await tx.update(table).set({ tallyGuid: o.guid, ...(o.action === "update" ? { name: o.name, parentId: o.parentId } : {}), updatedAt: now }).where(eq(table.id, o.id));
      }
    }
  }
  for (const part of chunks(plan.create)) {
    await tx.insert(products).values(part.map((p) => ({ ...p, createdById: actorId }) as typeof products.$inferInsert));
  }
  for (const u of plan.update) {
    if (Object.keys(u.set).length) await tx.update(products).set({ ...(u.set as Partial<typeof products.$inferInsert>), updatedAt: now }).where(eq(products.id, u.id));
    if (u.sku) await tx.update(productSkus).set({ ...u.sku.set, updatedAt: now }).where(eq(productSkus.id, u.sku.id));
  }
  for (const part of chunks(plan.newSkus)) await tx.insert(productSkus).values(part);
  for (const part of chunks(plan.records)) {
    await tx
      .insert(productTallyRecords)
      .values(part.map((r) => ({ ...r, batchId })))
      .onConflictDoUpdate({
        target: productTallyRecords.tallyGuid,
        set: { productId: sql`excluded.product_id`, raw: sql`excluded.raw`, applied: sql`excluded.applied`, batchId: sql`excluded.batch_id`, updatedAt: now },
      });
  }
}

export class StalePreviewError extends Error {
  constructor() {
    super("The Product Master changed since the preview. Preview the file again.");
  }
}

export async function applyImport(
  q: Db,
  wb: TallyWorkbook,
  opts: { actorId: string | null; fileName: string; expectFingerprint?: string },
): Promise<{ summary: ImportSummary; plan: ImportPlan; batchId: string }> {
  if (wb.errors.length) throw new Error(wb.errors.join(" "));
  const base = { source: "tally" as const, target: "products" as const, fileName: opts.fileName.slice(0, 200), rowCount: wb.items.length, createdById: opts.actorId };
  try {
    return await q.transaction(async (t) => {
      const tx = t as unknown as Db;
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('product_master_tally_import'))`);
      const plan = planImport(wb, await loadSnapshot(tx));
      if (opts.expectFingerprint && planFingerprint(wb, plan) !== opts.expectFingerprint) throw new StalePreviewError();
      const summary = summarise(plan);
      const [batch] = await tx
        .insert(importBatches)
        .values({
          ...base,
          status: "applied",
          importedCount: summary.created + summary.updated,
          skippedCount: summary.skipped + summary.conflicts + summary.rejected,
          summary: { ...summary, conflictList: plan.conflicts, rejectedList: plan.rejected, skippedList: plan.skipped, keptEditList: plan.keptEdits, warningList: plan.warnings.slice(0, 500) },
        })
        .returning({ id: importBatches.id });
      await write(tx, plan, batch!.id, opts.actorId);
      return { summary, plan, batchId: batch!.id };
    });
  } catch (err) {
    if (!(err instanceof StalePreviewError)) {
      // The transaction is gone; the failure itself is still worth a line in the history.
      await q.insert(importBatches).values({ ...base, status: "failed", importedCount: 0, skippedCount: 0, error: String((err as Error).message).slice(0, 500) }).catch(() => {});
    }
    throw err;
  }
}
