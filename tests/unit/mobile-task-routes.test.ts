import { beforeEach, describe, expect, it, vi } from "vitest";
import { PRIORITY_LABELS } from "@/db/enums";

// The read-only mobile task routes (list, detail, Kanban board), with the database and
// Firebase mocked. What is checked: they refuse unauthenticated calls before reading
// anything; the person always comes from the verified token (never the query); the list
// and the board use the web pages' own filter parsing and defaults; the board uses the
// web Kanban's columns and goal lock; the detail answers 404 for anything getTaskById
// (which applies visibility) does not return. The SQL itself is covered by
// tests/integration/mobile-task-list.db.test.ts.
const h = vi.hoisted(() => ({
  auth: null as null | { ok: true; employee: Record<string, unknown> } | { ok: false; status: number; error: string },
  listTasks: vi.fn(),
  getTaskById: vi.fn(),
  listBoardTasks: vi.fn(),
  listBoardGoals: vi.fn(),
  boardColumnOrder: null as string[] | null,
  viewerFor: vi.fn(async (e: { id: string }) => ({ viewerOf: e.id })),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/mobile", () => ({ authenticateMobileRequest: async () => h.auth, MOBILE_CORS: {} }));
vi.mock("@/lib/auth/task-visibility", () => ({ viewerFor: h.viewerFor }));
vi.mock("@/lib/queries/tasks", () => ({ listTasks: h.listTasks, getTaskById: h.getTaskById, listBoardTasks: h.listBoardTasks, listDistinctSubjects: async () => ["Billing", "Purchase"] }));
vi.mock("@/lib/queries/weekly-goals", () => ({ listBoardGoals: h.listBoardGoals }));
vi.mock("@/lib/queries/org-settings", () => ({ getOrgSettings: async () => ({ boardColumnOrder: h.boardColumnOrder }) }));
vi.mock("@/lib/queries/employees", () => ({ listEmployeeOptions: async () => [{ id: "e1", name: "Asha", email: "x@example.test" }] }));
vi.mock("@/lib/queries/clients", () => ({ listActiveClientNames: async () => ["SYSCON"] }));
vi.mock("@/lib/queries/departments", () => ({ listActiveDepartmentNames: async () => ["Sales"] }));
vi.mock("@/lib/queries/status-display", () => ({ getStatusDisplayMap: async () => ({ not_started: { label: "Not Started", color: "blue" }, done: { label: "Done", color: "green" } }) }));
vi.mock("@/lib/queries/audit", () => ({ listTaskEvents: async () => [] }));

import { GET as listGET } from "@/app/api/mobile/task-list/route";
import { GET as detailGET } from "@/app/api/mobile/task-detail/[id]/route";
import { GET as boardGET } from "@/app/api/mobile/task-board/route";
import { DEFAULT_ADMIN_COLUMN_ORDER, resolveAdminColumnOrder, splitBySide, USER_COLUMN_ORDER } from "@/lib/kanban-columns";
import { parseTaskFilters } from "@/lib/task-filters";

const ME = { id: "11111111-1111-4111-8111-111111111111", name: "Asha", isAdmin: false, isActive: true };
const ADMIN = { id: "22222222-2222-4222-8222-222222222222", name: "Admin", isAdmin: true, isActive: true };
const OTHER = "33333333-3333-4333-8333-333333333333";
const TASK = "44444444-4444-4444-8444-444444444444";
const req = (path: string) => new Request(`http://wms.test${path}`, { headers: { Authorization: "Bearer test" } });

beforeEach(() => {
  h.auth = { ok: true, employee: ME };
  h.listTasks.mockReset().mockResolvedValue([]);
  h.getTaskById.mockReset().mockResolvedValue(null);
  h.listBoardTasks.mockReset().mockResolvedValue([]);
  h.listBoardGoals.mockReset().mockResolvedValue([]);
  h.boardColumnOrder = null;
  h.viewerFor.mockClear();
});

describe("GET /api/mobile/task-list", () => {
  it("refuses an unauthenticated call before reading anything", async () => {
    h.auth = { ok: false, status: 401, error: "missing-token" };
    const res = await listGET(req("/api/mobile/task-list"));
    expect(res.status).toBe(401);
    expect(h.listTasks).not.toHaveBeenCalled();
  });

  it("uses the web page's filters and defaults: a non-admin with no ?emp= gets their own tasks", async () => {
    await listGET(req("/api/mobile/task-list"));
    const [filters] = h.listTasks.mock.calls[0]!;
    expect(filters).toEqual(parseTaskFilters({}, false, { defaultDoerId: ME.id }));
    expect(filters.doerIds).toEqual([ME.id]);
    expect(filters.assigneeMode).toBe("default");
  });

  it("an admin with no ?emp= gets the team view, as on the web", async () => {
    h.auth = { ok: true, employee: ADMIN };
    await listGET(req("/api/mobile/task-list"));
    expect(h.listTasks.mock.calls[0]![0]).toEqual(parseTaskFilters({}, false, {}));
  });

  it("every web filter is parsed exactly as the web Tasks page parses it", async () => {
    const q = { start: "2026-01-01", end: "2026-11-28", emp: OTHER, dept: "Sales,Purchase", prio: "imp_urgent", subj: "Billing", status: "follow_up,archived", client: "SYSCON", approval: "approved", due: "overdue", initiator: OTHER };
    await listGET(req(`/api/mobile/task-list?${new URLSearchParams(q)}`));
    expect(h.listTasks.mock.calls[0]![0]).toEqual(parseTaskFilters(q, false, { defaultDoerId: ME.id }));
  });

  it("the viewer always comes from the verified token, whatever the query says", async () => {
    await listGET(req(`/api/mobile/task-list?viewer=${OTHER}&userId=${OTHER}&me=${OTHER}&emp=${OTHER}`));
    expect(h.viewerFor).toHaveBeenCalledTimes(1);
    expect(h.viewerFor.mock.calls[0]![0]).toBe(ME);
    expect(h.listTasks.mock.calls[0]![1]).toEqual({ viewer: { viewerOf: ME.id } });
  });

  it("returns the rows with the next statuses this person may set, plus the web's filter options", async () => {
    h.listTasks.mockResolvedValue([
      { id: "t1", status: "not_started", doerId: ME.id, initiatorId: OTHER, createdById: OTHER },
      { id: "t2", status: "not_started", doerId: OTHER, initiatorId: OTHER, createdById: OTHER },
    ]);
    const body = await (await listGET(req("/api/mobile/task-list?emp=all"))).json();
    expect(body.me).toEqual({ id: ME.id, isAdmin: false });
    expect(body.tasks.map((t: { id: string }) => t.id)).toEqual(["t1", "t2"]);
    expect(body.tasks[0].allowedTransitions.length).toBeGreaterThan(0); // the doer
    expect(body.tasks[1].allowedTransitions).toEqual([]); // not on the task
    expect(body.statusOptions.at(-1)).toEqual({ value: "archived", label: "Archived" });
    expect(body.statusOptions.some((o: { value: string }) => ["follow_up_1", "cancelled", "transferred"].includes(o.value))).toBe(false);
    expect(body.options).toMatchObject({ clients: ["SYSCON"], departments: ["Sales"], subjects: ["Billing", "Purchase"], employees: [{ id: "e1", name: "Asha" }] });
    expect(body.options.employees[0]).not.toHaveProperty("email");
  });
});

describe("GET /api/mobile/task-detail/<id>", () => {
  const call = (id: string) => detailGET(req(`/api/mobile/task-detail/${id}`), { params: Promise.resolve({ id }) });

  it("refuses an unauthenticated call before reading anything", async () => {
    h.auth = { ok: false, status: 401, error: "invalid-token" };
    expect((await call(TASK)).status).toBe(401);
    expect(h.getTaskById).not.toHaveBeenCalled();
  });

  it("answers 404 for a malformed id without querying", async () => {
    expect((await call("not-a-uuid")).status).toBe(404);
    expect(h.getTaskById).not.toHaveBeenCalled();
  });

  it("asks getTaskById with this person's viewer, and answers 404 when it finds nothing (not visible or missing)", async () => {
    const res = await call(TASK);
    expect(res.status).toBe(404);
    expect(h.getTaskById).toHaveBeenCalledWith(TASK, { viewer: { viewerOf: ME.id } });
    expect(await res.json()).toEqual({ error: "not-found" });
  });

  it("returns the task, its timeline and what this person may do when visible", async () => {
    const now = new Date("2026-11-20T05:00:00Z");
    h.getTaskById.mockResolvedValue({
      id: TASK, taskNo: 7, title: "Invoice", subject: "Purchase", client: "SYSCON", description: "d", notes: null, status: "not_started",
      priority: "imp_urgent", approvalStatus: "approved", dueAt: now, revisedTargetDate: null, createdAt: now, completedAt: null, updatedAt: now, archived: false,
      doerId: ME.id, doerName: "Asha", initiatorId: OTHER, initiatorName: "Bala", createdById: OTHER, creatorName: "Bala",
    });
    const res = await call(TASK);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.task).toMatchObject({ id: TASK, taskNo: 7, doerName: "Asha", dueAt: now.toISOString() });
    // The labels the web shows: PRIORITY_LABELS and the Tasks page's Initiator Status labels.
    expect(body.task).toMatchObject({ priority: "imp_urgent", priorityLabel: PRIORITY_LABELS.imp_urgent, approvalStatus: "approved", approvalLabel: "Approved" });
    expect(body.allowedTransitions.length).toBeGreaterThan(0);
    expect(typeof body.canComment).toBe("boolean");
    expect(body.timeline).toEqual([]);
  });
});

describe("GET /api/mobile/task-board", () => {
  it("refuses an unauthenticated call before reading anything", async () => {
    h.auth = { ok: false, status: 401, error: "missing-token" };
    const res = await boardGET(req("/api/mobile/task-board"));
    expect(res.status).toBe(401);
    expect(h.listBoardTasks).not.toHaveBeenCalled();
    expect(h.listBoardGoals).not.toHaveBeenCalled();
  });

  it("parses every Kanban filter exactly as the web Kanban page does (non-admin default: own tasks)", async () => {
    await boardGET(req("/api/mobile/task-board"));
    expect(h.listBoardTasks.mock.calls[0]![0]).toEqual(parseTaskFilters({}, false, { defaultDoerId: ME.id }));
    const q = { start: "2026-01-01", end: "2026-11-28", emp: OTHER, dept: "Sales", prio: "imp_urgent", subj: "Billing", status: "not_started", client: "SYSCON" };
    await boardGET(req("/api/mobile/task-board?" + new URLSearchParams(q)));
    expect(h.listBoardTasks.mock.calls[1]![0]).toEqual(parseTaskFilters(q, false, { defaultDoerId: ME.id }));
  });

  it("the viewer comes from the verified token; a non-admin's goals are locked to them, as on the web", async () => {
    await boardGET(req("/api/mobile/task-board?viewer=" + OTHER + "&userId=" + OTHER + "&emp=all"));
    expect(h.viewerFor.mock.calls[0]![0]).toBe(ME);
    expect(h.listBoardTasks.mock.calls[0]![1]).toEqual({ viewer: { viewerOf: ME.id } });
    expect(h.listBoardGoals.mock.calls[0]![1]).toBe(ME.id);
  });

  it("an admin's goals are not locked, and the admin board uses the configured column order", async () => {
    h.auth = { ok: true, employee: ADMIN };
    h.boardColumnOrder = ["done", "not_started", "__archived__", "approved"];
    const body = await (await boardGET(req("/api/mobile/task-board"))).json();
    expect(h.listBoardGoals.mock.calls[0]![1]).toBeUndefined();
    expect(h.listBoardTasks.mock.calls[0]![0]).toEqual(parseTaskFilters({}, false, {}));
    expect(body.columns).toEqual(splitBySide(resolveAdminColumnOrder(h.boardColumnOrder)));
    expect(body.columns.doer.slice(0, 2)).toEqual(["done", "not_started"]);
  });

  it("an admin with no stored order gets the default admin columns; everyone else the curated list", async () => {
    h.auth = { ok: true, employee: ADMIN };
    expect((await (await boardGET(req("/api/mobile/task-board"))).json()).columns).toEqual(splitBySide(DEFAULT_ADMIN_COLUMN_ORDER));
    h.auth = { ok: true, employee: ME };
    h.boardColumnOrder = ["done"]; // an admin setting never reorders a non-admin's board
    expect((await (await boardGET(req("/api/mobile/task-board"))).json()).columns).toEqual(splitBySide(USER_COLUMN_ORDER));
  });

  it("returns the cards with the web card's late and overdue rules, goals with their column, and the filter options", async () => {
    const due = new Date("2026-11-01T06:30:00Z");
    h.listBoardTasks.mockResolvedValue([
      { id: "t1", taskNo: 1, title: "Open, past due", subject: null, client: "SYSCON", description: "d", status: "not_started", approvalStatus: null, priority: "imp_urgent", doerId: ME.id, doerName: "Asha", archived: false, dueAt: due, updatedAt: due, completedAt: null },
      { id: "t2", taskNo: 2, title: "Done late", subject: null, client: null, description: null, status: "done", approvalStatus: "approved", priority: "not_imp_not_urgent", doerId: ME.id, doerName: "Asha", archived: false, dueAt: due, updatedAt: due, completedAt: new Date("2026-11-05T06:30:00Z") },
      { id: "t3", taskNo: 3, title: "Due far ahead", subject: null, client: null, description: null, status: "initiated", approvalStatus: null, priority: "not_imp_not_urgent", doerId: null, doerName: null, archived: false, dueAt: new Date("2099-01-01T06:30:00Z"), updatedAt: due, completedAt: null },
    ]);
    h.listBoardGoals.mockResolvedValue([
      { id: "g1", employeeId: ME.id, employeeName: "Asha", weekStart: "2026-11-23", client: null, subject: null, priority: "imp_urgent", targetDone: "Ship it", pctDone: 40, kpi: false, incentive: false },
      { id: "g2", employeeId: ME.id, employeeName: "Asha", weekStart: "2026-11-23", client: null, subject: null, priority: "imp_urgent", targetDone: "Done one", pctDone: 100, kpi: false, incentive: false },
    ]);
    const body = await (await boardGET(req("/api/mobile/task-board"))).json();
    expect(body.today).toMatch(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
    const [t1, t2, t3] = body.tasks;
    expect(t1).toMatchObject({ id: "t1", overdue: true, late: false, dueAt: due.toISOString() });
    expect(t2).toMatchObject({ id: "t2", overdue: false, late: true, approvalStatus: "approved" });
    expect(t3).toMatchObject({ id: "t3", overdue: false, doerId: null });
    expect(body.goals.map((g: { column: string }) => g.column)).toEqual(["initiated", "done"]);
    expect(body.statusOptions.some((o: { value: string }) => o.value === "archived")).toBe(false);
    expect(body.statusOptions.some((o: { value: string }) => ["follow_up_1", "cancelled", "transferred"].includes(o.value))).toBe(false);
    expect(body.options.priorities).toEqual(Object.entries(PRIORITY_LABELS).map(([value, label]) => ({ value, label })));
    expect(body.options.employees).toEqual([{ id: "e1", name: "Asha" }]);
  });
});
