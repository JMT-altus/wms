import { WMS_BASE_URL } from '@/config';
import { AuthError } from '@/lib/auth-api';

/**
 * WMS dashboard for the phone — the same data and rules as the web dashboard
 * (wms: app/(app)/page.tsx and components/dashboard/*).
 *
 * Data: GET /api/mobile/wms-dashboard returns exactly what the web page's
 * loadDashboardData returns for the signed-in person (same filters, same
 * visibility), plus the status names. Nothing here recalculates server figures.
 * The few values the web page itself derives in the browser (team tabs, sorting,
 * the aging risk score, bar widths) are copied below from the web components
 * so both show the same thing.
 *
 * Filter options: GET /api/mobile/task-form (employees, subjects, priorities).
 */

// ── Types: the web's DashboardData (lib/types.ts), as JSON ────────────────

export type View = 'doer' | 'initiator';
export type KpiWithDelta = { current: number; previous: number; sparkline: number[] };

export const AGE_BUCKETS = [
  { id: '0-3', label: '0-3 days' },
  { id: '4-7', label: '4-7 days' },
  { id: '8-14', label: '8-14 days' },
  { id: '15-20', label: '15-20 days' },
  { id: '21-30', label: '21-30 days' },
  { id: '31-45', label: '31-45 days' },
  { id: '46-60', label: '46-60 days' },
  { id: '60+', label: '60+ days' },
] as const;
export type AgeBucketId = (typeof AGE_BUCKETS)[number]['id'];

export type StatusRow = {
  employeeId: string;
  employeeName: string;
  department: string;
  approved: number;
  notApproved: number;
  done: number;
  transferred: number;
  cancelled: number;
  pendingTotal: number;
  needHelp: number;
  followUp: number;
  initiated: number;
  notStarted: number;
  total: number;
  criticalCount: number;
};
export type TopPerformer = {
  employeeId: string;
  employeeName: string;
  department: string;
  doneCount: number;
  onTimeCount: number;
  avgTurnaroundDays: number | null;
  weeklySparkline: number[];
  rank: number;
};
export type AgingRow = {
  employeeId: string;
  employeeName: string;
  department?: string;
  buckets: Record<AgeBucketId, number>;
  total: number;
};
export type HeatmapCellTask = { id: string; title: string; status: string; priority: string; ageDays: number };
export type OverdueRow = {
  employeeId: string;
  name: string;
  department: string;
  overdue: number;
  oldestDays: number;
  avgDays: number;
  delivered: number;
  onTimePct: number | null;
  b15: number;
  b8: number;
  b4: number;
  b1: number;
};
export type SentBackRow = {
  employeeId: string;
  name: string;
  department: string;
  sentBack: number;
  total: number;
  pct: number;
  b15: number;
  b8: number;
  b4: number;
  b1: number;
};
export type DeliveryBucket = { key: string; label: string; count: number };
export type Delivery = {
  lateBuckets: DeliveryBucket[];
  onTimeBuckets: DeliveryBucket[];
  lateTotal: number;
  onBeforeTotal: number;
  onTimePct: number;
  noComparableDate: number;
};
export type DelegationRow = {
  employeeId: string;
  name: string;
  directReports: number;
  delegated: number;
  completed: number;
  completedPct: number;
  overdue: number;
  sentBack: number;
};
export type WhoCreatesRow = { employeeId: string; name: string; forOthers: number; forSelf: number; total: number; sharePct: number };
export type PullUpRow = { employeeId: string; name: string; overdue: number; late: number; sentBack: number; onTimePct: number | null; score: number };
export type LateDelivery = { id: string; title: string; client: string | null; assignee: string; daysLate: number; dueAt: string; completedAt: string };

export type Dashboard = {
  kpis: { total: KpiWithDelta; pending: KpiWithDelta; notStarted: KpiWithDelta; needHelp: KpiWithDelta; done: KpiWithDelta; notApproved: KpiWithDelta };
  summaryPills: { notRead: number; initiated: number; followUp: number; abandoned: number };
  statusTable: StatusRow[];
  topPerformers: TopPerformer[];
  agingTable: AgingRow[];
  agingHeatmapData: {
    byCell: Record<string, Record<string, HeatmapCellTask[]>>;
    hiddenByCell: Record<string, Record<string, number>>;
  };
  insights: {
    overdueByPerson: OverdueRow[];
    sentBack: SentBackRow[];
    delivery: Delivery;
    delegationScorecard: DelegationRow[];
    whoCreatesWork: WhoCreatesRow[];
    pullUp: PullUpRow[];
  };
  lateDeliveries: { tasks: LateDelivery[]; hidden: number };
  statusLabels: Record<string, string>;
  generatedAt: string;
};

// ── Filters: the web dashboard's query string (lib/filters.ts) ────────────

export type Filters = {
  view: View;
  start: string; // yyyy-mm-dd
  end: string; // yyyy-mm-dd
  employeeIds: string[];
  departments: string[];
  priorities: string[];
  subjects: string[];
  due: string | null;
};

/** The web's due-date filter (lib/due-buckets.ts). */
export const DUE_BUCKETS = [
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
] as const;

const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** The web's default range when none is chosen: the last 30 days up to now. */
export function defaultFilters(now: Date = new Date()): Filters {
  return {
    view: 'doer',
    start: isoDay(new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000)),
    end: isoDay(now),
    employeeIds: [],
    departments: [],
    priorities: [],
    subjects: [],
    due: null,
  };
}

/** Date presets for the range picker (the web picker lets any range be chosen; these are shortcuts). */
export function presetRange(key: 'today' | '7' | '30' | '90' | 'thisMonth' | 'lastMonth', now: Date = new Date()): { start: string; end: string } {
  const day = 24 * 60 * 60 * 1000;
  if (key === 'today') return { start: isoDay(now), end: isoDay(now) };
  if (key === 'thisMonth') return { start: isoDay(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))), end: isoDay(now) };
  if (key === 'lastMonth') {
    const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
    return { start: isoDay(first), end: isoDay(last) };
  }
  return { start: isoDay(new Date(now.getTime() - Number(key) * day)), end: isoDay(now) };
}

/** Same encoding as the web's filtersToSearchString. */
export function toQuery(f: Filters): string {
  const sp = new URLSearchParams();
  sp.set('start', f.start);
  sp.set('end', f.end);
  if (f.employeeIds.length) sp.set('emp', f.employeeIds.join(','));
  if (f.view !== 'doer') sp.set('view', f.view);
  if (f.departments.length) sp.set('dept', f.departments.join(','));
  if (f.priorities.length) sp.set('prio', f.priorities.join(','));
  if (f.subjects.length) sp.set('subj', f.subjects.join(','));
  if (f.due) sp.set('due', f.due);
  return sp.toString();
}

export function activeFilterCount(f: Filters): number {
  return [f.employeeIds.length, f.departments.length, f.priorities.length, f.subjects.length, f.due ? 1 : 0].filter((n) => n > 0).length;
}

// ── Requests ───────────────────────────────────────────────────────────────

async function getJson<T>(path: string, idToken: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${WMS_BASE_URL}${path}`, { headers: { Authorization: `Bearer ${idToken}` } });
  } catch {
    throw new AuthError('Network hiccup. Check your connection and try again.', 'network');
  }
  if (res.status === 401) throw new AuthError('Your session has ended. Please sign in again.', 'unauthorised');
  if (res.status === 403) throw new AuthError('You do not have access to the WMS dashboard.', 'forbidden');
  if (!res.ok) throw new AuthError('WMS could not be reached just now. Try again.', `http-${res.status}`);
  return (await res.json()) as T;
}

export const fetchDashboard = (idToken: string, f: Filters) => getJson<Dashboard>(`/api/mobile/wms-dashboard?${toQuery(f)}`, idToken);

export type FilterOptions = {
  employees: { id: string; name: string }[];
  subjects: string[];
  priorities: { value: string; label: string }[];
};
export async function fetchFilterOptions(idToken: string): Promise<FilterOptions> {
  const r = await getJson<{ employees: { id: string; name: string }[]; subjects: string[]; priorities: { value: string; label: string }[] }>('/api/mobile/task-form', idToken);
  return { employees: r.employees.map((e) => ({ id: e.id, name: e.name })), subjects: r.subjects, priorities: r.priorities };
}

// ── Display rules copied from the web components ──────────────────────────

/** Team tabs: people grouped by department, "Others" last (status-table.tsx and siblings). */
export function teamsOf(departments: (string | undefined)[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const d of departments) {
    const name = (d ?? '').trim() || 'Others';
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()].sort(([a], [b]) => (a === 'Others' ? 1 : b === 'Others' ? -1 : a.localeCompare(b)));
}
export const teamOf = (d: string | undefined) => (d ?? '').trim() || 'Others';

export type Sort<K extends string> = { key: K; dir: 'asc' | 'desc' };
/** The web's toggle: same column flips direction; a new column starts descending (names ascending). */
export function nextSort<K extends string>(cur: Sort<K>, key: K, nameKey: K): Sort<K> {
  return cur.key === key ? { key, dir: cur.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === nameKey ? 'asc' : 'desc' };
}

/** Aging heatmap colours, weights and risk score (aging-heatmap.tsx). */
export const BUCKET_COLOR: Record<AgeBucketId, { fill: string; deep: string; tint: string; light: string }> = {
  '0-3': { fill: '#86efac', deep: '#15803d', tint: '#dcfce7', light: '#bbf7d0' },
  '4-7': { fill: '#4ade80', deep: '#15803d', tint: '#d1fae5', light: '#86efac' },
  '8-14': { fill: '#bef264', deep: '#65a30d', tint: '#ecfccb', light: '#d9f99d' },
  '15-20': { fill: '#fcd34d', deep: '#b45309', tint: '#fef3c7', light: '#fde68a' },
  '21-30': { fill: '#fb923c', deep: '#c2410c', tint: '#ffedd5', light: '#fdba74' },
  '31-45': { fill: '#f87171', deep: '#b91c1c', tint: '#fee2e2', light: '#fca5a5' },
  '46-60': { fill: '#ef4444', deep: '#991b1b', tint: '#fecaca', light: '#f87171' },
  '60+': { fill: '#b91c1c', deep: '#7f1d1d', tint: '#fecaca', light: '#ef4444' },
};
const BUCKET_WEIGHT: Record<AgeBucketId, number> = { '0-3': 1, '4-7': 2, '8-14': 3, '15-20': 5, '21-30': 7, '31-45': 10, '46-60': 14, '60+': 20 };
export const CRITICAL_BUCKETS: AgeBucketId[] = ['31-45', '46-60', '60+'];
export function riskScore(row: AgingRow): number {
  if (row.total === 0) return 0;
  const weighted = AGE_BUCKETS.reduce((s, b) => s + (row.buckets[b.id] ?? 0) * BUCKET_WEIGHT[b.id], 0);
  return Math.round(((weighted / row.total - 1) / 19) * 100);
}
export const criticalOf = (row: AgingRow) => CRITICAL_BUCKETS.reduce((s, k) => s + (row.buckets[k] ?? 0), 0);
export function riskTone(score: number) {
  return score >= 60 ? { bg: '#FEE2E2', fg: '#991B1B' } : score >= 35 ? { bg: '#FEF3C7', fg: '#92400E' } : { bg: '#DCFCE7', fg: '#166534' };
}

/** Delivery vs Due Date colours (delivery-vs-due.tsx). */
export const DELIVERY_TONES: Record<string, { fill: string; chip: string; chipText: string; outline?: boolean }> = {
  o22: { fill: '#6d28a8', chip: '#6d28a8', chipText: '#fff' },
  o15: { fill: '#7f1d1d', chip: '#7f1d1d', chipText: '#fff' },
  o8: { fill: '#dc2626', chip: '#dc2626', chipText: '#fff' },
  o4: { fill: '#f97316', chip: '#f97316', chipText: '#fff' },
  o1: { fill: '#fbbf24', chip: '#fbbf24', chipText: '#422006' },
  today: { fill: '#ffffff', chip: '#ffffff', chipText: '#0f172a', outline: true },
  b1: { fill: '#38bdf8', chip: '#38bdf8', chipText: '#fff' },
  b4: { fill: '#2563eb', chip: '#2563eb', chipText: '#fff' },
  b8: { fill: '#059669', chip: '#059669', chipText: '#fff' },
};

/** Status by Doer tones (globals.css --color-*). */
export const TONE = {
  green: { deep: '#15803d', base: '#22c55e' },
  red: { deep: '#A80400', base: '#E10600' },
  amber: { deep: '#b45309', base: '#f59e0b' },
  blue: { deep: '#1d4ed8', base: '#3b82f6' },
  purple: { deep: '#7c3aed', base: '#a855f7' },
} as const;

/** Summary pills (kpi-strip.tsx): label, colours, the task list each opens. */
export function summaryPills(d: Dashboard) {
  return [
    { key: 'total', label: 'Total', hue: '#64748b', deep: '#334155', href: '/tasks', value: d.kpis.total.current },
    { key: 'notRead', label: 'Not read', hue: '#7c3aed', deep: '#5b21b6', href: '/tasks?unread=1', value: d.summaryPills.notRead },
    { key: 'notStarted', label: 'Not started', hue: '#4f46e5', deep: '#3730a3', href: '/tasks?status=not_started', value: d.kpis.notStarted.current },
    { key: 'initiated', label: 'Initiated', hue: '#f59e0b', deep: '#92400e', href: '/tasks?status=initiated', value: d.summaryPills.initiated },
    { key: 'followUp', label: 'Follow up', hue: '#f97316', deep: '#9a3412', href: '/tasks?status=follow_up', value: d.summaryPills.followUp },
    { key: 'needInfo', label: 'Need info', hue: '#ef4444', deep: '#991b1b', href: '/tasks?status=need_info', value: d.kpis.needHelp.current },
    { key: 'done', label: 'Done', hue: '#059669', deep: '#065f46', href: '/tasks?status=done,approved', value: d.kpis.done.current },
    { key: 'abandoned', label: 'Abandoned', hue: '#0ea5e9', deep: '#075985', href: '/tasks?status=abandoned', value: d.summaryPills.abandoned },
  ];
}

/** "02/11/26" in India time, as the web's fmtDate. */
export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', day: '2-digit', month: '2-digit', year: '2-digit' }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('day')}/${get('month')}/${get('year')}`;
}
/** "28/10/26" from a yyyy-mm-dd filter date. */
export function fmtDay(ymd: string): string {
  const [y, m, d] = ymd.split('-');
  return y && m && d ? `${d}/${m}/${y.slice(2)}` : ymd;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('') || '?';

/** A section's report as plain text, with the same columns as the web's PDF report. */
export function reportText(title: string, subtitle: string, columns: string[], rows: string[][]): string {
  const lines = [title, subtitle, '', columns.join(' | '), ...rows.map((r) => r.join(' | '))];
  return lines.join('\n');
}
