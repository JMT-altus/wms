import { WMS_BASE_URL } from '@/config';
import { AuthError } from '@/lib/auth-api';

/**
 * WMS Tasks for the phone — the same data and rules as the web Tasks page
 * (wms: app/(app)/tasks/page.tsx and components/tasks/*).
 *
 * Data (all checked by the server for the signed-in person):
 *   GET  /api/mobile/task-list?<the web page's query>  the list, filter options, status names
 *   GET  /api/mobile/task-detail/<id>                  one task, its timeline, what you may do
 *   POST /api/mobile/tasks/<id>/status                 change status (the web's own status rules)
 *   POST /api/mobile/tasks/<id>/comment                add a comment
 *   POST /api/mobile/tasks                             create a task (the web form's fields)
 *
 * Search, grouping, sorting, paging and the summary counts are worked out here
 * from the loaded rows, exactly as the web table does in the browser; the rules
 * below are copied from those web components.
 */

// ── Types: the web's TaskListRow (lib/types.ts), as JSON ───────────────────

export type TaskRow = {
  id: string;
  taskNo: number | null;
  title: string;
  subject: string | null;
  client: string | null;
  description: string | null;
  status: string;
  priority: string;
  doerId: string | null;
  doerName: string | null;
  doerDept: string | null;
  initiatorId: string;
  initiatorName: string | null;
  projectNodeId: string | null;
  projectName: string | null;
  createdAt: string;
  dueAt: string;
  revisedTargetDate: string | null;
  ageDays: number;
  archived: boolean;
  createdById: string | null;
  updatedAt: string;
  approvalStatus: string | null;
  firstReadAt: string | null;
  completedAt: string | null;
  approvedLate: boolean | null;
  /** Statuses this person may move the task to (the server's rule). */
  allowedTransitions: string[];
};

export type Option = { value: string; label: string };
export type StatusDisplay = Record<string, { label: string; color: string }>;

export type TaskList = {
  me: { id: string; isAdmin: boolean };
  filters: { start: string | null; end: string | null; assigneeMode: 'default' | 'all' | 'specific' | 'unassigned'; doerIds: string[]; statuses: string[]; archived: boolean };
  tasks: TaskRow[];
  statusDisplay: StatusDisplay;
  pendingStatuses: string[];
  statusOptions: Option[];
  approvalOptions: Option[];
  options: { employees: { id: string; name: string }[]; clients: string[]; departments: string[]; subjects: string[]; priorities: Option[] };
};

export type TaskDetail = {
  task: {
    id: string;
    taskNo: number | null;
    title: string;
    subject: string | null;
    client: string | null;
    description: string | null;
    notes: string | null;
    status: string;
    priority: string;
    /** The server's label (PRIORITY_LABELS), as the web shows it. */
    priorityLabel: string;
    approvalStatus: string | null;
    approvalLabel: string | null;
    dueAt: string | null;
    revisedTargetDate: string | null;
    createdAt: string | null;
    completedAt: string | null;
    updatedAt: string | null;
    archived: boolean;
    doerName: string | null;
    initiatorName: string | null;
    creatorName: string | null;
  };
  statusDisplay: StatusDisplay;
  allowedTransitions: string[];
  canComment: boolean;
  timeline: { id: string; actorName: string | null; eventType: string; note: string | null; fromValue: unknown; toValue: unknown; createdAt: string }[];
};

// ── Filters: the web filter bar's query (components/layout/filter-bar.tsx) ──

export type TaskFilters = {
  start: string;
  end: string;
  /** Picked doers. Empty = the scope below. */
  emp: string[];
  /** Non-admins only: "default" = My tasks, "all" = everything they may see (the web's emp=all). */
  scope: 'default' | 'all';
  clients: string[];
  departments: string[];
  priorities: string[];
  statuses: string[];
  approvals: string[];
  subjects: string[];
  due: string | null;
  /** The web's ?unread=1: open tasks not yet opened by the doer (narrowed on the loaded rows). */
  unread: boolean;
};

const todayIso = () => new Date().toISOString().slice(0, 10);
/** The web's defaults (lib/task-filters.ts): from 1 Jan 2026 to today. */
export const defaultTaskFilters = (): TaskFilters => ({
  start: '2026-01-01',
  end: todayIso(),
  emp: [],
  scope: 'default',
  clients: [],
  departments: [],
  priorities: [],
  statuses: [],
  approvals: [],
  subjects: [],
  due: null,
  unread: false,
});

/** The query string the web filter bar writes (its apply()). */
export function taskQuery(f: TaskFilters, isAdmin: boolean): string {
  const sp = new URLSearchParams();
  sp.set('start', f.start);
  sp.set('end', f.end);
  if (f.emp.length) sp.set('emp', f.emp.join(','));
  else if (!isAdmin && f.scope === 'all') sp.set('emp', 'all');
  if (f.due) sp.set('due', f.due);
  if (f.departments.length) sp.set('dept', f.departments.join(','));
  if (f.priorities.length) sp.set('prio', f.priorities.join(','));
  if (f.subjects.length) sp.set('subj', f.subjects.join(','));
  if (f.statuses.length) sp.set('status', f.statuses.join(','));
  if (f.clients.length) sp.set('client', f.clients.join(','));
  if (f.approvals.length) sp.set('approval', f.approvals.join(','));
  return sp.toString();
}

/** Filters from a WMS link such as "/tasks?emp=…&status=done,approved&unread=1" (the dashboard's links). */
export function filtersFromQuery(query: string, base: TaskFilters = defaultTaskFilters()): TaskFilters {
  const sp = new URLSearchParams(query.startsWith('?') ? query.slice(1) : query);
  const list = (k: string) => (sp.get(k) ?? '').split(',').filter(Boolean);
  const emp = sp.get('emp');
  return {
    ...base,
    start: sp.get('start') ?? base.start,
    end: sp.get('end') ?? base.end,
    emp: emp && emp !== 'all' && emp !== 'unassigned' ? emp.split(',').filter(Boolean) : [],
    scope: emp === 'all' ? 'all' : base.scope,
    clients: list('client'),
    departments: list('dept'),
    priorities: list('prio'),
    statuses: list('status'),
    approvals: list('approval'),
    subjects: list('subj'),
    due: sp.get('due'),
    unread: sp.get('unread') === '1',
  };
}

export const DUE_BUCKETS: Option[] = [
  { value: 'overdue', label: 'Overdue' },
  { value: 'o22', label: '22 or more days overdue' },
  { value: 'o15', label: '15 to 21 days overdue' },
  { value: 'o8', label: '8 to 14 days overdue' },
  { value: 'o4', label: '4 to 7 days overdue' },
  { value: 'o1', label: '1 to 3 days overdue' },
  { value: 'today', label: 'On Due Date (0 days)' },
  { value: 'b1', label: '1 to 3 days before due date' },
  { value: 'b4', label: '4 to 7 days before due date' },
  { value: 'b8', label: '8 or more days before due date' },
];

// ── Requests ───────────────────────────────────────────────────────────────

/** A WMS mobile API call with the signed-in person's token; errors become readable AuthErrors. */
export async function call<T>(path: string, idToken: string, init?: { method: 'POST'; body: unknown }): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${WMS_BASE_URL}${path}`, {
      method: init?.method ?? 'GET',
      headers: { Authorization: `Bearer ${idToken}`, ...(init ? { 'Content-Type': 'application/json' } : {}) },
      body: init ? JSON.stringify(init.body) : undefined,
    });
  } catch {
    throw new AuthError('Network hiccup. Check your connection and try again.', 'network');
  }
  let body: { error?: string; message?: string } & Record<string, unknown> = {};
  try {
    body = await res.json();
  } catch {
    // No JSON body.
  }
  if (res.ok) return body as T;
  if (res.status === 401) throw new AuthError('Your session has ended. Please sign in again.', 'unauthorised');
  if (res.status === 404) throw new AuthError('This task is not available to you, or it no longer exists.', 'not-found');
  if (res.status === 403) throw new AuthError(body.message || "You don't have permission to do that.", 'forbidden');
  if (res.status === 409) throw new AuthError(body.message || 'Someone changed this task just now. Reload it and try again.', 'stale');
  if (res.status === 429) throw new AuthError(body.error || 'Too many changes in a row. Wait a moment and try again.', 'rate-limited');
  // The server's own validation message, when it gave one.
  throw new AuthError(body.message || (typeof body.error === 'string' && body.error.length > 12 ? body.error : 'WMS could not do that just now. Try again.'), `http-${res.status}`);
}

export const fetchTaskList = (idToken: string, f: TaskFilters, isAdmin: boolean) => call<TaskList>(`/api/mobile/task-list?${taskQuery(f, isAdmin)}`, idToken);
export const fetchTaskDetail = (idToken: string, id: string) => call<TaskDetail>(`/api/mobile/task-detail/${encodeURIComponent(id)}`, idToken);
export const changeStatus = (idToken: string, id: string, status: string, expectedUpdatedAt: string, note?: string) =>
  call<{ ok: true; updatedAt: string }>(`/api/mobile/tasks/${encodeURIComponent(id)}/status`, idToken, { method: 'POST', body: { status, expectedUpdatedAt, note: note?.trim() || undefined } });
export const addComment = (idToken: string, id: string, body: string) => call<{ ok: true }>(`/api/mobile/tasks/${encodeURIComponent(id)}/comment`, idToken, { method: 'POST', body: { body } });
export const createTask = (idToken: string, input: { title: string; doerId: string; priority: string; dueDate: string; subject: string | null; description: string | null }) =>
  call<{ ok: true; id: string }>('/api/mobile/tasks', idToken, {
    method: 'POST',
    // The web form sends the chosen day at 12:00 UTC (new-task-form.tsx).
    body: { title: input.title, doerId: input.doerId, priority: input.priority, dueAt: new Date(`${input.dueDate}T12:00:00.000Z`).toISOString(), subject: input.subject, description: input.description },
  });

// ── Display rules copied from the web components ──────────────────────────

/** Status colour tokens (wms: app/globals.css --color-*). */
export const TONE_HEX: Record<string, { base: string; deep: string; bg: string }> = {
  blue: { base: '#3b82f6', deep: '#1d4ed8', bg: '#eff6ff' },
  green: { base: '#22c55e', deep: '#15803d', bg: '#ecfdf5' },
  amber: { base: '#f59e0b', deep: '#b45309', bg: '#fffbeb' },
  red: { base: '#E10600', deep: '#A80400', bg: '#fef2f2' },
  rose: { base: '#f43f5e', deep: '#be123c', bg: '#fff1f2' },
  purple: { base: '#a855f7', deep: '#7c3aed', bg: '#faf5ff' },
  yellow: { base: '#eab308', deep: '#a16207', bg: '#fefce8' },
  orange: { base: '#f97316', deep: '#c2410c', bg: '#fff7ed' },
  slate: { base: '#64748b', deep: '#334155', bg: '#f1f5f9' },
  brown: { base: '#92724e', deep: '#6b4a2b', bg: '#f6f1ea' },
  stone: { base: '#9ca3af', deep: '#6b7280', bg: '#f9fafb' },
  cyan: { base: '#06b6d4', deep: '#0e7490', bg: '#ecfeff' },
  tangerine: { base: '#ea580c', deep: '#9a3412', bg: '#fff7ed' },
  crimson: { base: '#b91c1c', deep: '#7f1d1d', bg: '#fef2f2' },
  pink: { base: '#ec4899', deep: '#be185d', bg: '#fdf2f8' },
};
export const toneOf = (d: StatusDisplay, status: string) => TONE_HEX[d[status]?.color ?? 'slate'] ?? TONE_HEX.slate!;
export const statusLabel = (d: StatusDisplay, status: string) => d[status]?.label ?? status;

/** The Initiator Status column's tones (the web's InlineApprovalCell). */
export const APPROVAL_TONE: Record<string, string> = { approved: 'green', not_approved: 'red', cancelled: 'stone', transferred: 'slate' };

/** The Tasks strip (task-list-page.tsx): Total, Not read, four workflow statuses, Done (+ Approved), Abandoned. */
export const WORKFLOW_PILL_STATUSES = ['not_started', 'initiated', 'follow_up', 'need_info'] as const;
export const ACCENTS: Record<string, string> = {
  total: '#64748b',
  notRead: '#7c3aed',
  not_started: '#4f46e5',
  initiated: '#f59e0b',
  follow_up: '#f97316',
  need_info: '#dc2626',
  done: '#059669',
  abandoned: '#0ea5e9',
};
export const isUnreadPending = (r: TaskRow, pending: Set<string>) => pending.has(r.status) && r.firstReadAt == null;
export function stripCounts(rows: TaskRow[], pending: Set<string>) {
  const byStatus: Record<string, number> = {};
  for (const r of rows) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
  return {
    total: rows.length,
    notRead: rows.filter((r) => isUnreadPending(r, pending)).length,
    done: rows.filter((r) => r.status === 'done' || r.status === 'approved').length,
    byStatus,
  };
}

/** The web table's search (task-table.tsx): number, task, subject, client, doer, initiator, status name. */
export function matchesSearch(r: TaskRow, query: string, d: StatusDisplay): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const qNum = q.replace(/^#/, '');
  if (r.taskNo != null && String(r.taskNo).includes(qNum)) return true;
  return [r.title, r.subject ?? '', r.client ?? '', r.doerName ?? '', r.initiatorName ?? '', statusLabel(d, r.status)].some((s) => s.toLowerCase().includes(q));
}

/** Group By (task-table.tsx GROUP_OPTIONS). */
export type GroupKey = 'none' | 'client' | 'subject' | 'status' | 'employee' | 'priority';
export const GROUP_OPTIONS: { key: GroupKey; label: string }[] = [
  { key: 'none', label: 'None' },
  { key: 'client', label: 'Client' },
  { key: 'subject', label: 'Subject' },
  { key: 'status', label: 'Status' },
  { key: 'employee', label: 'Employee' },
  { key: 'priority', label: 'Priority' },
];

/** Sortable columns (task-table.tsx), with the web's comparators. */
export type SortKey = 'taskNo' | 'client' | 'subject' | 'projectName' | 'title' | 'doerName' | 'initiatorName' | 'priority' | 'status' | 'approvalStatus' | 'createdAt' | 'dueAt' | 'ageDays';
export const effectiveDue = (r: { dueAt: string | null; revisedTargetDate: string | null }) => r.revisedTargetDate ?? r.dueAt;
export function sortRows(rows: TaskRow[], key: SortKey | null, dir: 'asc' | 'desc', order: { status: string[]; priority: string[]; approval: string[] }): TaskRow[] {
  if (!key) return rows;
  const m = dir === 'asc' ? 1 : -1;
  const rank = (list: string[], v: string | null) => (v == null ? Number.POSITIVE_INFINITY : list.indexOf(v) === -1 ? list.length : list.indexOf(v));
  const text = (v: string | null) => (v ?? '').toLowerCase();
  const time = (v: string | null) => (v ? new Date(v).getTime() : Number.POSITIVE_INFINITY);
  const cmp = (a: TaskRow, b: TaskRow): number => {
    switch (key) {
      case 'taskNo':
        return (a.taskNo ?? Number.POSITIVE_INFINITY) - (b.taskNo ?? Number.POSITIVE_INFINITY);
      case 'priority':
        return rank(order.priority, a.priority) - rank(order.priority, b.priority);
      case 'status':
        return rank(order.status, a.status) - rank(order.status, b.status);
      case 'approvalStatus':
        return rank(order.approval, a.approvalStatus) - rank(order.approval, b.approvalStatus);
      case 'createdAt':
        return time(a.createdAt) - time(b.createdAt);
      case 'dueAt':
        return time(effectiveDue(a)) - time(effectiveDue(b));
      case 'ageDays':
        return a.ageDays - b.ageDays;
      default:
        return text(a[key]).localeCompare(text(b[key]));
    }
  };
  return [...rows].sort((a, b) => cmp(a, b) * m);
}

/** The web's columns (task-table.tsx COLUMN_LABELS) and its default visibility (DEFAULT_COLUMN_VISIBILITY). */
export type FieldKey = 'taskNo' | 'client' | 'subject' | 'projectName' | 'title' | 'doerName' | 'initiatorName' | 'priority' | 'status' | 'approvalStatus' | 'createdAt' | 'dueAt' | 'ageDays';
export const FIELDS: { key: FieldKey; label: string }[] = [
  { key: 'taskNo', label: 'ID No.' },
  { key: 'client', label: 'Client' },
  { key: 'subject', label: 'Subject' },
  { key: 'projectName', label: 'Project' },
  { key: 'title', label: 'Task' },
  { key: 'doerName', label: 'Doer' },
  { key: 'initiatorName', label: 'Initiator' },
  { key: 'priority', label: 'Priority' },
  { key: 'status', label: 'Doer Status' },
  { key: 'approvalStatus', label: 'Initiator Status' },
  { key: 'createdAt', label: 'Created' },
  { key: 'dueAt', label: 'Due' },
  { key: 'ageDays', label: 'Age' },
];
export const DEFAULT_FIELDS: Record<FieldKey, boolean> = {
  taskNo: false,
  client: true,
  subject: true,
  projectName: false,
  title: true,
  doerName: true,
  initiatorName: true,
  priority: true,
  status: true,
  approvalStatus: true,
  createdAt: false,
  dueAt: true,
  ageDays: true,
};

export const PAGE_SIZES = [10, 25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 25;

/** "02/11/26" in India time. */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: '2-digit' }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')}`;
}
export const fmtDay = (ymd: string) => {
  const [y, m, d] = ymd.split('-');
  return y && m && d ? `${d}/${m}/${y.slice(2)}` : ymd;
};

/** Due line for an open task: overdue / due today / due in N days (India dates). */
export function dueState(r: { status: string; dueAt: string | null; revisedTargetDate: string | null }, pending: Set<string>): { text: string; tone: 'late' | 'today' | 'soon' | 'none' } {
  const due = effectiveDue(r);
  if (!due || !pending.has(r.status)) return { text: due ? fmtDate(due) : '', tone: 'none' };
  const day = (iso: string) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(iso));
  const diff = Math.round((Date.parse(day(due)) - Date.parse(day(new Date().toISOString()))) / 86_400_000);
  if (diff < 0) return { text: `${fmtDate(due)} · ${-diff}d overdue`, tone: 'late' };
  if (diff === 0) return { text: `${fmtDate(due)} · due today`, tone: 'today' };
  return { text: `${fmtDate(due)} · in ${diff}d`, tone: diff <= 2 ? 'soon' : 'none' };
}

/** A timeline event in words. */
export function eventText(e: TaskDetail['timeline'][number], d: StatusDisplay): string {
  const v = (x: unknown, k: string) => (x && typeof x === 'object' && k in (x as Record<string, unknown>) ? String((x as Record<string, unknown>)[k]) : null);
  switch (e.eventType) {
    case 'created':
      return 'Created the task';
    case 'status_changed': {
      const from = v(e.fromValue, 'status');
      const to = v(e.toValue, 'status');
      return `Changed status${from ? ` from ${statusLabel(d, from)}` : ''}${to ? ` to ${statusLabel(d, to)}` : ''}`;
    }
    case 'commented':
    case 'comment_added':
      return 'Commented';
    case 'reassigned':
      return 'Reassigned the task';
    case 'field_updated': {
      const f = v(e.toValue, 'field');
      return f ? `Updated ${f}` : 'Updated the task';
    }
    default:
      return e.eventType.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  }
}
