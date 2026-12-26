/**
 * One batch of a Vendor Master bulk import, on the server. The browser's preview is never trusted: every row is cleaned
 * again here and matched again against the vendors saved now, under a lock, so two imports running at once — or the
 * same file imported twice — never create one vendor twice.
 *
 *   - A row whose Tally ID, else name (ignoring case, spaces and punctuation), matches a saved vendor is that vendor:
 *     skipped, or ("fill") given only the values it has no value for. Never overwritten.
 *   - A row matching a vendor this same import created (in this batch or an earlier one) repeats an earlier row: left
 *     alone.
 *   - Each row is saved on its own (a savepoint), so one row that fails does not lose the others.
 */
import { eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { vendorImportBatches } from "@/db/schema";
import { vendorMasterFull } from "./vendor-0146-probe";
import { cleanVendorCells } from "./vendor-clean";
import type { OutgoingVendorRow, VendorRowOutcome } from "./vendor-import-plan";
import { tallyIdKey, vendorNameKey } from "./vendor-keys";
import { fillVendorBlanks, insertVendor } from "./vendor-store";

export interface VendorImportBatchInput {
  batchId: string;
  mode: "skip" | "fill";
  rows: readonly OutgoingVendorRow[];
  actorId: string;
  gstTypes: readonly string[];
}

export async function runVendorImportBatch(input: VendorImportBatchInput): Promise<VendorRowOutcome[]> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('vendor_import'))`);

    const saved = await tx
      .select({ id: vendorMasterFull.id, name: vendorMasterFull.name, code: vendorMasterFull.code, tallyGuid: vendorMasterFull.tallyGuid, batch: vendorMasterFull.vendorImportBatchId })
      .from(vendorMasterFull);
    type Saved = (typeof saved)[number];
    const byTally = new Map<string, Saved>();
    const byName = new Map<string, Saved>();
    for (const s of saved) {
      const tk = tallyIdKey(s.tallyGuid);
      if (tk) byTally.set(tk, s);
      byName.set(vendorNameKey(s.name), s);
    }

    const out: VendorRowOutcome[] = [];
    let created = 0;
    let filled = 0;
    let skipped = 0;
    for (const row of input.rows) {
      const cleaned = cleanVendorCells(row.cells, { gstTypes: input.gstTypes });
      const name = typeof cleaned.values.name === "string" ? cleaned.values.name : "";
      if (cleaned.blocked) {
        out.push({ rowNo: row.rowNo, name, outcome: "blocked", vendorId: null, code: null, detail: cleaned.blocked });
        continue;
      }
      const tk = tallyIdKey(typeof cleaned.values.tallyGuid === "string" ? cleaned.values.tallyGuid : null);
      const match = (tk ? byTally.get(tk) : undefined) ?? byName.get(vendorNameKey(name));
      try {
        if (match && match.batch === input.batchId) {
          out.push({ rowNo: row.rowNo, name, outcome: "repeat", vendorId: match.id, code: match.code, detail: "An earlier row of this file is the same vendor." });
          skipped++;
          continue;
        }
        if (match) {
          if (input.mode === "skip") {
            out.push({ rowNo: row.rowNo, name, outcome: "skipped", vendorId: match.id, code: match.code, detail: `Already saved as ${match.name}${match.code ? ` (${match.code})` : ""}.` });
            skipped++;
            continue;
          }
          const labels = await tx.transaction((sp) => fillVendorBlanks(sp, match.id, cleaned, { actorId: input.actorId, source: "import" }));
          if (labels.length === 0) {
            out.push({ rowNo: row.rowNo, name, outcome: "skipped", vendorId: match.id, code: match.code, detail: `Already saved as ${match.name}; it has no blank field this row could fill.` });
            skipped++;
          } else {
            out.push({ rowNo: row.rowNo, name, outcome: "filled", vendorId: match.id, code: match.code, detail: `Filled: ${labels.join(", ")}.` });
            filled++;
          }
          continue;
        }
        const made = await tx.transaction((sp) => insertVendor(sp, cleaned, { actorId: input.actorId, source: "import", vendorImportBatchId: input.batchId }));
        if (!made) {
          out.push({ rowNo: row.rowNo, name, outcome: "skipped", vendorId: null, code: null, detail: "A vendor with this name was saved a moment ago." });
          skipped++;
          continue;
        }
        const entry: Saved = { id: made.id, name: made.name, code: made.code, tallyGuid: tk, batch: input.batchId };
        if (tk) byTally.set(tk, entry);
        byName.set(vendorNameKey(made.name), entry);
        out.push({ rowNo: row.rowNo, name, outcome: "created", vendorId: made.id, code: made.code, detail: `Saved as ${made.code}.` });
        created++;
      } catch (err) {
        const e = err as { code?: string; cause?: { code?: string }; message?: string };
        const dup = e?.code === "23505" || e?.cause?.code === "23505";
        out.push({ rowNo: row.rowNo, name, outcome: "failed", vendorId: null, code: null, detail: dup ? "Another vendor already has this Tally ID." : `Could not save: ${e?.message ?? String(err)}` });
      }
    }

    await tx
      .update(vendorImportBatches)
      .set({
        createdRows: sql`${vendorImportBatches.createdRows} + ${created}`,
        filledRows: sql`${vendorImportBatches.filledRows} + ${filled}`,
        skippedRows: sql`${vendorImportBatches.skippedRows} + ${skipped}`,
      })
      .where(eq(vendorImportBatches.id, input.batchId));
    return out;
  });
}

