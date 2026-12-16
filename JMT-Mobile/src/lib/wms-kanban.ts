import { call, taskQuery, TONE_HEX, type Option, type StatusDisplay, type TaskFilters, type TaskList } from '@/lib/wms-tasks';

/**
 * WMS Kanban for the phone — the same board as the web Kanban page
 * (wms: app/(app)/tasks/kanban/page.tsx and components/tasks/kanban-board.tsx).
 *
 * Data (checked by the server for the signed-in person):
 *   GET /api/mobile/task-board?<the web Kanban's query>  cards, weekly goals, columns, filter options
 * Moving a card to another status uses the existing status endpoint
 * (POST /api/mobile/tasks/<id>/status), which runs the same rule as a drop on
 * the web board. The bucketing, search and "Show more" below are copied from
 * the web board, which also does them in the browser.
 */

/** The synthetic columns (wms: lib/kanban-columns.ts). */
export const ARCHIVE_COL = '__archived__';
export const UNASSIGNED_COL = '__unassigned__';

export type Side = 'doer' | 'initiator';

export type BoardTask = {
  id: string;
  taskNo: number | null;
  title: string;
  subject: string | null;
  client: string | null;
  description: string | null;
  status: string;
  approvalStatus: string | null;
  priority: string;
  doerId: string | null;
  doerName: string | null;
  archived: boolean;
  dueAt: string;
  updatedAt: string;
  completedAt: string | null;
  /** Completed after its due day (the web's "Late" badge). */
  late: boolean;
  /** Past its due day and not done (the web due chip's "· overdue"). */
  overdue: boolean;
};

export type BoardGoal = {
  id: string;
  employeeId: string;
  employeeName: string;
  weekStart: string;
  client: string | null;
  subject: string | null;
  priority: string;
  targetDone: string | null;
  pctDone: number;
  kpi: boolean;
  incentive: boolean;
  /** The status column the goal sits in, from its % done (the web's goalColumn). */
  column: string;
};

export type Board = {
  me: { id: string; isAdmin: boolean };
  filters: { start: string | null; end: string | null; assigneeMode: string; doerIds: string[]; statuses: string[] };
  today: string;
  /** The board's columns in order, split into its two halves. */
  columns: { doer: string[]; initiator: string[] };
  tasks: BoardTask[];
  goals: BoardGoal[];
  statusDisplay: StatusDisplay;
  statusOptions: Option[];
  options: TaskList['options'];
};

/** The Kanban filter bar's query: the Tasks bar's, without the Due and Initiator Status chips (the Kanban has neither). */
export const boardQuery = (f: TaskFilters, isAdmin: boolean) => taskQuery({ ...f, due: null, approvals: [] }, isAdmin);
export const fetchBoard = (idToken: string, f: TaskFilters, isAdmin: boolean) => call<Board>(`/api/mobile/task-board?${boardQuery(f, isAdmin)}`, idToken);

/** The board's search box: number, task, description, subject, client, doer (kanban-board.tsx). */
export function matchesBoardSearch(t: BoardTask, q: string): boolean {
  const query = q.trim().toLowerCase();
  if (!query) return true;
  return [t.title, t.description, t.subject, t.client, t.doerName, t.taskNo != null ? `#${t.taskNo}` : null].some((v) => v != null && v.toLowerCase().includes(query));
}
export function matchesGoalSearch(g: BoardGoal, q: string): boolean {
  const query = q.trim().toLowerCase();
  if (!query) return true;
  return [g.targetDone, g.client, g.subject, g.employeeName].some((v) => v != null && v.toLowerCase().includes(query));
}

/**
 * A column's cards (kanban-board.tsx columnTasks). Each half buckets by its own
 * field: the Doer half by status, the Initiator half by the ruling
 * (approval status), so a ruled task appears once in each half. Archived cards
 * live only in Archived; ownerless pool tasks only in Unassigned.
 */
export function columnTasks(tasks: BoardTask[], col: string, side: Side): BoardTask[] {
  if (col === ARCHIVE_COL) return tasks.filter((t) => t.archived);
  if (col === UNASSIGNED_COL) return tasks.filter((t) => !t.archived && t.doerId == null);
  if (side === 'initiator') return tasks.filter((t) => !t.archived && t.approvalStatus === col && t.doerId != null);
  return tasks.filter((t) => !t.archived && t.status === col && t.doerId != null);
}
/** A column's weekly-goal cards (never in Archived or Unassigned). */
export const columnGoals = (goals: BoardGoal[], col: string) => (col === ARCHIVE_COL || col === UNASSIGNED_COL ? [] : goals.filter((g) => g.column === col));

/** Cards shown per column before "Show more"; each tap shows 10 more (the web's COL_STEP). */
export const COL_STEP = 10;

/** A column's colours: the status's own tone; Archived slate; Unassigned amber (accentFor in kanban-board.tsx). */
export function columnTone(col: string, d: StatusDisplay): { base: string; deep: string; bg: string } {
  if (col === ARCHIVE_COL) return { base: '#94a3b8', deep: '#64748b', bg: '#f1f5f9' };
  if (col === UNASSIGNED_COL) return TONE_HEX.amber!;
  return TONE_HEX[d[col]?.color ?? 'slate'] ?? TONE_HEX.slate!;
}
export const columnLabel = (col: string, d: StatusDisplay) => (col === ARCHIVE_COL ? 'Archived' : col === UNASSIGNED_COL ? 'Unassigned' : (d[col]?.label ?? col));

/** The two halves' banners (SIDE_TONE and their captions in kanban-board.tsx). */
export const SIDES: Record<Side, { label: string; caption: string; tone: string }> = {
  doer: { label: 'Doer status', caption: 'what the person doing it reports', tone: '#0891B2' },
  initiator: { label: 'Initiator status', caption: 'the ruling on it, and the way off the board', tone: '#7C3AED' },
};

/** The priority chip's colour (PRIORITY_TONE in kanban-board.tsx); Normal stays grey. */
const PRIORITY_TONE: Record<string, string> = { imp_urgent: 'red', imp_not_urgent: 'amber', not_imp_urgent: 'orange', not_imp_not_urgent: 'slate' };
export const priorityTone = (p: string) => PRIORITY_TONE[p] ?? 'slate';

/** The doer's first name, as the web card shows it. */
export const firstName = (name: string) => name.split(/\s+/)[0] ?? name;
