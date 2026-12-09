"use server";

import { revalidatePath } from "next/cache";
import { requireCollectionCapability } from "@/lib/auth/capability";
import { rateLimitOrError } from "@/lib/rate-limit";
import { loadCollectionParties } from "@/lib/collections/load";
import { collectionScopeFor } from "@/lib/collections/scope-server";
import { COLLECTION_DONE_NOT_READY, CompleteInput, DONE_MARK_RETIRED, MARKS_NOT_READY, MarksInput } from "@/lib/collections/marks";
import { isMissingTable } from "@/lib/queries/collection-master";
import { clearCompanyMark, setCompanyMark } from "@/lib/queries/collection-marks";
import { closeAsCollectionDone } from "@/lib/queries/collection-closures-write";

export type MarksResult = { ok: true; updated: number; skipped: number } | { ok: false; error: string };

/**
 * MARK AS PRIORITY for one or several companies, or the reverse of it, and
 * UNDO of an older COLLECTION DONE mark (`kind: "done", active: false`). One
 * action for the row menu and the bulk bar, so both follow the same rules:
 *
 *   - the capability is the mark's own — collection.priority.set for priority,
 *     collection.done.set (sensitive, explicit grant) for done — checked from
 *     the signed session before anything is read or written;
 *   - only companies inside the caller's scope (lib/collections/scope.ts) are
 *     touched; any other id is counted as skipped, never written;
 *   - a company already in the requested state is skipped (the database's
 *     one-active-mark rule), so a double click or two people at once can't
 *     create two episodes;
 *   - every change is a row with who and when (lib/queries/collection-marks.ts).
 *
 * Setting a NEW done mark is refused: Collection Done moves the company to
 * Collection Logs instead (completeCollection, below).
 */
export async function setCompanyMarks(raw: unknown): Promise<MarksResult> {
  const p = MarksInput.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Choose at least one company." };
  const { companyIds, kind, active } = p.data;

  const proof = await requireCollectionCapability(kind === "priority" ? "collection.priority.set" : "collection.done.set");
  if (kind === "done" && active) return { ok: false, error: DONE_MARK_RETIRED };
  const limited = rateLimitOrError(proof.employeeId, "write");
  if (limited) return limited;

  // The caller's scope decides which companies may be marked — a Sales Coordinator their own, a super-admin any.
  const scoped = await loadCollectionParties(await collectionScopeFor());
  const allowed = new Set(scoped.parties.map((c) => c.masterId).filter((id): id is string => !!id));

  let updated = 0;
  let skipped = 0;
  try {
    for (const id of new Set(companyIds)) {
      if (!allowed.has(id)) {
        skipped += 1;
        continue;
      }
      const outcome = active ? await setCompanyMark(proof, id, kind) : await clearCompanyMark(proof, id, kind);
      if (outcome === "set" || outcome === "cleared") updated += 1;
      else skipped += 1;
    }
  } catch (err) {
    if (isMissingTable(err)) return { ok: false, error: MARKS_NOT_READY };
    console.error("[collection-marks] could not save the mark");
    return { ok: false, error: "The change could not be saved. Please try again." };
  }
  if (updated > 0) revalidatePath("/collection/tracker");
  return { ok: true, updated, skipped };
}

/**
 * COLLECTION DONE (Collection Tracker) and PAYMENT DONE (Commitments) — one
 * action, one closure mechanism: each company moves to Collection Logs as an
 * open 'collection_done' closure episode recording who, when and where
 * (lib/queries/collection-closures-write.ts, the only closure writer). It
 * leaves the Tracker's list and is no longer a pending commitment; nothing is
 * deleted, and its comments, commitments, confirmations, escalations and
 * balances stay with it. A newly confirmed Bulk Upload that gives it a
 * non-zero Debit or Credit returns it to the Tracker.
 *
 *   - collection.done.set (sensitive, explicit grant) is checked from the
 *     signed session before anything is read or written — the same permission
 *     from either page, and for a direct request;
 *   - only companies inside the caller's scope are moved; any other id, and a
 *     company already in Collection Logs, is counted as skipped;
 *   - the database allows one open episode per company, so a double click or
 *     two people at once can't create two;
 *   - before migration 0144 nothing is written and the reason is reported.
 */
export async function completeCollection(raw: unknown): Promise<MarksResult> {
  const p = CompleteInput.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Choose at least one company." };
  const { companyIds, origin } = p.data;

  const proof = await requireCollectionCapability("collection.done.set");
  const limited = rateLimitOrError(proof.employeeId, "write");
  if (limited) return limited;

  const wanted = [...new Set(companyIds)];
  const scoped = await loadCollectionParties(await collectionScopeFor());
  const movable = new Set(scoped.parties.filter((c) => !!c.masterId && !c.inLogs).map((c) => c.masterId!));
  const targets = wanted.filter((id) => movable.has(id));
  if (targets.length === 0) return { ok: true, updated: 0, skipped: wanted.length };

  let moved: number;
  try {
    const res = await closeAsCollectionDone(proof, { companyIds: targets, origin });
    if (res.status !== "ok") return { ok: false, error: COLLECTION_DONE_NOT_READY };
    moved = res.closed.length;
  } catch (err) {
    if (isMissingTable(err)) return { ok: false, error: COLLECTION_DONE_NOT_READY };
    console.error("[collection-done] could not move the companies to Collection Logs");
    return { ok: false, error: "The change could not be saved. Please try again." };
  }
  if (moved > 0) {
    for (const path of ["/collection/tracker", "/collection/commitments", "/collection/logs", "/collection/dashboard"]) revalidatePath(path);
  }
  return { ok: true, updated: moved, skipped: wanted.length - moved };
}
