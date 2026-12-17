import type { CollectionParty } from "@/lib/collections/source";
import { STATE_RANK, markStateOf, type CompanyMarks, type MarkState } from "@/lib/collections/marks";

/**
 * Pure helpers for the Collection screens. No database, no clock, and no
 * accounting rule: nothing here works out an outstanding balance or decides who
 * collects from whom — those arrive on each party from the source.
 */

export interface FollowUpEntry {
  id: string;
  partyName: string;
  /** YYYY-MM-DD, or null for a note-only entry. */
  nextFollowupDate: string | null;
  note: string | null;
  /** The author's employee id, from the server session at save time; null = not on record (e.g. the employee was removed). */
  createdById: string | null;
  createdByName: string | null;
  /** Set by the database clock when the follow-up was saved. */
  createdAt: Date;
  /**
   * The author currently holds collection.escalation.review (the escalation
   * reviewer). Resolved on the server from the permission matrix — never named
   * in code. Their comments are highlighted for every viewer.
   */
  authorIsReviewer?: boolean;
  /** Set when this comment is a reviewer's answer to an escalation (Escalations → Add Comment): the escalation it answers. */
  reviewerEscalationId?: string | null;
  /** The latest edit of the note, if any (from the employee_events audit trail). */
  editedAt?: Date | null;
  editedByName?: string | null;
}

/** One key for a party's name, so "ABC Traders " and "abc traders" are the same party. */
export const partyKey = (name: string): string => name.trim().toLowerCase();

export interface PartyRow extends CollectionParty {
  /** The next follow-up date from the party's latest entry that has one. */
  nextFollowupDate: string | null;
  /** Most recent first. */
  history: FollowUpEntry[];
  /** Current Collection Amount Confirmation (newest Yes/No answer); null = not set. Visible to all Tracker users. */
  confirmation?: { value: "yes" | "no"; recordedAt: Date; recordedByName: string | null } | null;
  /** Current confirmed amount (newest entry, "x.yy" rupees); null = not entered. Visible to all Tracker users; set with collection.confirmation.set. */
  confirmedAmount?: { amount: string; recordedAt: Date; recordedByName: string | null } | null;
  /** The open escalation awaiting review, if any (who and when — no commitment data). */
  openEscalation?: { escalatedAt: Date; escalatedByName: string | null } | null;
  /**
   * The current commitment (newest recorded amount and committed date), shown in the Collection Amount
   * Confirmation column. Present ONLY for holders of collection.commitments.view: the page never sends it to
   * anyone else. null = none recorded; undefined = not allowed to see.
   */
  commitment?: { amount: string; committedDate: string; recordedAt: Date; recordedByName: string | null } | null;
  /**
   * The company's active MARK AS PRIORITY / COLLECTION DONE marks (migration
   * 0125), read on the server. null / absent = none: an ordinary pending row.
   */
  marks?: CompanyMarks | null;
}

/**
 * Saved follow-ups grouped by party (partyKey), each list most recent first.
 * The one matching rule for "which company a comment belongs to" — the Tracker
 * and the commitments page both use it, so they can never disagree.
 */
export function followUpsByParty(followUps: FollowUpEntry[]): Map<string, FollowUpEntry[]> {
  const byParty = new Map<string, FollowUpEntry[]>();
  for (const f of followUps) {
    const k = partyKey(f.partyName);
    const list = byParty.get(k);
    if (list) list.push(f);
    else byParty.set(k, [f]);
  }
  for (const list of byParty.values()) list.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  return byParty;
}

/** A party's comments as the Tracker shows them: entries that carry a note, most recent first. */
export const commentsOf = (history: FollowUpEntry[]): FollowUpEntry[] => history.filter((h) => h.note);

/**
 * How many comments the Tracker's Comments column shows before "See all
 * comments": the single latest one. The complete history (already loaded with
 * the row) opens from the button.
 */
export const TRACKER_COMMENT_LIMIT = 1;

/**
 * A party's complete comment history for display: entries that carry a note,
 * each id once, newest first by when the comment was SAVED (`createdAt`, the
 * database clock) — never by its next follow-up date. Ties keep their order.
 */
export function commentHistory<T extends Pick<FollowUpEntry, "id" | "note" | "createdAt">>(history: T[]): T[] {
  const seen = new Set<string>();
  const unique = history.filter((h) => h.note && !seen.has(h.id) && seen.add(h.id));
  return unique.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}

/**
 * The parties the Tracker lists: every party the loader returned for the caller's
 * scope EXCEPT those in Collection Logs (`inLogs`: a confirmed upload gave the
 * company ₹0 Debit and ₹0 Credit, and none since has given it a balance). The
 * flag is read as the loader set it; nothing is re-derived from the Debit /
 * Credit figures here, so a company that was never moved to Collection Logs
 * stays listed even when its Debit and Credit are blank.
 *
 * The Tracker page and the Dashboard page both build their rows from this one
 * function, so the Dashboard's party counts are the Tracker's by construction.
 */
export const trackerParties = <T extends Pick<CollectionParty, "inLogs">>(parties: readonly T[]): T[] => parties.filter((p) => !p.inLogs);

/** Join the source's parties with their saved follow-ups. */
export function buildRows(parties: CollectionParty[], followUps: FollowUpEntry[]): PartyRow[] {
  const byParty = followUpsByParty(followUps);
  return parties.map((p) => {
    const history = [...(byParty.get(partyKey(p.partyName)) ?? [])];
    return {
      ...p,
      history,
      nextFollowupDate: history.find((h) => h.nextFollowupDate)?.nextFollowupDate ?? null,
    };
  });
}

/** Filter value for "no collection person assigned". */
export const UNASSIGNED_PERSON = "__unassigned__";
/** How companies with no collection person are labelled in lists, filters and summaries. */
export const UNASSIGNED_LABEL = "Unassigned";

/**
 * The collection person shown for a row: the one the loader set from the
 * Collection Master, else the coordinator label (rows built elsewhere).
 */
export const personOf = (r: CollectionParty): string | null => r.collectionPerson ?? r.coordinatorLabel ?? null;

export interface TrackerFilters {
  query: string;
  collectionPerson: string; // "" = all, UNASSIGNED_PERSON = none assigned
  /** "" = all, "none" = no follow-up date set, "due" = date today or earlier. */
  followUp: "" | "none" | "due";
  /** "" = all; else only companies in that group (markStateOf — done beats priority). */
  status?: "" | MarkState;
}

export function filterRows(rows: PartyRow[], f: TrackerFilters, todayIso: string): PartyRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter((r) => {
    if (f.status && markStateOf(r.marks) !== f.status) return false;
    if (q) {
      const hay = [r.partyName, personOf(r) ?? "", ...r.history.map((h) => h.note ?? "")]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (f.collectionPerson === UNASSIGNED_PERSON ? personOf(r) !== null : f.collectionPerson && personOf(r) !== f.collectionPerson) return false;
    if (f.followUp === "none" && r.nextFollowupDate) return false;
    if (f.followUp === "due" && !(r.nextFollowupDate && r.nextFollowupDate <= todayIso)) return false;
    return true;
  });
}

export type SortKey = "party" | "debit" | "credit" | "person" | "next";

/** A follow-up dated before today was missed. Today's is still due, and a done company needs none. */
export function isFollowUpMissed(r: PartyRow, todayIso: string): boolean {
  return markStateOf(r.marks) !== "done" && !!r.nextFollowupDate && r.nextFollowupDate < todayIso;
}

/**
 * Groups first — priority companies on top, then missed follow-ups, the other
 * pending ones, and collection-done at the bottom (markStateOf: done beats
 * priority) — and the chosen column within each group, in either direction.
 * Ordinary sorting can therefore never push a priority or missed row down a
 * group, or lift a done row. Without `todayIso` there is no missed group.
 * Nulls sort last in both directions, so a blank never leads its group.
 */
export function sortRows(rows: PartyRow[], key: SortKey, dir: "asc" | "desc", todayIso?: string): PartyRow[] {
  const sign = dir === "asc" ? 1 : -1;
  const val = (r: PartyRow): string | number | null =>
    key === "party"
      ? r.partyName.toLowerCase()
      : key === "debit"
        ? r.debit
        : key === "credit"
          ? r.credit
          : key === "person"
            ? (personOf(r)?.toLowerCase() ?? null)
            : r.nextFollowupDate;
  // A missed follow-up lifts a pending company half a step: under priority, over the rest.
  const rank = (r: PartyRow) => {
    const state = markStateOf(r.marks);
    return STATE_RANK[state] - (state === "pending" && todayIso && isFollowUpMissed(r, todayIso) ? 0.5 : 0);
  };
  return [...rows].sort((a, b) => {
    const group = rank(a) - rank(b);
    if (group !== 0) return group;
    const x = val(a);
    const y = val(b);
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    return x < y ? -sign : x > y ? sign : 0;
  });
}

/**
 * Ranking by the outstanding figure the SOURCE supplied. Parties with no figure
 * are left out rather than ranked as zero.
 */
export function topByOutstanding(parties: CollectionParty[], n: number): CollectionParty[] {
  return parties
    .filter((p): p is CollectionParty & { outstanding: number } => p.outstanding !== null)
    .sort((a, b) => b.outstanding - a.outstanding)
    .slice(0, n);
}

/**
 * Group key for a party: its collection person (the same `personOf` the Tracker
 * uses), or UNASSIGNED_PERSON. A separate key, so a coordinator literally named
 * "Unassigned" can never be merged with the unassigned companies.
 */
const groupOf = (p: CollectionParty): string => personOf(p) ?? UNASSIGNED_PERSON;
const labelOf = (key: string): string => (key === UNASSIGNED_PERSON ? UNASSIGNED_LABEL : key);
/** Totals first, then name; Unassigned after named people on a tie. */
const byTotalThenName = <T extends { person: string; unassigned?: true }>(t: (x: T) => number) => (a: T, b: T) =>
  t(b) - t(a) || Number(!!a.unassigned) - Number(!!b.unassigned) || a.person.localeCompare(b.person);

/**
 * One row per collection person: how many parties they hold and the outstanding
 * the source supplied for them (null if it supplied none). Same figures as
 * everywhere else — nothing recalculated. Companies with no collection person
 * form one "Unassigned" row (marked `unassigned: true`), so every party is
 * counted exactly once and the rows add up to the whole list.
 */
export function personSummary(
  parties: CollectionParty[],
): { person: string; parties: number; total: number | null; unassigned?: true }[] {
  const m = new Map<string, { parties: number; total: number | null }>();
  for (const p of parties) {
    const k = groupOf(p);
    const cur = m.get(k) ?? { parties: 0, total: null };
    cur.parties += 1;
    if (p.outstanding !== null) cur.total = (cur.total ?? 0) + p.outstanding;
    m.set(k, cur);
  }
  return [...m.entries()]
    .map(([k, v]) => ({ person: labelOf(k), ...v, ...(k === UNASSIGNED_PERSON ? { unassigned: true as const } : {}) }))
    .sort(byTotalThenName((x) => x.total ?? -1));
}

/**
 * Outstanding per collection person, from the same supplied figures; companies
 * with no collection person are one "Unassigned" entry, counted once.
 */
export function outstandingByPerson(parties: CollectionParty[]): { person: string; total: number; unassigned?: true }[] {
  const m = new Map<string, number>();
  for (const p of parties) {
    if (p.outstanding === null) continue;
    const k = groupOf(p);
    m.set(k, (m.get(k) ?? 0) + p.outstanding);
  }
  return [...m.entries()]
    .map(([k, total]) => ({ person: labelOf(k), total, ...(k === UNASSIGNED_PERSON ? { unassigned: true as const } : {}) }))
    .sort(byTotalThenName((x) => x.total));
}
