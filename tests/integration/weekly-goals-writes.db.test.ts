import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// REAL-POSTGRES tests for Weekly Goals writes, on an in-memory PGlite database built
// from db/schema.ts (see ./_pglite.ts). Nothing here can reach a shared or production
// database: DATABASE_URL is forced to an unresolvable address before anything loads,
// and @/lib/db is replaced by the in-memory instance.
//
// Part 1 pins down what the WEB server actions do today (app/(app)/weekly-goals/actions.ts):
// who may write what, Monday snapping, Sr. No. numbering, partial edits, % done, carry-over,
// delete, the admin-only incentive amount, validation messages and when pages are revalidated.
// The phone's endpoints run the same shared code, and part 2 checks them over HTTP.
const h = vi.hoisted(() => {
  process.env.DATABASE_URL = "postgres://nobody:nothing@db.invalid:1/never";
  return {
    db: null as unknown,
    me: null as null | { id: string; name: string; isAdmin: boolean },
    limited: null as null | { ok: false; error: string },
    revalidatePath: [] as string[],
    updateTag: [] as string[],
  };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: (p: string) => h.revalidatePath.push(p),
  revalidateTag: vi.fn(),
  updateTag: (t: string) => h.updateTag.push(t),
}));
vi.mock("@/lib/db", async () => {
  const schema = await import("@/db/schema");
  return {
    ...schema,
    get db() {
      if (!h.db) throw new Error("test database not ready");
      return h.db;
    },
  };
});
// The web path's signed-in person.
vi.mock("@/lib/auth/current", () => ({
  requireUser: async () => {
    if (!h.me) throw new Error("Unauthorized");
    return h.me;
  },
  requireAdmin: async () => {
    if (!h.me) throw new Error("Unauthorized");
    if (!h.me.isAdmin) throw new Error("Forbidden");
    return h.me;
  },
  getCurrentEmployee: async () => h.me,
}));
vi.mock("@/lib/rate-limit", () => ({ rateLimitOrError: () => h.limited }));
// The phone path's person: the one its Firebase token verifies.
vi.mock("@/lib/auth/mobile", () => ({
  authenticateMobileRequest: async () => (h.me ? { ok: true, employee: h.me } : { ok: false, status: 401, error: "missing-token" }),
  MOBILE_CORS: {},
}));
// Option lists only (their own tables are not part of this test).
vi.mock("@/lib/queries/clients", () => ({ listActiveClientNames: async () => ["SYSCON", "HEM INDUSTRIES"] }));
vi.mock("@/lib/queries/subjects", () => ({ listActiveSubjectNames: async () => ["Billing", "Purchase"] }));

import { eq } from "drizzle-orm";
import * as schema from "@/db/schema";
import { createTestDb } from "./_pglite";

type Db = Awaited<ReturnType<typeof createTestDb>>["db"];
let db: Db;
let A: typeof import("@/app/(app)/weekly-goals/actions");

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ASHA = { id: ID(1), name: "Asha", isAdmin: false };
const BALA = { id: ID(2), name: "Bala", isAdmin: false };
const ADMIN = { id: ID(3), name: "Admin", isAdmin: true };
const MON = "2026-11-23"; // a Monday
const WED = "2026-11-25"; // the Wednesday of that week

beforeAll(async () => {
  ({ db } = await createTestDb({ employees: schema.employees, weeklyGoals: schema.weeklyGoals }));
  h.db = db;
  A = await import("@/app/(app)/weekly-goals/actions");
  for (const p of [ASHA, BALA, ADMIN]) {
    await db.insert(schema.employees).values({ id: p.id, name: p.name, email: `${p.name.toLowerCase()}@example.test`, role: "both", isAdmin: p.isAdmin, isActive: true });
  }
}, 120_000);

afterAll(() => {
  h.db = null;
});

beforeEach(async () => {
  await db.delete(schema.weeklyGoals);
  h.me = null;
  h.limited = null;
  h.revalidatePath.length = 0;
  h.updateTag.length = 0;
});

const goal = async (id: string) => (await db.select().from(schema.weeklyGoals).where(eq(schema.weeklyGoals.id, id)))[0];
const as = (who: typeof ASHA) => {
  h.me = who;
};
const revalidated = () => h.revalidatePath.join(",") === "/weekly-goals,/weekly-goals/dashboard" && h.updateTag.join(",") === "weekly-goals";
async function make(who: typeof ASHA, input: Record<string, unknown>) {
  as(who);
  const r = await A.createWeeklyGoal({ employeeId: who.id, weekStart: MON, ...input } as never);
  if (!r.ok) throw new Error(r.error);
  h.revalidatePath.length = 0;
  h.updateTag.length = 0;
  return r.id;
}

describe("web weekly-goal actions (the behaviour the shared code must keep)", () => {
  it("create: files against yourself (a non-admin cannot target someone else), snaps the week to Monday, numbers from 1, applies defaults", async () => {
    as(ASHA);
    const r = await A.createWeeklyGoal({ employeeId: BALA.id, weekStart: WED, client: "SYSCON", targetDone: "Close invoices" });
    expect(r.ok).toBe(true);
    const row = await goal((r as { id: string }).id);
    expect(row).toMatchObject({ employeeId: ASHA.id, weekStart: MON, position: 1, client: "SYSCON", subject: null, priority: "imp_not_urgent", incentive: false, kpi: false, targetDone: "Close invoices", pctDone: 0, createdById: ASHA.id, updatedById: ASHA.id });
    expect(revalidated()).toBe(true);
  });

  it("create: an admin files for anyone; numbering continues per person and week", async () => {
    await make(BALA, { client: "One" });
    as(ADMIN);
    const r = await A.createWeeklyGoal({ employeeId: BALA.id, weekStart: MON, subject: "Billing", priority: "imp_urgent", incentive: true, kpi: true, linkUrl: "https://example.test/proof" });
    const row = await goal((r as { id: string }).id);
    expect(row).toMatchObject({ employeeId: BALA.id, position: 2, priority: "imp_urgent", incentive: true, kpi: true, linkUrl: "https://example.test/proof", createdById: ADMIN.id });
  });

  it("create: the validator's messages, nothing written and nothing revalidated", async () => {
    as(ASHA);
    expect(await A.createWeeklyGoal({ employeeId: "nope", weekStart: MON })).toEqual({ ok: false, error: "Must be a UUID" });
    expect(await A.createWeeklyGoal({ employeeId: ASHA.id, weekStart: "23/11/2026" })).toEqual({ ok: false, error: "Must be a yyyy-mm-dd date" });
    expect(await A.createWeeklyGoal({ employeeId: ASHA.id, weekStart: MON, linkUrl: "not a link" })).toEqual({ ok: false, error: "Must be a valid URL" });
    expect(await db.select().from(schema.weeklyGoals)).toHaveLength(0);
    expect(h.revalidatePath).toEqual([]);
  });

  it("create: rate limiting answers before anything else", async () => {
    as(ASHA);
    h.limited = { ok: false, error: "Too many write requests. Try again in 5s." };
    expect(await A.createWeeklyGoal({ employeeId: ASHA.id, weekStart: MON, client: "X" })).toEqual(h.limited);
    expect(await db.select().from(schema.weeklyGoals)).toHaveLength(0);
  });

  it("edit: owner or admin only; only the keys sent change", async () => {
    const id = await make(ASHA, { client: "SYSCON", subject: "Purchase", targetDone: "T" });
    as(BALA);
    expect(await A.editWeeklyGoal({ id, client: "Hacked" })).toEqual({ ok: false, error: "You can only edit your own weekly goals" });
    as(ASHA);
    expect(await A.editWeeklyGoal({ id, subject: "Billing", kpi: true })).toEqual({ ok: true });
    expect(await goal(id)).toMatchObject({ client: "SYSCON", subject: "Billing", kpi: true, targetDone: "T", updatedById: ASHA.id });
    expect(revalidated()).toBe(true);
    as(ADMIN);
    expect(await A.editWeeklyGoal({ id, client: null, explanation: "Waiting on GRN" })).toEqual({ ok: true });
    expect(await goal(id)).toMatchObject({ client: null, explanation: "Waiting on GRN", updatedById: ADMIN.id });
    expect(await A.editWeeklyGoal({ id: ID(999), client: "x" })).toEqual({ ok: false, error: "Goal not found" });
    expect(await A.editWeeklyGoal({ id, linkUrl: "nope" })).toEqual({ ok: false, error: "Must be a valid URL" });
  });

  it("% done: 0–100 whole numbers, owner or admin, with who and when", async () => {
    const id = await make(ASHA, { client: "SYSCON" });
    as(ASHA);
    expect(await A.setWeeklyGoalPct({ id, pctDone: 60 })).toEqual({ ok: true });
    expect(await goal(id)).toMatchObject({ pctDone: 60, pctUpdatedById: ASHA.id });
    expect((await goal(id))!.pctUpdatedAt).toBeInstanceOf(Date);
    const bad = await A.setWeeklyGoalPct({ id, pctDone: 101 });
    expect(bad.ok).toBe(false);
    expect((await goal(id))!.pctDone).toBe(60);
    as(BALA);
    expect(await A.setWeeklyGoalPct({ id, pctDone: 100 })).toEqual({ ok: false, error: "You can only edit your own weekly goals" });
    as(ADMIN);
    expect(await A.setWeeklyGoalPct({ id, pctDone: 100 })).toEqual({ ok: true });
    expect(await goal(id)).toMatchObject({ pctDone: 100, pctUpdatedById: ADMIN.id });
  });

  it("carry over: a copy in the next week (or a chosen one), linked back, progress kept only when asked", async () => {
    const id = await make(ASHA, { client: "SYSCON", subject: "Purchase", priority: "imp_urgent", kpi: true, targetDone: "T", explanation: "E" });
    as(ASHA);
    await A.setWeeklyGoalPct({ id, pctDone: 40 });
    const c1 = await A.carryOverWeeklyGoal({ id, keepProgress: true });
    expect(c1.ok).toBe(true);
    expect(await goal((c1 as { id: string }).id)).toMatchObject({ employeeId: ASHA.id, weekStart: "2026-11-30", position: 1, client: "SYSCON", subject: "Purchase", priority: "imp_urgent", kpi: true, targetDone: "T", explanation: "E", pctDone: 40, carriedFromId: id });
    const c2 = await A.carryOverWeeklyGoal({ id, toWeekStart: "2026-12-10" });
    expect(await goal((c2 as { id: string }).id)).toMatchObject({ weekStart: "2026-12-07", pctDone: 0, carriedFromId: id });
    expect((await goal(id))!.pctDone).toBe(40); // the original is untouched
    as(BALA);
    expect(await A.carryOverWeeklyGoal({ id })).toEqual({ ok: false, error: "You can only edit your own weekly goals" });
  });

  it("delete: owner or admin only", async () => {
    const id = await make(ASHA, { client: "SYSCON" });
    as(BALA);
    expect(await A.deleteWeeklyGoal({ id })).toEqual({ ok: false, error: "You can only edit your own weekly goals" });
    expect(await goal(id)).toBeDefined();
    as(ASHA);
    expect(await A.deleteWeeklyGoal({ id: "nope" })).toEqual({ ok: false, error: "Invalid id" });
    expect(await A.deleteWeeklyGoal({ id })).toEqual({ ok: true });
    expect(await goal(id)).toBeUndefined();
    expect(revalidated()).toBe(true);
  });

  it("incentive amount: admin only, clamped to 0–1 crore, cleared when the incentive is off", async () => {
    const id = await make(ASHA, { client: "SYSCON" });
    as(ASHA);
    await expect(A.setWeeklyGoalIncentive({ id, incentive: true, amount: 500 })).rejects.toThrow("Forbidden");
    as(ADMIN);
    expect(await A.setWeeklyGoalIncentive({ id, incentive: true, amount: 1500.6 })).toEqual({ ok: true });
    expect(await goal(id)).toMatchObject({ incentive: true, incentiveAmount: 1501, updatedById: ADMIN.id });
    await A.setWeeklyGoalIncentive({ id, incentive: true, amount: 99_000_000 });
    expect((await goal(id))!.incentiveAmount).toBe(10_000_000);
    await A.setWeeklyGoalIncentive({ id, incentive: true, amount: -5 });
    expect((await goal(id))!.incentiveAmount).toBe(0);
    await A.setWeeklyGoalIncentive({ id, incentive: false, amount: 700 });
    expect(await goal(id)).toMatchObject({ incentive: false, incentiveAmount: 0 });
    expect(await A.setWeeklyGoalIncentive({ id: "bad", incentive: true, amount: 1 })).toEqual({ ok: false, error: "Invalid id" });
    expect(await A.setWeeklyGoalIncentive({ id: ID(999), incentive: true, amount: 1 })).toEqual({ ok: false, error: "Goal not found" });
  });
});

// ── Part 2: the phone endpoints, over HTTP, on the same database ─────────────
describe("mobile weekly-goal endpoints", () => {
  let listGET: typeof import("@/app/api/mobile/weekly-goals/route").GET;
  let createPOST: typeof import("@/app/api/mobile/weekly-goals/route").POST;
  let goalPOST: typeof import("@/app/api/mobile/weekly-goals/[id]/route").POST;
  beforeAll(async () => {
    ({ GET: listGET, POST: createPOST } = await import("@/app/api/mobile/weekly-goals/route"));
    ({ POST: goalPOST } = await import("@/app/api/mobile/weekly-goals/[id]/route"));
  });
  const get = async (q: string) => {
    const res = await listGET(new Request(`http://wms.test/api/mobile/weekly-goals${q}`));
    return { status: res.status, body: await res.json() };
  };
  const post = async (body: unknown) => {
    const res = await createPOST(new Request("http://wms.test/api/mobile/weekly-goals", { method: "POST", body: JSON.stringify(body) }));
    return { status: res.status, body: await res.json() };
  };
  const op = async (id: string, body: unknown) => {
    const res = await goalPOST(new Request(`http://wms.test/api/mobile/weekly-goals/${id}`, { method: "POST", body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
    return { status: res.status, body: await res.json() };
  };

  it("refuses an unsigned request before reading or writing", async () => {
    expect((await get("")).status).toBe(401);
    expect((await post({ employeeId: ASHA.id, weekStart: MON, client: "X" })).status).toBe(401);
    expect(await db.select().from(schema.weeklyGoals)).toHaveLength(0);
  });

  it("a non-admin always sees only their own goals, whatever ?emp= says, and gets no team list", async () => {
    await make(ASHA, { client: "Mine" });
    await make(BALA, { client: "Bala's" });
    as(ASHA);
    for (const q of [`?week=${MON}`, `?week=${MON}&emp=${BALA.id}`, `?week=${MON}&emp=all`]) {
      const { status, body } = await get(q);
      expect(status).toBe(200);
      expect(body.scope).toBe(ASHA.id);
      expect(body.rows.map((r: { client: string }) => r.client)).toEqual(["Mine"]);
      expect(body.employees).toEqual([]);
      expect(body.rows[0].canEdit).toBe(true);
    }
  });

  it("an admin defaults to the whole team, can pick one person, and sees that person's criteria", async () => {
    await make(ASHA, { client: "A1" });
    await make(ASHA, { client: "A2" });
    await make(BALA, { client: "B1" });
    await db.update(schema.employees).set({ performanceCriteria: "Client satisfaction, Timely delivery", kra: "Revenue" }).where(eq(schema.employees.id, BALA.id));
    as(ADMIN);
    const all = await get(`?week=${MON}`);
    expect(all.body.scope).toBe("all");
    expect(all.body.rows.map((r: { client: string }) => r.client)).toEqual(["A1", "A2", "B1"]); // by name, then Sr. No.
    expect(all.body.canAdd).toBe(false);
    expect(all.body.criteria).toBeNull();
    expect(all.body.employees.map((e: { name: string }) => e.name)).toEqual(["Admin", "Asha", "Bala"]);
    const one = await get(`?week=${MON}&emp=${BALA.id}`);
    expect(one.body.rows.map((r: { client: string }) => r.client)).toEqual(["B1"]);
    expect(one.body.canAdd).toBe(true);
    expect(one.body.criteria).toMatchObject({ name: "Bala", criteria: "Client satisfaction, Timely delivery", kra: "Revenue", isSomeoneElse: true });
  });

  it("weeks: any day snaps to its Monday (IST); prev/next/this week and the label come from the web's week maths", async () => {
    as(ASHA);
    const { body } = await get(`?week=${WED}`);
    expect(body.week).toMatchObject({ start: MON, end: "2026-11-29", prev: "2026-11-16", next: "2026-11-30", label: "23/11/26 – 29/11/26" });
    const sunday = await get("?week=2026-11-29");
    expect(sunday.body.week.start).toBe(MON);
    expect((await get("?week=2026-13-45")).status).toBe(400);
    expect((await get("?week=yesterday")).status).toBe(400);
    as(ADMIN);
    expect((await get("?emp=nope")).status).toBe(400);
  });

  it("add: the web's rules — your own goal unless admin, Monday snapping, the validator's messages", async () => {
    as(ASHA);
    const r = await post({ employeeId: BALA.id, weekStart: WED, client: "SYSCON", priority: "imp_urgent" });
    expect(r.status).toBe(200);
    expect(await goal(r.body.id)).toMatchObject({ employeeId: ASHA.id, weekStart: MON, position: 1, priority: "imp_urgent", createdById: ASHA.id });
    expect(h.revalidatePath).toEqual(["/weekly-goals", "/weekly-goals/dashboard"]);
    expect(await post({ employeeId: ASHA.id, weekStart: MON, linkUrl: "nope" })).toEqual({ status: 400, body: { error: "Must be a valid URL", message: "Must be a valid URL" } });
    expect((await post({ employeeId: ASHA.id, weekStart: "2026-13-45", client: "x" })).status).toBe(400);
    h.limited = { ok: false, error: "Too many write requests. Try again in 5s." };
    expect((await post({ employeeId: ASHA.id, weekStart: MON, client: "x" })).status).toBe(429);
    h.limited = null;
    as(ADMIN);
    const forBala = await post({ employeeId: BALA.id, weekStart: MON, client: "For Bala" });
    expect((await goal(forBala.body.id))!.employeeId).toBe(BALA.id);
  });

  it("change a goal: owner or admin only, each action as on the web", async () => {
    const id = await make(ASHA, { client: "SYSCON", targetDone: "T" });
    as(BALA);
    for (const body of [{ op: "edit", client: "x" }, { op: "pct", pctDone: 50 }, { op: "carry-over" }, { op: "delete" }]) {
      expect(await op(id, body)).toEqual({ status: 403, body: { error: "You can only edit your own weekly goals", message: "You can only edit your own weekly goals" } });
    }
    expect(await goal(id)).toMatchObject({ client: "SYSCON", pctDone: 0 });
    as(ASHA);
    expect((await op(id, { op: "edit", subject: "Billing", kpi: true, employeeId: BALA.id, pctDone: 99 })).status).toBe(200);
    expect(await goal(id)).toMatchObject({ employeeId: ASHA.id, subject: "Billing", kpi: true, pctDone: 0 }); // only the edit fields
    expect((await op(id, { op: "pct", pctDone: 60 })).status).toBe(200);
    expect((await op(id, { op: "pct", pctDone: 150 })).status).toBe(400);
    expect((await goal(id))!.pctDone).toBe(60);
    const carried = await op(id, { op: "carry-over", keepProgress: true });
    expect(await goal(carried.body.id)).toMatchObject({ weekStart: "2026-11-30", pctDone: 60, carriedFromId: id });
    expect(await op(id, { op: "incentive", incentive: true, amount: 500 })).toEqual({ status: 403, body: { error: "Only an admin can set a weekly-goal incentive.", message: "Only an admin can set a weekly-goal incentive." } });
    expect((await op(id, { op: "nonsense" })).status).toBe(400);
    expect((await op(ID(999), { op: "edit", client: "x" })).status).toBe(404);
    as(ADMIN);
    expect((await op(id, { op: "incentive", incentive: true, amount: 750 })).status).toBe(200);
    expect(await goal(id)).toMatchObject({ incentive: true, incentiveAmount: 750 });
    as(ASHA);
    expect((await op(id, { op: "delete" })).status).toBe(200);
    expect(await goal(id)).toBeUndefined();
  });
});
