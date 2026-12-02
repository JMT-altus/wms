import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// REAL-POSTGRES tests for the mobile Tasks list's data path, on an in-memory PGlite
// database built from db/schema.ts (see ./_pglite.ts). Nothing here can reach a shared
// or production database: DATABASE_URL is forced to an unresolvable address before
// anything loads, and @/lib/db is replaced by the in-memory instance.
//
// What is proved: for every person, listTasks (and the Kanban's listBoardTasks) with the viewer passed explicitly (the
// mobile route) returns exactly the rows the web path returns for that person signed
// in (viewer from the session), the single-task check (canViewTask, used by the mobile
// detail route) agrees with the list, nobody sees a task outside their visibility, and
// the web's filters narrow the list as before.
const h = vi.hoisted(() => {
  process.env.DATABASE_URL = "postgres://nobody:nothing@db.invalid:1/never";
  return { db: null as unknown, sessionEmployee: null as unknown };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn, revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn() }));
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
// The web path's signed-in person (getViewer → getCurrentEmployee).
vi.mock("@/lib/auth/current", () => ({
  getCurrentEmployee: async () => h.sessionEmployee,
  requireUser: async () => h.sessionEmployee,
}));

import * as schema from "@/db/schema";
import { createTestDb } from "./_pglite";

type Db = Awaited<ReturnType<typeof createTestDb>>["db"];
let db: Db;
let listTasks: typeof import("@/lib/queries/tasks").listTasks;
let getTaskById: typeof import("@/lib/queries/tasks").getTaskById;
let viewerFor: typeof import("@/lib/auth/task-visibility").viewerFor;
let canViewTask: typeof import("@/lib/auth/task-visibility").canViewTask;
let parseTaskFilters: typeof import("@/lib/task-filters").parseTaskFilters;

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SALES = ID(901);
const PURCHASE = ID(902);
const A = ID(1); // doer, Sales
const B = ID(2); // initiator, Purchase
const C = ID(3); // unrelated, Sales
const ADM = ID(4); // admin
const T = { privateAB: ID(101), internal: ID(102), restrictedSales: ID(103), restrictedC: ID(104), oldPrivateC: ID(105), archivedA: ID(106) };

type Emp = typeof schema.employees.$inferSelect;
const emps: Record<string, Emp> = {};

beforeAll(async () => {
  ({ db } = await createTestDb({
    employees: schema.employees,
    departments: schema.departments,
    employeeDepartments: schema.employeeDepartments,
    designations: schema.designations,
    tasks: schema.tasks,
    taskAudience: schema.taskAudience,
    taskEvents: schema.taskEvents,
    projectNodes: schema.projectNodes,
  }));
  h.db = db;
  ({ listTasks, getTaskById } = await import("@/lib/queries/tasks"));
  ({ viewerFor, canViewTask } = await import("@/lib/auth/task-visibility"));
  ({ parseTaskFilters } = await import("@/lib/task-filters"));

  await db.insert(schema.departments).values([
    { id: SALES, name: "Sales" },
    { id: PURCHASE, name: "Purchase" },
  ]);
  const people = [
    { id: A, name: "Asha Doer", email: "a@example.test", dept: SALES, isAdmin: false },
    { id: B, name: "Bala Initiator", email: "b@example.test", dept: PURCHASE, isAdmin: false },
    { id: C, name: "Chetan Other", email: "c@example.test", dept: SALES, isAdmin: false },
    { id: ADM, name: "Admin User", email: "admin@example.test", dept: PURCHASE, isAdmin: true },
  ];
  for (const p of people) {
    const [row] = await db.insert(schema.employees).values({ id: p.id, name: p.name, email: p.email, role: "both", isAdmin: p.isAdmin, isActive: true }).returning();
    emps[p.id] = row as Emp;
    await db.insert(schema.employeeDepartments).values({ employeeId: p.id, departmentId: p.dept });
  }

  const recent = new Date("2026-11-10T05:00:00Z");
  const due = new Date("2026-11-20T05:00:00Z");
  await db.insert(schema.tasks).values([
    { id: T.privateAB, title: "Private A from B", client: "SYSCON", subject: "Purchase", doerId: A, initiatorId: B, createdById: B, visibility: "private", priority: "imp_urgent", status: "not_started", createdAt: recent, dueAt: due },
    { id: T.internal, title: "Internal B", client: "HEM INDUSTRIES", subject: "Billing", doerId: B, initiatorId: B, createdById: B, visibility: "internal", priority: "not_imp_urgent", status: "done", approvalStatus: "approved", createdAt: recent, dueAt: due },
    { id: T.restrictedSales, title: "Restricted to Sales", client: "SYSCON", subject: "Purchase", doerId: B, initiatorId: B, createdById: B, visibility: "restricted", priority: "imp_not_urgent", status: "initiated", createdAt: recent, dueAt: due },
    { id: T.restrictedC, title: "Restricted to C", client: "rotomotive", subject: "Purchase", doerId: B, initiatorId: B, createdById: B, visibility: "restricted", priority: "imp_not_urgent", status: "follow_up", createdAt: recent, dueAt: due },
    { id: T.oldPrivateC, title: "Old private C", client: "SYSCON", subject: "Purchase", doerId: C, initiatorId: C, createdById: C, visibility: "private", priority: "imp_urgent", status: "not_started", createdAt: new Date("2025-06-01T05:00:00Z"), dueAt: due },
    { id: T.archivedA, title: "Archived A", client: "SYSCON", subject: "Purchase", doerId: A, initiatorId: B, createdById: B, visibility: "private", priority: "imp_urgent", status: "approved", archived: true, createdAt: recent, dueAt: due },
  ]);
  await db.insert(schema.taskAudience).values([
    { taskId: T.restrictedSales, kind: "department", refId: SALES },
    { taskId: T.restrictedC, kind: "employee", refId: C },
  ]);
}, 120_000);

afterAll(() => {
  h.db = null;
});

/** The web Tasks page's filters for a person: non-admins default to their own tasks unless ?emp= is set. */
const filtersFor = (who: string, params: Record<string, string>) =>
  parseTaskFilters({ start: "2026-01-01", end: "2026-11-28", ...params }, false, { defaultDoerId: emps[who]!.isAdmin ? undefined : who });

const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();

async function webRows(who: string, params: Record<string, string>) {
  h.sessionEmployee = emps[who];
  try {
    return ids(await listTasks(filtersFor(who, params)));
  } finally {
    h.sessionEmployee = null;
  }
}
async function mobileRows(who: string, params: Record<string, string>) {
  return ids(await listTasks(filtersFor(who, params), { viewer: await viewerFor(emps[who]!) }));
}

describe("mobile task list = web task list, person by person", () => {
  // Everything each person may see (emp=all: the team view), from the visibility rule.
  const expected: Record<string, string[]> = {
    [A]: [T.privateAB, T.internal, T.restrictedSales].sort(),
    [B]: [T.privateAB, T.internal, T.restrictedSales, T.restrictedC].sort(),
    [C]: [T.internal, T.restrictedSales, T.restrictedC].sort(),
    [ADM]: [T.privateAB, T.internal, T.restrictedSales, T.restrictedC].sort(),
  };

  for (const [who, label] of [[A, "doer"], [B, "initiator"], [C, "unrelated colleague (same department as the doer)"], [ADM, "admin"]] as const) {
    it(`${label}: team view returns the same rows on both paths, and only what they may see`, async () => {
      const web = await webRows(who, { emp: "all" });
      const mobile = await mobileRows(who, { emp: "all" });
      expect(mobile).toEqual(web);
      expect(mobile).toEqual(expected[who]);
    });

    it(`${label}: default view (no emp) is the same on both paths`, async () => {
      expect(await mobileRows(who, {})).toEqual(await webRows(who, {}));
    });

    it(`${label}: task detail (getTaskById) opens exactly the listed tasks, on both paths`, async () => {
      const viewer = await viewerFor(emps[who]!);
      for (const id of Object.values(T).filter((t) => t !== T.oldPrivateC)) {
        const mobile = (await getTaskById(id, { viewer })) !== null;
        h.sessionEmployee = emps[who];
        const web = (await getTaskById(id)) !== null;
        h.sessionEmployee = null;
        expect(mobile, `${label} / ${id}`).toBe(web);
        // Archived tasks are not in the default list but still open by link, as on the web.
        if (id !== T.archivedA) expect(mobile, `${label} / ${id}`).toBe(expected[who]!.includes(id));
      }
    });

    it(`${label}: canViewTask agrees with the list`, async () => {
      const viewer = await viewerFor(emps[who]!);
      const admin = await viewerFor(emps[ADM]!);
      for (const id of Object.values(T).filter((t) => t !== T.archivedA && t !== T.oldPrivateC)) {
        const task = await getTaskById(id, { viewer: admin });
        expect(await canViewTask(task!, viewer), `${label} / ${id}`).toBe(expected[who]!.includes(id));
      }
    });
  }

  it("a non-admin's default view is their own tasks as doer", async () => {
    expect(await mobileRows(A, {})).toEqual([T.privateAB]);
    expect(await mobileRows(C, {})).toEqual([]);
  });

  it("naming someone else in emp never widens visibility (C asks for A's tasks)", async () => {
    const rows = await mobileRows(C, { emp: A });
    expect(rows).not.toContain(T.privateAB);
    expect(rows).toEqual(await webRows(C, { emp: A }));
  });

  it("no viewer sees nothing (list and detail)", async () => {
    expect(ids(await listTasks(filtersFor(ADM, { emp: "all" }), { viewer: null }))).toEqual([]);
    expect(await getTaskById(T.internal, { viewer: null })).toBeNull();
    // The web path with nobody signed in finds nothing either.
    expect(await getTaskById(T.internal)).toBeNull();
  });
});

describe("the web's filters, through the mobile path (admin, team view)", () => {
  const run = (p: Record<string, string>) => mobileRows(ADM, { emp: "all", ...p });

  it("date range: tasks created before the start are left out", async () => {
    expect(await run({ start: "2025-01-01" })).toContain(T.oldPrivateC);
    expect(await run({})).not.toContain(T.oldPrivateC);
  });
  it("employees (doer)", async () => {
    expect(await run({ emp: A })).toEqual([T.privateAB]);
    expect(await run({ emp: `${A},${B}` })).toEqual([T.privateAB, T.internal, T.restrictedSales, T.restrictedC].sort());
  });
  it("clients", async () => {
    expect(await run({ client: "SYSCON" })).toEqual([T.privateAB, T.restrictedSales].sort());
    expect(await run({ client: "HEM INDUSTRIES,rotomotive" })).toEqual([T.internal, T.restrictedC].sort());
  });
  it("departments (the doer's department)", async () => {
    expect(await run({ dept: "Sales" })).toEqual([T.privateAB]);
    expect(await run({ dept: "Purchase" })).toEqual([T.internal, T.restrictedSales, T.restrictedC].sort());
  });
  it("priorities", async () => {
    expect(await run({ prio: "imp_urgent" })).toEqual([T.privateAB]);
    expect(await run({ prio: "imp_not_urgent" })).toEqual([T.restrictedSales, T.restrictedC].sort());
  });
  it("doer status, including the Archived pseudo-status", async () => {
    expect(await run({ status: "follow_up" })).toEqual([T.restrictedC]);
    expect(await run({ status: "archived" })).toEqual([T.archivedA]);
  });
  it("subjects", async () => {
    expect(await run({ subj: "Billing" })).toEqual([T.internal]);
  });
  it("initiator status", async () => {
    expect(await run({ approval: "approved" })).toEqual([T.internal]);
  });
  it("each filter gives the same rows on the web path", async () => {
    const cases: Record<string, string>[] = [{ client: "SYSCON" }, { dept: "Sales" }, { prio: "imp_urgent" }, { status: "follow_up" }, { subj: "Billing" }, { approval: "approved" }, { start: "2025-01-01" }];
    for (const p of cases) {
      expect(await run(p)).toEqual(await webRows(ADM, { emp: "all", ...p }));
    }
  });
});

// ── The Kanban board's query (listBoardTasks), web path vs mobile path ─────────
describe("mobile Kanban board = web Kanban board, person by person", () => {
  let listBoardTasks: typeof import("@/lib/queries/tasks").listBoardTasks;
  const POOL = ID(107); // an unassigned (quick-dumped) task, internal

  beforeAll(async () => {
    ({ listBoardTasks } = await import("@/lib/queries/tasks"));
    // Added here, after the list tests above have run, so their expectations are untouched.
    await db.insert(schema.tasks).values({
      id: POOL, title: "Pool task", client: null, subject: null, doerId: null, initiatorId: B, createdById: B,
      visibility: "internal", priority: "not_imp_not_urgent", status: "not_started",
      createdAt: new Date("2026-11-12T05:00:00Z"), dueAt: new Date("2026-11-20T05:00:00Z"),
    });
  });

  async function webBoard(who: string, params: Record<string, string>) {
    h.sessionEmployee = emps[who];
    try {
      return ids(await listBoardTasks(filtersFor(who, params)));
    } finally {
      h.sessionEmployee = null;
    }
  }
  async function mobileBoard(who: string, params: Record<string, string>) {
    return ids(await listBoardTasks(filtersFor(who, params), { viewer: await viewerFor(emps[who]!) }));
  }

  // The board keeps archived tasks (its Archived column) and ownerless pool tasks.
  const expected: Record<string, string[]> = {
    [A]: [T.privateAB, T.internal, T.restrictedSales, T.archivedA, POOL].sort(),
    [B]: [T.privateAB, T.internal, T.restrictedSales, T.restrictedC, T.archivedA, POOL].sort(),
    [C]: [T.internal, T.restrictedSales, T.restrictedC, POOL].sort(),
    [ADM]: [T.privateAB, T.internal, T.restrictedSales, T.restrictedC, T.archivedA, POOL].sort(),
  };

  for (const [who, label] of [[A, "doer"], [B, "initiator"], [C, "unrelated colleague"], [ADM, "admin"]] as const) {
    it(`${label}: the board's team view is the same on both paths, and only what they may see`, async () => {
      const mobile = await mobileBoard(who, { emp: "all" });
      expect(mobile).toEqual(await webBoard(who, { emp: "all" }));
      expect(mobile).toEqual(expected[who]);
    });
    it(`${label}: the board's default view (no emp) is the same on both paths`, async () => {
      expect(await mobileBoard(who, {})).toEqual(await webBoard(who, {}));
    });
  }

  it("a non-admin's default board is their own tasks as doer, archived ones included", async () => {
    expect(await mobileBoard(A, {})).toEqual([T.privateAB, T.archivedA].sort());
  });

  it("naming someone else in emp never widens the board (C asks for A's tasks)", async () => {
    const rows = await mobileBoard(C, { emp: A });
    expect(rows).toEqual([]);
    expect(rows).toEqual(await webBoard(C, { emp: A }));
  });

  it("no viewer sees an empty board", async () => {
    expect(ids(await listBoardTasks(filtersFor(ADM, { emp: "all" }), { viewer: null }))).toEqual([]);
  });

  it("every Kanban filter gives the same board on both paths (admin and a doer)", async () => {
    const cases: Record<string, string>[] = [
      { emp: "all" },
      { emp: A },
      { emp: "all", client: "SYSCON" },
      { emp: "all", dept: "Sales" },
      { emp: "all", prio: "imp_urgent,not_imp_not_urgent" },
      { emp: "all", status: "not_started" },
      { emp: "all", subj: "Billing" },
      { emp: "all", start: "2025-01-01" },
      { emp: "all", end: "2026-11-11" },
    ];
    for (const who of [ADM, A]) {
      for (const p of cases) {
        expect(await mobileBoard(who, p), `${who} ${JSON.stringify(p)}`).toEqual(await webBoard(who, p));
      }
    }
  });

  it("filters narrow the board as the web Kanban does", async () => {
    const run = (p: Record<string, string>) => mobileBoard(ADM, { emp: "all", ...p });
    expect(await run({ client: "SYSCON" })).toEqual([T.privateAB, T.restrictedSales, T.archivedA].sort());
    expect(await run({ status: "not_started" })).toEqual([T.privateAB, POOL].sort());
    expect(await run({ prio: "imp_not_urgent" })).toEqual([T.restrictedSales, T.restrictedC].sort());
    expect(await run({ start: "2025-01-01" })).toContain(T.oldPrivateC);
    // Picking a doer leaves the ownerless pool out, as on the web.
    expect(await run({ emp: A })).toEqual([T.privateAB, T.archivedA].sort());
  });
});
