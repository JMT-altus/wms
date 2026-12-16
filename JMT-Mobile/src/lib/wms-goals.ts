import { AuthError } from '@/lib/auth-api';
import { call, type Option } from '@/lib/wms-tasks';

/**
 * WMS Weekly Goals for the phone — the same planner and Performance Dashboard
 * as the web (wms: app/(app)/weekly-goals/*, components/weekly-goals/*).
 *
 * Data (checked by the server for the signed-in person):
 *   GET  /api/mobile/weekly-goals?week=&emp=        the week's goals, the person's criteria, the team list (admins)
 *   POST /api/mobile/weekly-goals                   add a goal (the web's Add row)
 *   POST /api/mobile/weekly-goals/<id>              edit · pct · carry-over · delete · incentive (the web board's actions)
 *   GET  /api/mobile/weekly-goals/performance       the Performance Dashboard
 * The writes run the same code as the web actions, so who may change what, the
 * Monday week and the messages are the web's. Weeks are worked out by the server.
 */

export type GoalRow = {
  id: string;
  employeeId: string;
  employeeName: string;
  weekStart: string;
  position: number;
  client: string | null;
  subject: string | null;
  priority: string;
  incentive: boolean;
  incentiveAmount: number;
  kpi: boolean;
  targetDone: string | null;
  pctDone: number;
  pctUpdatedAt: string | null;
  explanation: string | null;
  linkUrl: string | null;
  carriedFromId: string | null;
  updatedAt: string;
  /** The goal's owner or an admin (the server's rule). */
  canEdit: boolean;
};

export type GoalsWeek = {
  me: { id: string; isAdmin: boolean };
  week: { start: string; end: string; label: string; prev: string; next: string; thisWeek: string; isCurrent: boolean };
  /** "all" (an admin's whole-team view) or the employee in view. */
  scope: string;
  employees: { id: string; name: string }[];
  rows: GoalRow[];
  criteria: { employeeId: string; name: string; criteria: string | null; kra: string | null; isSomeoneElse: boolean } | null;
  canAdd: boolean;
  clientOptions: string[];
  subjectOptions: string[];
  priorities: Option[];
};

export type Ranking = { employeeId: string; employeeName: string; goals: number; completed: number; avgPct: number };
export type Star = { employeeId: string; employeeName: string; tasksDone: number; goalsDone: number; onTimePct: number; goalsAvgPct: number; presentDays: number; incentivesWon: number; score: number };
export type Period = 'week' | 'month' | 'year';
export type Performance = {
  me: { id: string; isAdmin: boolean };
  trendScope: string;
  trend: { weekStart: string; avgPct: number; goals: number; label: string }[];
  rankings: Record<Period, Ranking[]>;
  performers: Record<Period, Ranking | null>;
  starOfMonth: Star | null;
};

/** The goal endpoints answer 404 with the web's own "Goal not found". */
async function goalCall<T>(path: string, idToken: string, init?: { method: 'POST'; body: unknown }): Promise<T> {
  try {
    return await call<T>(path, idToken, init);
  } catch (e) {
    if (e instanceof AuthError && e.code === 'not-found') throw new AuthError('Goal not found. It may have been deleted — pull down to refresh.', 'not-found');
    throw e;
  }
}

export function fetchGoals(idToken: string, week: string | null, emp: string | null) {
  const sp = new URLSearchParams();
  if (week) sp.set('week', week);
  if (emp) sp.set('emp', emp);
  return goalCall<GoalsWeek>(`/api/mobile/weekly-goals?${sp}`, idToken);
}
export const fetchPerformance = (idToken: string) => goalCall<Performance>('/api/mobile/weekly-goals/performance', idToken);

export type GoalFields = { client: string | null; subject: string | null; priority: string; incentive: boolean; kpi: boolean; targetDone: string | null; explanation?: string | null; linkUrl?: string | null };
export const createGoal = (idToken: string, employeeId: string, weekStart: string, f: GoalFields) =>
  goalCall<{ ok: true; id: string }>('/api/mobile/weekly-goals', idToken, { method: 'POST', body: { employeeId, weekStart, ...f } });
const goalOp = (idToken: string, id: string, body: Record<string, unknown>) => goalCall<{ ok: true; id?: string }>(`/api/mobile/weekly-goals/${encodeURIComponent(id)}`, idToken, { method: 'POST', body });
export const editGoal = (idToken: string, id: string, patch: Partial<GoalFields>) => goalOp(idToken, id, { op: 'edit', ...patch });
export const setGoalPct = (idToken: string, id: string, pctDone: number) => goalOp(idToken, id, { op: 'pct', pctDone });
/** The web's carry-over: progress is kept only when the goal was part-done. */
export const carryOverGoal = (idToken: string, row: GoalRow) => goalOp(idToken, row.id, { op: 'carry-over', keepProgress: row.pctDone > 0 && row.pctDone < 100 });
export const deleteGoal = (idToken: string, id: string) => goalOp(idToken, id, { op: 'delete' });
export const setGoalIncentive = (idToken: string, id: string, incentive: boolean, amount: number) => goalOp(idToken, id, { op: 'incentive', incentive, amount });

// ── Display rules copied from the web board (weekly-goals-board.tsx) ───────

/** Priority chip colours (the board's PRIORITY_TONE). */
const PRIORITY_TONE: Record<string, string> = { imp_urgent: 'red', imp_not_urgent: 'amber', not_imp_urgent: 'blue', not_imp_not_urgent: 'slate' };
export const goalPriorityTone = (p: string) => PRIORITY_TONE[p] ?? 'slate';
/** The % done quick picks (PCT_PRESETS). */
export const PCT_PRESETS = [0, 25, 50, 75, 100];
/** The % bar's colour (PctControl): done green, half amber, started orange, else slate. */
export const pctTone = (v: number) => (v >= 100 ? 'green' : v >= 50 ? 'amber' : v > 0 ? 'orange' : 'slate');
/** A person's average % done for the week, as the web's group heading shows it. */
export const avgPct = (rows: GoalRow[]) => (rows.length === 0 ? 0 : Math.round(rows.reduce((a, r) => a + r.pctDone, 0) / rows.length));
/** The name the web's delete dialog asks you to type. */
export const goalName = (r: GoalRow) => r.client || r.subject || r.targetDone || 'this goal';
/** KRA / criteria points: comma- or semicolon-separated (criteria-card.tsx). */
export const points = (s: string | null) => (s ?? '').split(/[,;]+/).map((x) => x.trim()).filter(Boolean);

/** Performance Dashboard wording (weekly-goals-dashboard.tsx). */
export const PERIOD_LABELS: Record<Period, string> = { week: 'Performer of the Week', month: 'Performer of the Month', year: 'Performer of the Year (since Jan 1)' };
export const PERIOD_TAB: Record<Period, string> = { week: 'This week', month: 'This month', year: 'Year to date' };

/** The Star of the Month framework, as written on the web dashboard. */
export const STAR_PURPOSE =
  "The Star of the Month programme recognises and rewards employees who consistently demonstrate exceptional performance, commitment, and contribution to the organisation's success — fostering a culture of excellence, motivation, and healthy competition.";
export const STAR_FRAMEWORK: { title: string; points: string[] }[] = [
  { title: 'Eligibility', points: ['Be a full-time employee of the organisation', 'Complete the minimum probation period, if applicable', 'Maintain satisfactory attendance and conduct records', 'Have no active disciplinary actions during the evaluation period'] },
  { title: 'Evaluation period', points: ['Monthly — first day to the last day of each month'] },
  { title: 'Objectives', points: ['Increase employee motivation and engagement', 'Encourage employees to exceed their performance goals', 'Improve overall organisational performance and productivity', 'Create a healthy and competitive work environment', 'Recognise and appreciate outstanding contributions'] },
  { title: 'Key result areas (KRAs)', points: ['Achievement of individual targets and goals', 'Quality and accuracy of work', 'Productivity and efficiency', 'Teamwork and collaboration', 'Initiative and problem-solving ability', 'Customer / client satisfaction', 'Compliance with company policies and values', 'Attendance and punctuality'] },
  { title: 'Selection process', points: ['Department heads submit employee nominations', 'Nominations are reviewed by the Evaluation Committee', 'Employees are assessed against the defined evaluation criteria', 'Scores are consolidated and reviewed', 'The highest-scoring employee is selected as Star of the Month', 'Final approval is provided by management'] },
  { title: 'Recognition', points: ['A Certificate of Recognition', 'Public acknowledgement during company meetings', 'Recognition through internal communication channels', 'Monetary reward, gift voucher, or other incentives, where applicable'] },
  { title: 'Expected outcomes', points: ['Increased employee motivation', 'Improved productivity and performance', 'Enhanced employee engagement', 'Stronger organisational culture', 'Greater recognition of employee achievements', 'A positive and healthy competitive environment'] },
];
export const STAR_DEPARTMENTS: { dept: string; points: string[] }[] = [
  { dept: 'Sales', points: ['Achievement of sales targets', 'Revenue generation', 'New client acquisition', 'Customer retention and satisfaction'] },
  { dept: 'Marketing', points: ['Campaign performance', 'Lead generation', 'Brand awareness and engagement', 'Creativity and innovation'] },
  { dept: 'Operations', points: ['Process efficiency', 'Quality assurance', 'Timely completion of assigned tasks', 'Cost optimisation and resource management'] },
  { dept: 'Web Development', points: ['Project delivery within timelines', 'Code quality and best practices', 'Website performance and functionality', 'Bug resolution and maintenance support'] },
  { dept: 'Technical', points: ['Technical expertise and problem-solving', 'System reliability and support', 'Innovation and process improvements', 'Contribution to technical projects'] },
  { dept: 'Accounting', points: ['Accuracy of financial records', 'Timely completion of reports', 'Compliance with accounting standards and policies', 'Process improvement initiatives'] },
  { dept: 'Consulting', points: ['Client satisfaction and feedback', 'Project delivery and outcomes', 'Professional communication', 'Knowledge sharing and teamwork'] },
];
