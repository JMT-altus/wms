/**
 * The Customer Master's duplicate flags, computed from the rows on screen.
 *
 *   Duplicate GSTIN     (red)    two or more customers with the same GSTIN —
 *                                spaces and case ignored, blanks never match.
 *   Possible duplicate  (amber)  two or more customers whose names match once
 *                                case, spaces, punctuation, bracketed text, a
 *                                leading or trailing "XXX" and the Pvt / Ltd
 *                                company form are ignored (possibleDuplicateKey).
 *
 * Computed from the current data every time, never stored: correct a GSTIN or
 * a name and the badge goes with it. The only thing stored is a person's
 * "Not a duplicate" (customer_duplicate_reviews, migration 0145). It covers
 * the customers it was made for: when another customer joins the group, the
 * group is flagged again. Nothing here merges or deletes anything.
 *
 * Pure: no database, safe in the browser and on the server.
 */
import { gstinKey, possibleDuplicateKey } from "./customer-keys";

export type DuplicateKind = "gstin" | "name";

/** An open "Not a duplicate" — one not undone. */
export interface DuplicateReview {
  id: string;
  kind: DuplicateKind;
  groupKey: string;
  memberIds: string[];
  markedByName: string | null;
  /** ISO timestamp. */
  markedAt: string;
}

export interface DuplicateGroup {
  kind: DuplicateKind;
  key: string;
  /** In the order the rows came in. */
  memberIds: string[];
  /** The "Not a duplicate" that covers every member now, or null: flagged. */
  review: DuplicateReview | null;
}

export interface DuplicateFlags {
  gstin: DuplicateGroup | null;
  name: DuplicateGroup | null;
}

export interface DuplicateScan {
  groups: DuplicateGroup[];
  byId: Map<string, DuplicateFlags>;
}

/** Longest group key the reviews table takes (its CHECK constraint). */
export const MAX_GROUP_KEY = 400;

export function duplicateKey(kind: DuplicateKind, row: { name: string; gstin: string | null }): string | null {
  return kind === "gstin" ? gstinKey(row.gstin) : possibleDuplicateKey(row.name);
}

/** The latest open review of this kind and key that covers every member. */
export function coveringReview(
  kind: DuplicateKind,
  key: string,
  memberIds: readonly string[],
  reviews: readonly DuplicateReview[],
): DuplicateReview | null {
  let best: DuplicateReview | null = null;
  for (const r of reviews) {
    if (r.kind !== kind || r.groupKey !== key) continue;
    const covered = new Set(r.memberIds);
    if (!memberIds.every((id) => covered.has(id))) continue;
    if (!best || r.markedAt > best.markedAt) best = r;
  }
  return best;
}

export function findDuplicateGroups(
  rows: readonly { id: string; name: string; gstin: string | null }[],
  reviews: readonly DuplicateReview[] = [],
  /** How a row's key of each kind is read. The Vendor Master passes its own; omitted, the Customer Master's. */
  keyOf: (kind: DuplicateKind, row: { name: string; gstin: string | null }) => string | null = duplicateKey,
): DuplicateScan {
  const buckets: Record<DuplicateKind, Map<string, string[]>> = { gstin: new Map(), name: new Map() };
  for (const row of rows) {
    for (const kind of ["gstin", "name"] as const) {
      const key = keyOf(kind, row);
      if (!key) continue;
      const ids = buckets[kind].get(key);
      if (ids) ids.push(row.id);
      else buckets[kind].set(key, [row.id]);
    }
  }

  const groups: DuplicateGroup[] = [];
  const byId = new Map<string, DuplicateFlags>();
  for (const kind of ["gstin", "name"] as const) {
    for (const [key, memberIds] of buckets[kind]) {
      if (memberIds.length < 2) continue;
      const group: DuplicateGroup = { kind, key, memberIds, review: coveringReview(kind, key, memberIds, reviews) };
      groups.push(group);
      for (const id of memberIds) {
        const flags = byId.get(id) ?? { gstin: null, name: null };
        flags[kind] = group;
        byId.set(id, flags);
      }
    }
  }
  return { groups, byId };
}

/** Whether a customer carries a live (not dismissed) flag of this kind. */
export function isFlagged(flags: DuplicateFlags | undefined, kind?: DuplicateKind): boolean {
  if (!flags) return false;
  const live = (g: DuplicateGroup | null) => Boolean(g && !g.review);
  return kind ? live(flags[kind]) : live(flags.gstin) || live(flags.name);
}
