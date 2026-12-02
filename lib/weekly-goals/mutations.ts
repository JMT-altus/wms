import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db";
import { weeklyGoals } from "@/db/schema";
import { mondayOf, nextWeekStart } from "@/lib/weekly-goals/week";
import {
  CreateWeeklyGoalSchema,
  type CreateWeeklyGoalInput,
  EditWeeklyGoalSchema,
  type EditWeeklyGoalInput,
  SetPctDoneSchema,
  type SetPctDoneInput,
  CarryOverSchema,
  type CarryOverInput,
  DeleteWeeklyGoalSchema,
} from "@/lib/validators/weekly-goal";

/**
 * Weekly Goals writes, independent of how the person signed in.
 *
 * These are the rules the web's server actions (app/(app)/weekly-goals/actions.ts)
 * have always applied, moved here unchanged so the JMT mobile endpoints run the
 * very same code: owners and admins may write a goal, a non-admin only ever
 * files goals against themselves, weeks snap to their Monday, Sr. No. continues
 * per person and week. Each caller supplies the signed-in person (`me`) and,
 * through `afterWrite`, its own page revalidation, which runs at exactly the
 * point the web actions always ran theirs. Rate limiting stays with the callers.
 */

export type GoalWriter = { id: string; isAdmin: boolean };

type ActionOk<T> = T extends undefined ? { ok: true } : { ok: true } & T;
export type GoalWriteResult<T = undefined> = ActionOk<T> | { ok: false; error: string };

type Hooks = { afterWrite?: () => void };

/** Next Sr. No. for an (employee, week) — max(position)+1, 1-based. */
export async function nextPosition(employeeId: string, weekStart: string): Promise<number> {
  const [row] = await db
    .select({ max: sql<number>`coalesce(max(${weeklyGoals.position}), 0)::int` })
    .from(weeklyGoals)
    .where(
      and(eq(weeklyGoals.employeeId, employeeId), eq(weeklyGoals.weekStart, weekStart)),
    );
  return (row?.max ?? 0) + 1;
}

/**
 * Fetch a goal + decide whether the signed-in user may write it.
 * Owners (the goal's employee) and admins may edit; nobody else.
 */
type LoadResult =
  | { ok: false; error: string }
  | { ok: true; row: typeof weeklyGoals.$inferSelect };

export async function loadWritableGoal(id: string, me: GoalWriter): Promise<LoadResult> {
  const [row] = await db.select().from(weeklyGoals).where(eq(weeklyGoals.id, id)).limit(1);
  if (!row) return { ok: false, error: "Goal not found" };
  if (!me.isAdmin && row.employeeId !== me.id) {
    return { ok: false, error: "You can only edit your own weekly goals" };
  }
  return { ok: true, row };
}

/**
 * Create one weekly-goal row. Non-admins can only file goals against
 * themselves; admins can file against anyone. The week is snapped to its
 * Monday defensively.
 */
export async function createWeeklyGoalAs(
  me: GoalWriter,
  input: CreateWeeklyGoalInput,
  hooks: Hooks = {},
): Promise<GoalWriteResult<{ id: string }>> {
  const parsed = CreateWeeklyGoalSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const data = parsed.data;

  // Owner enforcement: a non-admin may only target their own row.
  const employeeId = me.isAdmin ? data.employeeId : me.id;
  const weekStart = mondayOf(data.weekStart);

  try {
    const position = await nextPosition(employeeId, weekStart);
    const [row] = await db
      .insert(weeklyGoals)
      .values({
        employeeId,
        weekStart,
        position,
        client: data.client,
        subject: data.subject,
        priority: data.priority,
        incentive: data.incentive,
        kpi: data.kpi,
        targetDone: data.targetDone,
        explanation: data.explanation,
        linkUrl: data.linkUrl,
        createdById: me.id,
        updatedById: me.id,
      })
      .returning({ id: weeklyGoals.id });
    if (!row) return { ok: false, error: "Insert returned no row" };
    hooks.afterWrite?.();
    return { ok: true, id: row.id };
  } catch (err) {
    return { ok: false, error: `DB: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/** Edit a goal's content fields (client/subject/priority/flags/notes). */
export async function editWeeklyGoalAs(
  me: GoalWriter,
  input: EditWeeklyGoalInput,
  hooks: Hooks = {},
): Promise<GoalWriteResult> {
  const parsed = EditWeeklyGoalSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const { id, ...fields } = parsed.data;

  const loaded = await loadWritableGoal(id, me);
  if (!loaded.ok) return loaded;

  // Only write the keys actually provided so a partial edit doesn't clobber.
  const patch: Record<string, unknown> = { updatedById: me.id, updatedAt: new Date() };
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined) patch[k] = v;
  }

  try {
    await db.update(weeklyGoals).set(patch).where(eq(weeklyGoals.id, id));
    hooks.afterWrite?.();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `DB: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/**
 * Set "% Done (Actual)". Owner enters it; admin can overwrite. We snapshot
 * who moved it + when so the dashboard can show provenance.
 */
export async function setWeeklyGoalPctAs(
  me: GoalWriter,
  input: SetPctDoneInput,
  hooks: Hooks = {},
): Promise<GoalWriteResult> {
  const parsed = SetPctDoneSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid percentage" };
  }
  const loaded = await loadWritableGoal(parsed.data.id, me);
  if (!loaded.ok) return loaded;

  try {
    await db
      .update(weeklyGoals)
      .set({
        pctDone: parsed.data.pctDone,
        pctUpdatedById: me.id,
        pctUpdatedAt: new Date(),
        updatedById: me.id,
        updatedAt: new Date(),
      })
      .where(eq(weeklyGoals.id, parsed.data.id));
    hooks.afterWrite?.();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `DB: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/**
 * Carry a goal forward into a later week WITHOUT touching the original — used
 * when a priority wasn't finished, was only partly done, or simply repeats.
 * Writes a fresh row in the target week linked back via `carriedFromId`.
 */
export async function carryOverWeeklyGoalAs(
  me: GoalWriter,
  input: CarryOverInput,
  hooks: Hooks = {},
): Promise<GoalWriteResult<{ id: string }>> {
  const parsed = CarryOverSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid input" };
  }
  const loaded = await loadWritableGoal(parsed.data.id, me);
  if (!loaded.ok) return loaded;
  const src = loaded.row;

  const toWeek = parsed.data.toWeekStart
    ? mondayOf(parsed.data.toWeekStart)
    : nextWeekStart(src.weekStart);

  try {
    const position = await nextPosition(src.employeeId, toWeek);
    const [row] = await db
      .insert(weeklyGoals)
      .values({
        employeeId: src.employeeId,
        weekStart: toWeek,
        position,
        client: src.client,
        subject: src.subject,
        priority: src.priority,
        incentive: src.incentive,
        kpi: src.kpi,
        targetDone: src.targetDone,
        explanation: src.explanation,
        linkUrl: src.linkUrl,
        pctDone: parsed.data.keepProgress ? src.pctDone : 0,
        carriedFromId: src.id,
        createdById: me.id,
        updatedById: me.id,
      })
      .returning({ id: weeklyGoals.id });
    if (!row) return { ok: false, error: "Insert returned no row" };
    hooks.afterWrite?.();
    return { ok: true, id: row.id };
  } catch (err) {
    return { ok: false, error: `DB: ${err instanceof Error ? err.message : String(err)}` };
  }
}

export async function deleteWeeklyGoalAs(
  me: GoalWriter,
  input: { id: string },
  hooks: Hooks = {},
): Promise<GoalWriteResult> {
  const parsed = DeleteWeeklyGoalSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid id" };

  const loaded = await loadWritableGoal(parsed.data.id, me);
  if (!loaded.ok) return loaded;

  try {
    await db.delete(weeklyGoals).where(eq(weeklyGoals.id, parsed.data.id));
    hooks.afterWrite?.();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: `DB: ${err instanceof Error ? err.message : String(err)}` };
  }
}

/**
 * Admin sets the incentive flag + amount on a weekly goal. The caller has
 * already confirmed the person is an admin (the web action through
 * requireAdmin); this refuses anyone else as well, as a second line.
 * `afterWrite` runs after a successful update, where the web action has
 * always revalidated.
 */
export async function setWeeklyGoalIncentiveAs(
  me: GoalWriter,
  input: { id: string; incentive: boolean; amount: number },
  hooks: Hooks = {},
): Promise<GoalWriteResult> {
  if (!me.isAdmin) return { ok: false, error: "Only an admin can set a weekly-goal incentive." };
  if (!/^[0-9a-f-]{36}$/i.test(input.id)) return { ok: false, error: "Invalid id" };
  const amount = Math.max(0, Math.min(10_000_000, Math.round(Number(input.amount) || 0)));

  const [goal] = await db.select().from(weeklyGoals).where(eq(weeklyGoals.id, input.id)).limit(1);
  if (!goal) return { ok: false, error: "Goal not found" };

  // Weekly-goal incentive is now goal metadata only. The Sales-BH Incentive
  // Tracker (lib/incentives/) computes payouts from commercial + activity data,
  // not from weekly goals, so we no longer write to the incentive ledger here.
  try {
    await db.update(weeklyGoals)
      .set({ incentive: input.incentive, incentiveAmount: input.incentive ? amount : 0, updatedById: me.id, updatedAt: new Date() })
      .where(eq(weeklyGoals.id, input.id));
  } catch (err) {
    return { ok: false, error: `DB: ${err instanceof Error ? err.message : String(err)}` };
  }

  hooks.afterWrite?.();
  return { ok: true };
}
