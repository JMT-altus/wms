import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// REAL-POSTGRES tests (in-memory PGlite built from db/schema.ts, see ./_pglite.ts) of Quick Dump being open to
// everyone who can create a task, with the real server actions, the real visibility rule and the real Tasks and
// Kanban pages:
//  - anyone signed in may Quick Dump (no allowlist); the tasks are theirs (creator + initiator), unassigned, and
//    Personal or Everyone only, exactly as before;
//  - completing a pool task (the "Complete task" panel) stays under the normal task rules: admins and the
//    super-admins any task, as before; anyone else only an unassigned, still-pending task they created or initiated
//    (their own dump), never another person's (even an Everyone dump they can see) and never an assigned task;
//  - the Kanban hands a person who is not an admin their own open dumps (and nothing else) for its Unassigned column,
//    and both pages open the Complete panel only for a task that person may complete.
// Mocked: who is signed in (made-up test addresses, plus the existing super-admin address from the code itself) and
// side effects (notifications, calendar sync). Nothing here can reach a shared or production database.
const h = vi.hoisted(() => {
  process.env.DATABASE_URL = "postgres://nobody:nothing@db.invalid:1/never";
  return { db: null as unknown, me: null as unknown, afterTaskRead: null as null | (() => Promise<void>) };
});

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn, revalidatePath: vi.fn(), revalidateTag: vi.fn(), updateTag: vi.fn() }));
vi.mock("@/lib/rate-limit", () => ({ rateLimitOrError: () => null }));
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
vi.mock("@/lib/auth/current", () => ({
  getCurrentEmployee: async () => h.me,
  requireUser: async () => {
    if (!h.me) throw new Error("NEXT_REDIRECT /login");
    return h.me;
  },
  requireAdmin: async () => {
    throw new Error("not used here");
  },
}));
vi.mock("@/lib/google/sync", () => ({ reconcileTaskEvent: vi.fn(), removeTaskEvent: vi.fn() }));
vi.mock("@/lib/notifications/dispatch", () => ({ notify: vi.fn(async () => undefined), notifyManyForTask: vi.fn(async () => undefined), dedupeRecipients: () => [] }));
vi.mock("@/lib/collections/weekly-upload/server", () => ({
  isProtectedWeeklyTask: async () => false,
  protectedWeeklyTaskIds: async () => new Set<string>(),
  PROTECTED_TASK_MESSAGE: "weekly (test)",
}));
vi.mock("@/lib/tasks/auto-archive", () => ({ archiveIfApproved: vi.fn() }));
// The pages' other data, irrelevant to the pool.
vi.mock("@/lib/queries/status-display", () => ({ getStatusDisplayMap: async () => ({}) }));
vi.mock("@/lib/queries/weekly-goals", () => ({ listBoardGoals: async () => [] }));
vi.mock("@/lib/queries/employees", async (orig) => ({ ...(await orig<object>()), listEmployeeOptions: async () => [] }));
vi.mock("@/lib/queries/clients", async (orig) => ({ ...(await orig<object>()), listActiveClientNames: async () => [] }));
vi.mock("@/lib/queries/departments", async (orig) => ({ ...(await orig<object>()), listActiveDepartmentNames: async () => [] }));
vi.mock("@/lib/queries/org-settings", async (orig) => ({ ...(await orig<object>()), getOrgSettings: async () => ({ boardColumnOrder: null }) }));
// The pages' client parts, stubbed by name so their props can be read.
vi.mock("@/components/layout/header", () => ({ DashboardHeader: function DashboardHeader() { return null; } }));
vi.mock("@/components/layout/filter-bar", () => ({ FilterBar: function FilterBar() { return null; } }));
vi.mock("@/components/tasks/task-search-context", () => ({ TaskSearchProvider: function TaskSearchProvider() { return null; } }));
vi.mock("@/components/tasks/kanban-board", () => ({ KanbanBoard: function KanbanBoard() { return null; } }));
vi.mock("@/components/tasks/complete-task-modal", () => ({ CompleteTaskModal: function CompleteTaskModal() { return null; } }));
vi.mock("@/components/tasks/task-list-page", () => ({ TaskListPage: function TaskListPage() { return null; }, isUnreadPending: () => true }));

import * as schema from "@/db/schema";
import { SUPER_ADMIN_EMAILS } from "@/lib/auth/super-admin";
import { createTestDb } from "./_pglite";

type Made = Awaited<ReturnType<typeof createTestDb>>;
let pg: Made["pg"];
let actions: typeof import("@/app/(app)/tasks/actions");
let KanbanPage: (typeof import("@/app/(app)/tasks/kanban/page"))["default"];
let TasksPage: (typeof import("@/app/(app)/tasks/page"))["default"];

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
type Emp = typeof schema.employees.$inferSelect;
const people = {
  plain: { id: ID(1), name: "Plain User", email: "plain@example.test", isAdmin: false },
  colleague: { id: ID(2), name: "Colleague", email: "colleague@example.test", isAdmin: false },
  admin: { id: ID(3), name: "Admin User", email: "admin@example.test", isAdmin: true },
  // A super-admin address as the code itself lists it (they were the old Quick Dump allowlist), on a row that is NOT an admin.
  superAdmin: { id: ID(4), name: "Super Admin", email: SUPER_ADMIN_EMAILS[0], isAdmin: false },
};
type Who = keyof typeof people;
const emps = {} as Record<Who, Emp>;
const as = (who: Who | null) => {
  h.me = who ? emps[who] : null;
};

const task = async (id: string) =>
  (await pg.query<{ title: string; client: string | null; doer_id: string | null; created_by_id: string; initiator_id: string; status: string; visibility: string; priority: string }>(
    `select title, client, doer_id, created_by_id, initiator_id, status, visibility, priority from tasks where id = $1`,
    [id],
  )).rows[0];
const idOf = async (title: string) => (await pg.query<{ id: string }>(`select id from tasks where title = $1`, [title])).rows[0]!.id;
const fingerprint = async () =>
  (await pg.query<{ h: string }>(`select md5(coalesce(string_agg(x::text, ',' order by x::text), '')) h from (select * from tasks) x`)).rows[0]!.h +
  (await pg.query<{ n: number }>(`select count(*)::int n from task_events`)).rows[0]!.n;
const input = (over: Partial<import("@/app/(app)/tasks/actions").CompletePooledInput> = {}) => ({
  title: "Chase the transport invoice",
  client: "SYSCON",
  subject: null,
  description: "Ring them on Monday",
  priority: "imp_urgent",
  dueAt: null,
  doerId: people.colleague.id,
  ...over,
});

/** Dump one task as `who`, returning its id. */
async function dump(who: Who, title: string, visibility: "private" | "internal" = "private") {
  as(who);
  expect(await actions.quickDumpTasks([title], visibility)).toEqual({ ok: true, count: 1 });
  return idOf(title);
}

function find(node: ReactNode, name: string): Record<string, unknown> | null {
  if (!isValidElement(node)) return null;
  const el = node as ReactElement<Record<string, unknown> & { children?: ReactNode }>;
  const t = el.type as { name?: string; displayName?: string };
  if (typeof el.type === "function" && (t.displayName === name || t.name === name)) return el.props;
  const kids = el.props.children;
  for (const k of Array.isArray(kids) ? kids : [kids]) {
    const f = find(k as ReactNode, name);
    if (f) return f;
  }
  return null;
}

beforeAll(async () => {
  const made = await createTestDb({
    employees: schema.employees,
    departments: schema.departments,
    employeeDepartments: schema.employeeDepartments,
    designations: schema.designations,
    tasks: schema.tasks,
    taskAudience: schema.taskAudience,
    taskEvents: schema.taskEvents,
    projectNodes: schema.projectNodes,
  });
  pg = made.pg;
  const real = made.db;
  // The real database, with one hook: a test can run something right after the action's first task read (to land
  // a change between an action's check and its write).
  h.db = new Proxy(real, {
    get(target, prop) {
      if (prop !== "query") return Reflect.get(target, prop, target);
      return new Proxy(target.query, {
        get(q, k) {
          if (k !== "tasks") return Reflect.get(q, k);
          const tasksQ = q.tasks;
          return {
            findMany: (args: Parameters<typeof tasksQ.findMany>[0]) => tasksQ.findMany(args),
            findFirst: async (args: Parameters<typeof tasksQ.findFirst>[0]) => {
              const row = await tasksQ.findFirst(args);
              const hook = h.afterTaskRead;
              h.afterTaskRead = null;
              if (hook) await hook();
              return row;
            },
          };
        },
      });
    },
  });
  for (const k of Object.keys(people) as Who[]) {
    const p = people[k];
    const [row] = await real.insert(schema.employees).values({ id: p.id, name: p.name, email: p.email, role: "both", isAdmin: p.isAdmin, isActive: true }).returning();
    emps[k] = row as Emp;
  }
  actions = await import("@/app/(app)/tasks/actions");
  KanbanPage = (await import("@/app/(app)/tasks/kanban/page")).default;
  TasksPage = (await import("@/app/(app)/tasks/page")).default;
}, 180_000);
beforeEach(() => {
  h.afterTaskRead = null;
});
afterAll(async () => {
  as(null);
  await pg?.close();
});

describe("Quick Dump: anyone signed in", () => {
  it("someone who is not an admin (and not on any list) dumps tasks: unassigned, theirs, Personal by default", async () => {
    as("plain");
    expect(await actions.quickDumpTasks(["Call the bank", "  ", "Renew the GST login"])).toEqual({ ok: true, count: 2 });
    for (const title of ["Call the bank", "Renew the GST login"]) {
      expect(await task(await idOf(title))).toMatchObject({
        doer_id: null,
        created_by_id: people.plain.id,
        initiator_id: people.plain.id,
        status: "dont_know",
        visibility: "private",
        priority: "not_imp_not_urgent",
      });
    }
    const events = await pg.query<{ actor_id: string; event_type: string }>(
      `select actor_id, event_type from task_events where task_id = $1`,
      [await idOf("Call the bank")],
    );
    expect(events.rows).toEqual([{ actor_id: people.plain.id, event_type: "created" }]);
  });

  it("…and can share a dump with Everyone; an admin still can too", async () => {
    expect((await task(await dump("colleague", "Everyone can see this dump", "internal")))!.visibility).toBe("internal");
    expect((await task(await dump("admin", "Admin's own dump")))!.created_by_id).toBe(people.admin.id);
  });

  it("the old limits hold: no 'specific people', nothing empty, and not signed in is refused", async () => {
    const before = await fingerprint();
    as("plain");
    expect(await actions.quickDumpTasks(["x"], "restricted")).toEqual({ ok: false, error: "Quick Dump supports Personal or Everyone only." });
    expect(await actions.quickDumpTasks(["   "])).toEqual({ ok: false, error: "Nothing to add." });
    expect(await actions.quickDumpTasks("x" as unknown as string[])).toEqual({ ok: false, error: "Invalid input." });
    as(null);
    await expect(actions.quickDumpTasks(["Sneaky"])).rejects.toThrow(/login/);
    expect(await fingerprint()).toBe(before);
  });
});

describe("completing a pool task stays under the normal task rules", () => {
  const refused = { ok: false, error: "You don't have access to complete pool tasks." };

  it("the person who dumped it completes it and assigns the first doer", async () => {
    const id = await dump("plain", "Plain's dump to complete");
    expect(await actions.completePooledTask(id, input({ title: "Chase the transport invoice (done)" }))).toEqual({ ok: true });
    expect(await task(id)).toMatchObject({
      title: "Chase the transport invoice (done)",
      client: "SYSCON",
      doer_id: people.colleague.id,
      priority: "imp_urgent",
      created_by_id: people.plain.id,
    });
    const ev = await pg.query<{ actor_id: string; to_value: { doerId: string } }>(
      `select actor_id, to_value from task_events where task_id = $1 and event_type = 'field_updated'`,
      [id],
    );
    expect(ev.rows).toEqual([{ actor_id: people.plain.id, to_value: { doerId: people.colleague.id, title: "Chase the transport invoice (done)" } }]);
  });

  it("…may also keep it unassigned while filling in the details", async () => {
    const id = await dump("plain", "Plain's dump, details only");
    expect(await actions.completePooledTask(id, input({ doerId: null }))).toEqual({ ok: true });
    expect((await task(id))!.doer_id).toBeNull();
  });

  it("nobody else may complete it, even an Everyone dump they can see, and a missing task gets the same answer", async () => {
    const shared = await dump("plain", "Plain's Everyone dump", "internal");
    const personal = await dump("plain", "Plain's personal dump");
    const before = await fingerprint();
    as("colleague");
    expect(await actions.completePooledTask(shared, input({ doerId: people.colleague.id }))).toEqual(refused);
    expect(await actions.completePooledTask(personal, input())).toEqual(refused);
    expect(await actions.completePooledTask(ID(999), input())).toEqual(refused);
    expect(await fingerprint()).toBe(before);
  });

  it("not on a task that already has a doer (that is Edit / Reassign, under their own rules), nor once it isn't pending", async () => {
    const assigned = ID(201);
    await pg.query(
      `insert into tasks (id, title, doer_id, initiator_id, created_by_id, status, visibility, due_at) values ($1, 'Assigned by plain', $2, $3, $3, 'not_started', 'private', now())`,
      [assigned, people.colleague.id, people.plain.id],
    );
    const finished = await dump("plain", "Plain's dump marked done");
    await pg.query(`update tasks set status = 'done' where id = $1`, [finished]);
    const before = await fingerprint();
    as("plain");
    expect(await actions.completePooledTask(assigned, input({ doerId: people.plain.id }))).toEqual(refused);
    expect(await actions.completePooledTask(finished, input())).toEqual(refused);
    expect(await fingerprint()).toBe(before);
  });

  it("if someone assigns it between the check and the save, the save is refused and their doer stays", async () => {
    const id = await dump("plain", "Plain's dump, raced");
    h.afterTaskRead = async () => {
      await pg.query(`update tasks set doer_id = $1 where id = $2`, [people.admin.id, id]);
    };
    as("plain");
    expect(await actions.completePooledTask(id, input())).toEqual({ ok: false, error: "This task changed in the meantime. Reload and try again." });
    expect(await task(id)).toMatchObject({ doer_id: people.admin.id, title: "Plain's dump, raced" });
    expect((await pg.query(`select 1 from task_events where task_id = $1 and event_type = 'field_updated'`, [id])).rows).toHaveLength(0);
  });

  it("admins and the super-admins complete anyone's pool task, as before", async () => {
    const a = await dump("plain", "Plain's dump for the admin");
    as("admin");
    expect(await actions.completePooledTask(a, input())).toEqual({ ok: true });
    expect((await task(a))!.doer_id).toBe(people.colleague.id);
    const b = await dump("colleague", "Colleague's dump for the super-admin");
    as("superAdmin");
    expect(await actions.completePooledTask(b, input({ doerId: people.plain.id }))).toEqual({ ok: true });
    expect((await task(b))!.doer_id).toBe(people.plain.id);
  });
});

describe("the pages", () => {
  let mineOpen: string, mineEveryone: string, theirs: string, mineDone: string, mineArchived: string;
  beforeAll(async () => {
    await pg.query(`delete from task_events`);
    await pg.query(`delete from tasks`);
    mineOpen = await dump("plain", "Mine, open");
    mineEveryone = await dump("plain", "Mine, shared with Everyone", "internal");
    theirs = await dump("colleague", "Colleague's Everyone dump", "internal");
    mineDone = await dump("plain", "Mine, done");
    await pg.query(`update tasks set status = 'done' where id = $1`, [mineDone]);
    mineArchived = await dump("plain", "Mine, archived");
    await pg.query(`update tasks set archived = true where id = $1`, [mineArchived]);
    await pg.query(
      `insert into tasks (id, title, doer_id, initiator_id, created_by_id, status, visibility, due_at) values ($1, 'Plain assigned', $2, $2, $2, 'not_started', 'private', now())`,
      [ID(301), people.plain.id],
    );
  });

  const kanban = async (sp: Record<string, string> = {}) => KanbanPage({ searchParams: Promise.resolve(sp) });
  const tasksPage = async (sp: Record<string, string> = {}) => TasksPage({ searchParams: Promise.resolve(sp) });
  const ids = (rows: unknown) => (rows as { id: string }[]).map((r) => r.id).sort();

  it("the Kanban hands someone who is not an admin their own open dumps for the Unassigned column, and nothing else", async () => {
    as("plain");
    const board = find(await kanban(), "KanbanBoard")!;
    expect(board.isAdmin).toBe(false);
    expect(ids(board.ownPool)).toEqual([mineOpen, mineEveryone].sort());
    expect(ids(board.tasks)).toEqual([ID(301)]); // their own board, as before: no ownerless task on it
    as("colleague");
    expect(ids(find(await kanban(), "KanbanBoard")!.ownPool)).toEqual([theirs]);
  });

  it("an admin's Kanban is unchanged: no separate pool, the pool tasks are on the board itself", async () => {
    as("admin");
    const board = find(await kanban(), "KanbanBoard")!;
    expect(board.ownPool).toBeUndefined();
    expect(ids(board.tasks)).toEqual(expect.arrayContaining([mineOpen, mineEveryone, theirs]));
  });

  it("both pages open the Complete panel only for a task that person may complete", async () => {
    for (const page of [kanban, tasksPage]) {
      as("plain");
      expect(find(await page({ complete: mineOpen }), "CompleteTaskModal")?.taskId).toBe(mineOpen);
      expect(find(await page({ complete: theirs }), "CompleteTaskModal")).toBeNull(); // visible to them, not theirs
      expect(find(await page({ complete: mineDone }), "CompleteTaskModal")).toBeNull();
      expect(find(await page({ complete: ID(301) }), "CompleteTaskModal")).toBeNull(); // has a doer
      as("colleague");
      expect(find(await page({ complete: mineOpen }), "CompleteTaskModal")).toBeNull(); // personal: not even visible
      expect(find(await page({ complete: mineEveryone }), "CompleteTaskModal")).toBeNull();
      as("admin");
      expect(find(await page({ complete: mineOpen }), "CompleteTaskModal")?.taskId).toBe(mineOpen);
      expect(find(await page({ complete: ID(301) }), "CompleteTaskModal")?.taskId).toBe(ID(301)); // as before
    }
  });
});
