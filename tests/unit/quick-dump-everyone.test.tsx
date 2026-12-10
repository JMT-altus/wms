// @vitest-environment jsdom
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// Quick Dump is offered to EVERYONE who can open New Task (not only the old two-address allowlist), and a person who is
// not an admin can find and finish their own dumps: the Kanban's Unassigned column shows them their own open dumps
// (and nobody else's). The Import shortcut is unchanged: admins only. The server side (who may dump, who may complete
// a pool task, what the pages hand over) is proved on a real database in
// tests/integration/quick-dump-everyone.db.test.ts.
const h = vi.hoisted(() => ({
  query: "",
  me: null as null | { id: string; name: string; email: string; isAdmin: boolean; isActive: boolean },
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/tasks/kanban",
}));
vi.mock("@/app/(app)/tasks/actions", () => ({
  quickDumpTasks: vi.fn(async () => ({ ok: true, count: 1 })),
  setTaskStatus: vi.fn(),
  setTaskApprovalStatus: vi.fn(),
  archiveTask: vi.fn(),
  unarchiveTask: vi.fn(),
}));
vi.mock("@/app/(admin)/admin/settings/actions", () => ({ setBoardColumnOrder: vi.fn() }));
vi.mock("@/lib/toast", () => ({ fireToast: vi.fn() }));
vi.mock("@/components/tasks/task-search-context", () => ({
  useTaskSearch: () => ({ query: h.query }),
}));
// The New Task form and the Import popup are out of scope here; stubbed by name.
vi.mock("@/components/tasks/new-task-form", () => ({ NewTaskForm: function NewTaskForm() { return null; } }));
vi.mock("@/components/tasks/task-import", () => ({ TaskImport: function TaskImport() { return null; } }));
vi.mock("@/components/layout/header", () => ({ DashboardHeader: function DashboardHeader() { return null; } }));
// The server entry points' data (none of it matters to who sees Quick Dump).
vi.mock("@/lib/auth/current", () => ({
  getCurrentEmployee: async () => h.me,
  requireUser: async () => {
    if (!h.me) throw new Error("Unauthorized");
    return h.me;
  },
}));
vi.mock("@/lib/queries/employees", () => ({ listEmployees: async () => [] }));
vi.mock("@/lib/queries/clients", () => ({ listActiveClientNames: async () => [] }));
vi.mock("@/lib/queries/subjects", () => ({ listActiveSubjectNames: async () => [] }));
vi.mock("@/lib/queries/projects", () => ({ listProjectNodeOptions: async () => [] }));
vi.mock("@/lib/queries/departments", () => ({ listActiveDepartments: async () => [] }));
vi.mock("@/lib/queries/tasks", () => ({ getTaskById: async () => null }));

import { NewTaskDialog } from "@/components/tasks/new-task-dialog";
import { KanbanBoard } from "@/components/tasks/kanban-board";
import { NewTaskTrigger } from "@/components/header/new-task-trigger";
import NewTaskPage from "@/app/(app)/tasks/new/page";
import { quickDumpTasks } from "@/app/(app)/tasks/actions";
import { DEFAULT_ADMIN_COLUMN_ORDER, USER_COLUMN_ORDER } from "@/lib/kanban-columns";
import { TASK_STATUSES } from "@/db/enums";
import type { BoardTask } from "@/lib/queries/tasks";

const labels = Object.fromEntries(TASK_STATUSES.map((s) => [s, s])) as never;
const tones = Object.fromEntries(TASK_STATUSES.map((s) => [s, "blue"])) as never;

// jsdom has no ResizeObserver; Radix's tooltip measures with it.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;

beforeEach(() => {
  // The first-time "press N" hint would pop over the dialog; mark it seen.
  window.localStorage.setItem("vp_seen_new_task_hint", "1");
});
afterEach(() => {
  cleanup();
  h.query = "";
  h.me = null;
  vi.mocked(quickDumpTasks).mockClear();
  window.localStorage.clear();
});

function openNewTask(isAdmin: boolean) {
  render(
    <NewTaskDialog employees={[]} clients={[]} subjects={[]} defaultInitiatorId="me-id" isAdmin={isAdmin} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "New task (shortcut: N)" }));
  return screen.getByRole("dialog");
}

describe("New Task modal: Quick Dump for everyone, Import for admins", () => {
  it("someone who is not an admin gets Quick Dump, and no Import anywhere", () => {
    const dialog = openNewTask(false);
    expect(within(dialog).getByRole("button", { name: "Quick Dump" })).toBeTruthy();
    expect(within(dialog).queryByRole("button", { name: "Import" })).toBeNull();
    // The header shortcut sits behind the open modal (aria-hidden), so look past that.
    expect(screen.queryByRole("button", { name: "Import tasks", hidden: true })).toBeNull();
  });

  it("an admin gets both Quick Dump and Import (unchanged)", () => {
    const dialog = openNewTask(true);
    expect(within(dialog).getByRole("button", { name: "Quick Dump" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: "Import" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Import tasks", hidden: true })).toBeTruthy();
  });

  it("Quick Dump opens the capture box and saves a task (Personal by default)", async () => {
    const dialog = openNewTask(false);
    fireEvent.click(within(dialog).getByRole("button", { name: "Quick Dump" }));
    const box = await screen.findByPlaceholderText("e.g. Chase Sharma Traders payment…");
    expect(screen.getByRole("heading", { name: "Quick Dump" })).toBeTruthy();
    fireEvent.change(box, { target: { value: "Call the bank about the overdraft" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await waitFor(() => expect(quickDumpTasks).toHaveBeenCalledWith(["Call the bank about the overdraft"], "private"));
    expect(await screen.findByText(/Added this session/)).toBeTruthy();
  });
});

const card = (id: string, title: string, doerId: string | null): BoardTask => ({
  id,
  taskNo: null,
  title,
  subject: null,
  client: null,
  description: null,
  status: "dont_know",
  approvalStatus: null,
  priority: "not_imp_not_urgent",
  doerId,
  doerName: doerId ? "Asha Rao" : null,
  archived: false,
  dueAt: new Date("2026-12-16T00:00:00Z"),
  updatedAt: new Date("2026-12-09T00:00:00Z"),
  completedAt: null,
});
const mine = card("p1", "Chase the transport invoice", null);
const assigned = card("a1", "Fix the invoice", "me-id");
const someoneElsesDump = card("p2", "Someone else's Everyone dump", null);

function board(props: { isAdmin: boolean; tasks: BoardTask[]; ownPool?: BoardTask[] }) {
  return render(
    <KanbanBoard
      tasks={props.tasks}
      goals={[]}
      labels={labels}
      tones={tones}
      isAdmin={props.isAdmin}
      ownPool={props.ownPool}
      today="2026-12-09"
      columnOrder={props.isAdmin ? DEFAULT_ADMIN_COLUMN_ORDER : USER_COLUMN_ORDER}
    />,
  );
}

describe("Kanban Unassigned column", () => {
  it("someone who is not an admin sees their own open dumps there", () => {
    board({ isAdmin: false, tasks: [assigned], ownPool: [mine] });
    expect(screen.getByText("Unassigned")).toBeTruthy();
    expect(screen.getByText("Chase the transport invoice")).toBeTruthy();
    expect(screen.getByText("Open a card to assign it to someone.")).toBeTruthy();
  });

  it("…and nobody else's, even an Everyone dump that happens to be on their board", () => {
    board({ isAdmin: false, tasks: [assigned, someoneElsesDump], ownPool: [mine] });
    expect(screen.getByText("Chase the transport invoice")).toBeTruthy();
    expect(screen.queryByText("Someone else's Everyone dump")).toBeNull();
  });

  it("with no dumps of their own, their board is as before: no Unassigned column", () => {
    board({ isAdmin: false, tasks: [assigned, someoneElsesDump], ownPool: [] });
    expect(screen.queryByText("Unassigned")).toBeNull();
    expect(screen.queryByText("Someone else's Everyone dump")).toBeNull();
  });

  it("the search box narrows their pool like every other column", () => {
    h.query = "overdraft";
    board({ isAdmin: false, tasks: [assigned], ownPool: [mine] });
    expect(screen.getByText("Unassigned")).toBeTruthy();
    expect(screen.queryByText("Chase the transport invoice")).toBeNull();
  });

  it("an admin's column is unchanged: always there, the whole pool from the board", () => {
    board({ isAdmin: true, tasks: [assigned, someoneElsesDump, mine] });
    expect(screen.getByText("Unassigned")).toBeTruthy();
    expect(screen.getByText("Someone else's Everyone dump")).toBeTruthy();
    expect(screen.getByText("Chase the transport invoice")).toBeTruthy();
    cleanup();
    board({ isAdmin: true, tasks: [assigned] });
    expect(screen.getByText("No unassigned tasks. Quick-dumped tasks land here.")).toBeTruthy();
  });
});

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

describe("the server entry points no longer gate Quick Dump", () => {
  const plain = { id: "plain-id", name: "Plain User", email: "plain@example.test", isAdmin: false, isActive: true };

  it("the header's New Task hands the dialog no Quick Dump flag, only isAdmin for Import", async () => {
    h.me = plain;
    const props = find(await NewTaskTrigger(), "NewTaskDialog");
    expect(props).not.toBeNull();
    expect(props).not.toHaveProperty("canQuickDump");
    expect(props!.isAdmin).toBe(false);
  });

  it("the /tasks/new page shows Quick Dump to someone who is not an admin", async () => {
    h.me = plain;
    const page = await NewTaskPage({ searchParams: Promise.resolve({}) });
    expect(find(page, "QuickDumpDialog")).not.toBeNull();
  });
});
