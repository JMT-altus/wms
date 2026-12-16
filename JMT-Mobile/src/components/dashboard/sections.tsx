import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  AGE_BUCKETS,
  BUCKET_COLOR,
  criticalOf,
  DELIVERY_TONES,
  fmtDate,
  nextSort,
  reportText,
  riskScore,
  riskTone,
  teamOf,
  teamsOf,
  TONE,
  type AgeBucketId,
  type AgingRow,
  type Dashboard,
  type DelegationRow,
  type Delivery,
  type DeliveryBucket,
  type HeatmapCellTask,
  type LateDelivery,
  type OverdueRow,
  type PullUpRow,
  type SentBackRow,
  type Sort,
  type StatusRow,
  type TopPerformer,
  type View as ViewMode,
  type WhoCreatesRow,
} from '@/lib/wms-dashboard';
import { Avatar, Bar, C, Empty, Figure, Icon, PersonCard, SectionCard, SortChips, TeamTabs } from './ui';

/**
 * The ten sections of the WMS dashboard, in the web's order. Each one copies its
 * web component (components/dashboard/*): the same columns, the same default
 * sort, team tabs, search, empty messages and the same link when a row is
 * opened. Tables become cards; every column is still shown.
 *
 * `onOpen(href)` opens a WMS page (a person's tasks, one task) in the browser,
 * already signed in — those pages are not part of the phone app.
 */

type Open = (href: string) => void;

const byName = (q: string) => (name: string) => !q.trim() || name.toLowerCase().includes(q.trim().toLowerCase());
const pctText = (p: number | null | undefined) => (p == null ? '—' : `${p}%`);

function useSorted<T, K extends string>(rows: T[], sort: Sort<K>, nameKey: K, nameOf: (r: T) => string, valueOf: (r: T, k: K) => number) {
  return useMemo(() => {
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => (sort.key === nameKey ? nameOf(a).localeCompare(nameOf(b)) * dir : (valueOf(a, sort.key) - valueOf(b, sort.key)) * dir));
  }, [rows, sort, nameKey, nameOf, valueOf]);
}

// ── 1. Overdue Tasks by Person ─────────────────────────────────────────────

type OverdueKey = 'name' | 'onTimePct' | 'b15' | 'b8' | 'b4' | 'b1' | 'overdue';
const LATE_COLS = [
  { key: 'b15', label: '15+' },
  { key: 'b8', label: '8–14' },
  { key: 'b4', label: '4–7' },
  { key: 'b1', label: '1–3' },
] as const;

export function OverdueByPerson({ rows, onOpen }: { rows: OverdueRow[]; onOpen: Open }) {
  const [query, setQuery] = useState('');
  const [team, setTeam] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort<OverdueKey>>({ key: 'overdue', dir: 'desc' });
  const teams = useMemo(() => teamsOf(rows.map((r) => r.department)), [rows]);
  const scoped = useMemo(() => rows.filter((r) => (!team || teamOf(r.department) === team) && byName(query)(r.name)), [rows, team, query]);
  const sorted = useSorted(scoped, sort, 'name', (r) => r.name, (r, k) => (k === 'onTimePct' ? (r.onTimePct ?? -1) : (r[k as Exclude<OverdueKey, 'name'>] as number)));
  const title = 'Overdue Tasks by Person';
  return (
    <SectionCard
      title={title}
      icon="group"
      search={query}
      onSearch={setQuery}
      onShare={() =>
        reportText(title, `${sorted.length} ${sorted.length === 1 ? 'person' : 'people'}${team ? ` · Team: ${team}` : ''}`, ['Person', 'Done', 'On-time rate', '15+', '8–14', '4–7', '1–3', 'Late'], sorted.map((r) => [r.name, String(r.delivered), r.onTimePct == null ? '' : `${r.onTimePct}%`, String(r.b15), String(r.b8), String(r.b4), String(r.b1), String(r.overdue)]))
      }
      extra={
        <>
          <TeamTabs total={rows.length} teams={teams} value={team} onChange={setTeam} />
          <SortChips
            options={[
              { key: 'overdue', label: 'Late' },
              { key: 'name', label: 'Person' },
              { key: 'onTimePct', label: 'On-time rate' },
              ...LATE_COLS.map((c) => ({ key: c.key, label: c.label })),
            ]}
            sort={sort}
            onSort={(k) => setSort((cur) => nextSort(cur, k, 'name'))}
          />
        </>
      }>
      {sorted.length === 0 ? (
        <Empty text={rows.length === 0 ? 'No overdue tasks for the current filters.' : 'No employees match your search.'} />
      ) : (
        sorted.map((r) => {
          const tone = r.onTimePct == null ? { fill: '#cbd5e1', text: C.faint } : r.onTimePct < 50 ? { fill: '#b91c1c', text: '#b91c1c' } : { fill: C.blue, text: C.blueDeep };
          return (
            <PersonCard key={r.employeeId} name={r.name} sub={`${r.delivered} done`} onPress={() => onOpen(`/tasks?emp=${r.employeeId}`)}>
              <View style={x.rateRow}>
                <Text style={x.rateLabel}>On-time rate</Text>
                <Bar pct={r.onTimePct ?? 0} color={tone.fill} />
                <Text style={[x.rateValue, { color: tone.text }]}>{pctText(r.onTimePct)}</Text>
              </View>
              {LATE_COLS.map((c) => (
                <Figure key={c.key} label={c.label} value={r[c.key]} color={C.red} />
              ))}
              <Figure label="Late" value={r.overdue} color={C.redDeep} strong />
            </PersonCard>
          );
        })
      )}
    </SectionCard>
  );
}

// ── 2. Sent-Back Work ──────────────────────────────────────────────────────

type SentKey = 'name' | 'b15' | 'b8' | 'b4' | 'b1' | 'sentBack';

export function SentBackWork({ rows, onOpen }: { rows: SentBackRow[]; onOpen: Open }) {
  const [query, setQuery] = useState('');
  const [team, setTeam] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort<SentKey>>({ key: 'sentBack', dir: 'desc' });
  const teams = useMemo(() => teamsOf(rows.map((r) => r.department)), [rows]);
  const scoped = useMemo(() => rows.filter((r) => (!team || teamOf(r.department) === team) && byName(query)(r.name)), [rows, team, query]);
  const sorted = useSorted(scoped, sort, 'name', (r) => r.name, (r, k) => r[k as Exclude<SentKey, 'name'>]);
  const title = 'Sent-Back Work, by Person and by How Overdue';
  if (rows.length === 0) {
    return (
      <SectionCard title={title} icon="cancel">
        <Empty icon="cancel" title="No tasks awaiting re-work" text="Nothing has been sent back for correction. When an admin declines a task it appears here, by person and by how overdue it is." />
      </SectionCard>
    );
  }
  return (
    <SectionCard
      title={title}
      icon="cancel"
      search={query}
      onSearch={setQuery}
      onShare={() => reportText(title, `${sorted.length} ${sorted.length === 1 ? 'person' : 'people'}`, ['Person', '15+', '8–14', '4–7', '1–3', 'Sent back'], sorted.map((r) => [r.name, String(r.b15), String(r.b8), String(r.b4), String(r.b1), String(r.sentBack)]))}
      extra={
        <>
          <TeamTabs total={rows.length} teams={teams} value={team} onChange={setTeam} />
          <SortChips
            options={[{ key: 'sentBack', label: 'Sent back' }, { key: 'name', label: 'Person' }, ...LATE_COLS.map((c) => ({ key: c.key, label: c.label }))]}
            sort={sort}
            onSort={(k) => setSort((cur) => nextSort(cur, k, 'name'))}
          />
        </>
      }>
      {sorted.length === 0 ? (
        <Empty text="No employees match your search." />
      ) : (
        sorted.map((r) => (
          <PersonCard key={r.employeeId} name={r.name} sub={r.department || undefined} onPress={() => onOpen(`/tasks?emp=${r.employeeId}&status=not_approved`)}>
            {LATE_COLS.map((c) => (
              <Figure key={c.key} label={c.label} value={r[c.key]} color={C.red} />
            ))}
            <Figure label="Sent back" value={r.sentBack} color={C.redDeep} strong />
          </PersonCard>
        ))
      )}
    </SectionCard>
  );
}

// ── 3. Aging Heatmap ───────────────────────────────────────────────────────

type SortMode = 'risk' | 'total' | 'oldest';
const SORT_LABELS: Record<SortMode, string> = { risk: 'Risk', total: 'Total', oldest: 'Oldest' };
const BUCKETS_OLDEST_FIRST = [...AGE_BUCKETS].reverse();

export function AgingHeatmap({
  rows,
  byCell,
  hiddenByCell,
  onOpen,
}: {
  rows: AgingRow[];
  byCell: Dashboard['agingHeatmapData']['byCell'];
  hiddenByCell: Dashboard['agingHeatmapData']['hiddenByCell'];
  onOpen: Open;
}) {
  const [query, setQuery] = useState('');
  const [team, setTeam] = useState<string | null>(null);
  const [ages, setAges] = useState<AgeBucketId[]>([]);
  const [sortMode, setSortMode] = useState<SortMode>('risk');
  const [openCell, setOpenCell] = useState<{ employeeId: string; bucket: AgeBucketId } | null>(null);

  const enriched = useMemo(() => rows.map((r) => ({ ...r, risk: riskScore(r) })), [rows]);
  const teams = useMemo(() => teamsOf(rows.map((r) => r.department)), [rows]);
  const scoped = useMemo(() => enriched.filter((r) => (!team || teamOf(r.department) === team) && byName(query)(r.employeeName)), [enriched, team, query]);
  const visible = useMemo(() => (ages.length === 0 ? scoped : scoped.filter((r) => ages.some((b) => (r.buckets[b] ?? 0) > 0))), [scoped, ages]);
  const sorted = useMemo(() => {
    const copy = [...visible];
    if (sortMode === 'total') copy.sort((a, b) => b.total - a.total);
    else if (sortMode === 'risk') copy.sort((a, b) => b.risk - a.risk);
    else copy.sort((a, b) => criticalOf(b) - criticalOf(a));
    return copy;
  }, [visible, sortMode]);
  // The web shows the first twelve.
  const top12 = sorted.slice(0, 12);
  const maxTotal = Math.max(...top12.map((r) => r.total), 1);
  const criticalTotal = enriched.reduce((s, r) => s + criticalOf(r), 0);
  const bucketCounts = useMemo(() => {
    const m = Object.fromEntries(AGE_BUCKETS.map((b) => [b.id, 0])) as Record<AgeBucketId, number>;
    for (const r of scoped) for (const b of AGE_BUCKETS) m[b.id] += r.buckets[b.id] ?? 0;
    return m;
  }, [scoped]);
  const title = 'Aging Heatmap';

  return (
    <SectionCard
      title={title}
      icon="fire"
      search={query}
      onSearch={setQuery}
      onShare={() =>
        reportText(title, `${sorted.length} ${sorted.length === 1 ? 'person' : 'people'} · sorted by ${SORT_LABELS[sortMode]}`, ['Employee', 'Risk', ...AGE_BUCKETS.map((b) => `${b.id}d`), 'Total'], sorted.map((r) => [r.employeeName, String(r.risk), ...AGE_BUCKETS.map((b) => String(r.buckets[b.id] ?? 0)), String(r.total)]))
      }
      extra={
        <>
          <TeamTabs total={rows.length} teams={teams} value={team} onChange={setTeam} />
          <View style={x.ageRow}>
            <Text style={x.ageLabel}>AGE:</Text>
            {BUCKETS_OLDEST_FIRST.map((b) => {
              const c = BUCKET_COLOR[b.id];
              const on = ages.includes(b.id);
              return (
                <Pressable
                  key={b.id}
                  onPress={() => setAges((cur) => (cur.includes(b.id) ? cur.filter((a) => a !== b.id) : [...cur, b.id]))}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${b.label}: ${bucketCounts[b.id]} tasks`}
                  style={[x.ageChip, { backgroundColor: c.tint, borderColor: on ? c.deep : c.light }, on && { borderWidth: 2 }]}>
                  <View style={[x.dot, { backgroundColor: c.fill }]} />
                  <Text style={[x.ageChipText, { color: c.deep }]}>
                    {b.id}d ({bucketCounts[b.id]})
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <View style={x.modeRow}>
            <Text style={x.modeLabel}>Sort by:</Text>
            {(Object.keys(SORT_LABELS) as SortMode[]).map((m) => (
              <Pressable key={m} onPress={() => setSortMode(m)} accessibilityRole="button" accessibilityState={{ selected: sortMode === m }} style={[x.modeChip, sortMode === m && x.modeChipOn]}>
                <Text style={[x.modeText, sortMode === m && x.modeTextOn]}>{SORT_LABELS[m]}</Text>
              </Pressable>
            ))}
          </View>
          {criticalTotal > 0 && (
            <View style={x.alert} accessibilityRole="alert">
              <Icon name="warning" size={16} color="#dc2626" />
              <Text style={x.alertText}>
                <Text style={{ fontWeight: '800', color: C.ink }}>{criticalTotal}</Text> {criticalTotal === 1 ? 'task is' : 'tasks are'} aging more than 30 days — escalate or close
              </Text>
            </View>
          )}
        </>
      }>
      {top12.length === 0 ? (
        <Empty text={rows.length === 0 ? 'No pending tasks for the current filter.' : 'No employees match the current selection.'} />
      ) : (
        <>
          {top12.map((r) => {
            const tone = riskTone(r.risk);
            const cell = openCell?.employeeId === r.employeeId ? openCell.bucket : null;
            const tasks: HeatmapCellTask[] = cell ? (byCell[r.employeeId]?.[cell] ?? []) : [];
            const hidden = cell ? (hiddenByCell[r.employeeId]?.[cell] ?? 0) : 0;
            return (
              <View key={r.employeeId} style={x.agingCard}>
                <Pressable onPress={() => onOpen(`/tasks?emp=${r.employeeId}`)} accessibilityRole="button" accessibilityLabel={`Open ${r.employeeName}'s tasks in WMS`} style={x.agingHead}>
                  <Avatar name={r.employeeName} size={30} />
                  <Text style={x.agingName} numberOfLines={1}>
                    {r.employeeName}
                  </Text>
                  <View style={[x.risk, { backgroundColor: tone.bg }]} accessibilityLabel={`Aging risk score ${r.risk} of 100`}>
                    <Text style={[x.riskText, { color: tone.fg }]}>{r.risk}</Text>
                  </View>
                  <Text style={x.agingTotal}>{r.total}</Text>
                  <Icon name="right" size={16} color={C.faint} />
                </Pressable>
                {/* Pending by age, oldest on the left, bar length relative to the busiest person shown. */}
                <View style={[x.stack, { width: `${Math.max(4, (r.total / maxTotal) * 100)}%` }]}>
                  {BUCKETS_OLDEST_FIRST.map((b) => {
                    const v = r.buckets[b.id] ?? 0;
                    return v > 0 ? <View key={b.id} style={{ flex: v, backgroundColor: BUCKET_COLOR[b.id].fill }} /> : null;
                  })}
                </View>
                <View style={x.segRow}>
                  {BUCKETS_OLDEST_FIRST.filter((b) => (r.buckets[b.id] ?? 0) > 0).map((b) => {
                    const c = BUCKET_COLOR[b.id];
                    const on = cell === b.id;
                    return (
                      <Pressable
                        key={b.id}
                        onPress={() => setOpenCell(on ? null : { employeeId: r.employeeId, bucket: b.id })}
                        accessibilityRole="button"
                        accessibilityState={{ expanded: on }}
                        accessibilityLabel={`${r.buckets[b.id]} tasks ${b.label} old`}
                        style={[x.seg, { backgroundColor: c.tint, borderColor: on ? c.deep : c.light }]}>
                        <Text style={[x.segText, { color: c.deep }]}>
                          {b.id}d · {r.buckets[b.id]}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
                {cell && (
                  <View style={x.cellList}>
                    {tasks.map((t) => (
                      <Pressable key={t.id} onPress={() => onOpen(`/tasks/${t.id}`)} accessibilityRole="button" accessibilityLabel={`Open task ${t.title}`} style={x.cellTask}>
                        <Text style={x.cellTitle} numberOfLines={2}>
                          {t.title}
                        </Text>
                        <Text style={x.cellAge}>{t.ageDays}d</Text>
                      </Pressable>
                    ))}
                    {hidden > 0 && (
                      <Text style={x.cellHidden}>
                        {hidden} {hidden === 1 ? 'task' : 'tasks'}
                        {tasks.length > 0 ? ' more' : ''} — private to {r.employeeName}.
                      </Text>
                    )}
                  </View>
                )}
              </View>
            );
          })}
          {sorted.length > 12 && <Text style={x.note}>Showing the first 12 of {sorted.length} people, as the web dashboard does.</Text>}
        </>
      )}
    </SectionCard>
  );
}

// ── 4. Delivery vs Due Date ────────────────────────────────────────────────

function BucketRow({ bucket, max }: { bucket: DeliveryBucket; max: number }) {
  const t = DELIVERY_TONES[bucket.key] ?? DELIVERY_TONES.o1!;
  return (
    <View style={x.bucketRow}>
      <Text style={x.bucketLabel} numberOfLines={2}>
        {bucket.label}
      </Text>
      <View style={x.bucketBar}>
        <Bar pct={max > 0 ? (bucket.count / max) * 100 : 0} color={t.fill} height={10} outline={t.outline} />
      </View>
      <View style={[x.bucketChip, { backgroundColor: t.chip }, t.outline && { borderWidth: 1, borderColor: '#c3cad6' }]}>
        <Text style={[x.bucketChipText, { color: t.chipText }]}>{bucket.count}</Text>
      </View>
    </View>
  );
}

export function DeliveryVsDue({ data }: { data: Delivery }) {
  const comparable = data.lateTotal + data.onBeforeTotal;
  const lateMax = Math.max(...data.lateBuckets.map((b) => b.count), 0);
  const onMax = Math.max(...data.onTimeBuckets.map((b) => b.count), 0);
  const title = 'Delivery vs Due Date';
  return (
    <SectionCard
      title={title}
      icon="calendarClock"
      onShare={() => reportText(title, `${data.onTimePct}% on time · ${data.onBeforeTotal} on/before · ${data.lateTotal} late`, ['Bucket', 'Tasks'], [...data.lateBuckets, ...data.onTimeBuckets].map((b) => [b.label, String(b.count)]))}>
      {comparable === 0 ? (
        <Empty text="No completed tasks with a completion date for the current filters." />
      ) : (
        <>
          <Text style={x.caps}>BY ORIGINAL DUE DATE</Text>
          <View style={x.summary}>
            <Text style={x.summaryText}>
              <Text style={[x.summaryNum, { color: C.green }]}>{data.onTimePct}%</Text> on time
            </Text>
            <Text style={x.summaryDot}>•</Text>
            <Text style={x.summaryText}>
              <Text style={x.summaryNum}>{data.onBeforeTotal}</Text> On / Before
            </Text>
            <Text style={x.summaryDot}>•</Text>
            <Text style={x.summaryText}>
              <Text style={[x.summaryNum, { color: '#dc2626' }]}>{data.lateTotal}</Text> Late
            </Text>
          </View>
          <Text style={x.group}>OVERDUE</Text>
          {data.lateBuckets.map((b) => (
            <BucketRow key={b.key} bucket={b} max={lateMax} />
          ))}
          <Text style={x.group}>ON TIME & EARLY</Text>
          {data.onTimeBuckets.map((b) => (
            <BucketRow key={b.key} bucket={b} max={onMax} />
          ))}
        </>
      )}
      {data.noComparableDate > 0 && <Text style={x.foot}>{data.noComparableDate} Done Without a Comparable Date — Not Counted.</Text>}
    </SectionCard>
  );
}

// ── 5. Status by Doer / Initiator ──────────────────────────────────────────

type StatusKey = 'employeeName' | 'approved' | 'notApproved' | 'done' | 'followUp' | 'needHelp' | 'initiated' | 'notStarted' | 'criticalCount' | 'total';
const STATUS_COLS: { key: Exclude<StatusKey, 'employeeName'>; label: string; tone: keyof typeof TONE | null }[] = [
  { key: 'approved', label: 'Approved', tone: 'green' },
  { key: 'notApproved', label: 'Not Approved', tone: 'red' },
  { key: 'done', label: 'Done', tone: 'green' },
  { key: 'followUp', label: 'Follow Up', tone: 'amber' },
  { key: 'needHelp', label: 'Need Info', tone: 'blue' },
  { key: 'initiated', label: 'Initiated', tone: 'amber' },
  { key: 'notStarted', label: 'Not Started', tone: 'purple' },
  { key: 'criticalCount', label: 'Critical', tone: 'red' },
  { key: 'total', label: 'Total', tone: null },
];

export function StatusBy({ rows, view, onOpen }: { rows: StatusRow[]; view: ViewMode; onOpen: Open }) {
  const [query, setQuery] = useState('');
  const [team, setTeam] = useState<string | null>(null);
  const [sort, setSort] = useState<Sort<StatusKey>>({ key: 'total', dir: 'desc' });
  const teams = useMemo(() => teamsOf(rows.map((r) => r.department)), [rows]);
  const scoped = useMemo(() => rows.filter((r) => (!team || teamOf(r.department) === team) && byName(query)(r.employeeName)), [rows, team, query]);
  const sorted = useSorted(scoped, sort, 'employeeName', (r) => r.employeeName, (r, k) => r[k as Exclude<StatusKey, 'employeeName'>]);
  const title = `Status by ${view === 'doer' ? 'Doer' : 'Initiator'}`;
  return (
    <SectionCard
      title={title}
      icon="personCheck"
      search={query}
      onSearch={setQuery}
      onShare={() => reportText(title, `${sorted.length} ${sorted.length === 1 ? 'person' : 'people'}`, ['Employee', ...STATUS_COLS.map((c) => c.label)], sorted.map((r) => [r.employeeName, ...STATUS_COLS.map((c) => String(r[c.key]))]))}
      extra={
        <>
          <TeamTabs total={rows.length} teams={teams} value={team} onChange={setTeam} />
          <SortChips options={[{ key: 'total', label: 'Total' }, { key: 'employeeName', label: 'Employee' }, ...STATUS_COLS.filter((c) => c.key !== 'total').map((c) => ({ key: c.key, label: c.label }))]} sort={sort} onSort={(k) => setSort((cur) => nextSort(cur, k, 'employeeName'))} />
        </>
      }>
      {sorted.length === 0 ? (
        <Empty text={rows.length === 0 ? 'No data for the current filter.' : 'No employees match your search.'} />
      ) : (
        sorted.map((r) => (
          <PersonCard key={r.employeeId} name={r.employeeName} sub={r.department || undefined} onPress={() => onOpen(`/tasks?emp=${r.employeeId}${view === 'initiator' ? '&view=initiator' : ''}`)}>
            {STATUS_COLS.map((c) => (
              <Figure key={c.key} label={c.label} value={r[c.key]} color={c.tone ? TONE[c.tone].deep : C.ink} strong={c.key === 'total'} />
            ))}
          </PersonCard>
        ))
      )}
    </SectionCard>
  );
}

// ── 6. Delegation Scorecard ────────────────────────────────────────────────

type DelegKey = 'name' | 'delegated' | 'completed' | 'overdue' | 'sentBack';
const reportsLabel = (n: number) => (n === 0 ? 'No direct reports' : `${n} direct ${n === 1 ? 'report' : 'reports'}`);

export function DelegationScorecard({ rows, onOpen }: { rows: DelegationRow[]; onOpen: Open }) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort<DelegKey>>({ key: 'delegated', dir: 'desc' });
  const scoped = useMemo(() => rows.filter((r) => byName(query)(r.name)), [rows, query]);
  const sorted = useSorted(scoped, sort, 'name', (r) => r.name, (r, k) => r[k as Exclude<DelegKey, 'name'>]);
  const title = 'Delegation Scorecard';
  return (
    <SectionCard
      title={title}
      icon="clipboard"
      search={query}
      onSearch={setQuery}
      onShare={() => reportText(title, `${sorted.length} ${sorted.length === 1 ? 'person' : 'people'}`, ['Manager / Initiator', 'Direct reports', 'Delegated', 'Completed', 'Overdue', 'Sent back'], sorted.map((r) => [r.name, String(r.directReports), String(r.delegated), `${r.completed}/${r.delegated}`, String(r.overdue), String(r.sentBack)]))}
      extra={<SortChips options={[{ key: 'delegated', label: 'Delegated' }, { key: 'name', label: 'Manager / Initiator' }, { key: 'completed', label: 'Completed' }, { key: 'overdue', label: 'Overdue' }, { key: 'sentBack', label: 'Sent back' }]} sort={sort} onSort={(k) => setSort((cur) => nextSort(cur, k, 'name'))} />}>
      {sorted.length === 0 ? (
        <Empty text={rows.length === 0 ? 'No delegated tasks for the current filters.' : 'No employees match your search.'} />
      ) : (
        sorted.map((r) => (
          <PersonCard key={r.employeeId} name={r.name} sub={reportsLabel(r.directReports)} onPress={() => onOpen(`/tasks?emp=${r.employeeId}&view=initiator`)}>
            <Figure label="Delegated" value={r.delegated} />
            <Figure label="Completed" value={r.completed} of={r.delegated} />
            <Figure label="Overdue" value={r.overdue} color="#dc2626" />
            <Figure label="Sent back" value={r.sentBack} />
          </PersonCard>
        ))
      )}
    </SectionCard>
  );
}

// ── 7. Who Creates Work ────────────────────────────────────────────────────

type WhoKey = 'name' | 'forOthers' | 'forSelf' | 'total';

export function WhoCreatesWork({ rows, onOpen }: { rows: WhoCreatesRow[]; onOpen: Open }) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort<WhoKey>>({ key: 'total', dir: 'desc' });
  const grand = useMemo(() => rows.reduce((s, r) => s + r.total, 0), [rows]);
  const scoped = useMemo(() => rows.filter((r) => byName(query)(r.name)), [rows, query]);
  const sorted = useSorted(scoped, sort, 'name', (r) => r.name, (r, k) => r[k as Exclude<WhoKey, 'name'>]);
  const title = 'Who Creates Work';
  return (
    <SectionCard
      title={title}
      icon="personAdd"
      search={query}
      onSearch={setQuery}
      onShare={() => reportText(title, `${sorted.length} ${sorted.length === 1 ? 'initiator' : 'initiators'} · ${grand} tasks`, ['Employee', 'For others', 'For themselves', 'Total', 'Share of all tasks'], sorted.map((r) => [r.name, String(r.forOthers), String(r.forSelf), String(r.total), `${r.sharePct}%`]))}
      extra={<SortChips options={[{ key: 'total', label: 'Total' }, { key: 'name', label: 'Employee' }, { key: 'forOthers', label: 'For others' }, { key: 'forSelf', label: 'For themselves' }]} sort={sort} onSort={(k) => setSort((cur) => nextSort(cur, k, 'name'))} />}>
      {sorted.length === 0 ? (
        <Empty text={rows.length === 0 ? 'No tasks for the current filters.' : 'No employees match your search.'} />
      ) : (
        sorted.map((r) => (
          <PersonCard key={r.employeeId} name={r.name} sub={`${r.sharePct}% of all tasks`} onPress={() => onOpen(`/tasks?emp=${r.employeeId}&view=initiator`)}>
            <Figure label="For others" value={r.forOthers} of={grand} />
            <Figure label="For themselves" value={r.forSelf} of={grand} />
            <Figure label="Total" value={r.total} of={grand} strong />
          </PersonCard>
        ))
      )}
    </SectionCard>
  );
}

// ── 8. Top Performers ──────────────────────────────────────────────────────

const onTimeOf = (p: TopPerformer) => (p.doneCount > 0 ? Math.round((p.onTimeCount / p.doneCount) * 100) : 0);
const avgText = (p: TopPerformer) => (p.avgTurnaroundDays == null ? 'N/A avg' : `${p.avgTurnaroundDays.toFixed(1)}d avg`);
const ordinal = (n: number) => {
  const v = n % 100;
  const suf = v >= 11 && v <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th');
  return `${n}${suf}`;
};

export function TopPerformers({ rows, onOpen }: { rows: TopPerformer[]; onOpen: Open }) {
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? rows.filter((p) => p.employeeName.toLowerCase().includes(q) || p.department.toLowerCase().includes(q)) : rows;
  }, [rows, query]);
  const podium = filtered.slice(0, 3);
  const rest = filtered.slice(3);
  const open = (id: string) => onOpen(`/tasks?emp=${id}&status=done,approved`);
  const title = 'Top Performers';
  return (
    <SectionCard
      title={title}
      icon="trophy"
      search={query}
      onSearch={setQuery}
      onShare={() => reportText(title, `${filtered.length} ${filtered.length === 1 ? 'person' : 'people'} ranked by completed tasks`, ['Rank', 'Person', 'Team', 'Completed', 'On time', 'Turnaround'], filtered.map((p) => [ordinal(p.rank), p.employeeName, p.department, String(p.doneCount), `${onTimeOf(p)}% (${p.onTimeCount}/${p.doneCount})`, avgText(p)]))}>
      {filtered.length === 0 ? (
        <Empty text={rows.length === 0 ? 'No completed tasks in this period.' : 'Nobody matches your search.'} />
      ) : (
        <>
          {podium.map((p) => (
            <Pressable key={p.employeeId} onPress={() => open(p.employeeId)} accessibilityRole="button" accessibilityLabel={`Open ${p.employeeName}'s completed tasks`} style={({ pressed }) => [x.podium, pressed && { backgroundColor: '#F7F9FD' }]}>
              <View style={x.podiumHead}>
                <Avatar name={p.employeeName} size={40} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={x.podiumName} numberOfLines={1}>
                    {p.employeeName}
                  </Text>
                  {p.department ? <Text style={x.deptChip}>{p.department}</Text> : null}
                </View>
                <Text style={x.rank} accessibilityLabel={`${ordinal(p.rank)} by completed tasks`}>
                  #{p.rank}
                </Text>
              </View>
              <Text style={x.podiumDone}>
                {p.doneCount} <Text style={x.podiumDoneLabel}>COMPLETED</Text>
              </Text>
              <Text style={x.podiumOnTime}>
                <Text style={{ color: C.green, fontWeight: '700' }}>{onTimeOf(p)}% on time</Text> ({p.onTimeCount}/{p.doneCount}) · {avgText(p)}
              </Text>
            </Pressable>
          ))}
          {rest.length === 0 ? (
            <View style={x.dashed}>
              <Text style={x.dashedText}>No one outside the top three yet.</Text>
            </View>
          ) : (
            rest.map((p) => (
              <PersonCard key={p.employeeId} name={p.employeeName} sub={`${onTimeOf(p)}% on time (${p.onTimeCount}/${p.doneCount}) · ${avgText(p)}`} onPress={() => open(p.employeeId)} right={<Text style={x.restRank}>{p.rank}</Text>}>
                <Figure label="Completed" value={p.doneCount} />
              </PersonCard>
            ))
          )}
        </>
      )}
    </SectionCard>
  );
}

// ── 9. People To Pull Up ───────────────────────────────────────────────────

type PullKey = 'score' | 'name' | 'overdue' | 'late' | 'sentBack' | 'onTimePct';

export function PeopleToPullUp({ rows, onOpen }: { rows: PullUpRow[]; onOpen: Open }) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort<PullKey>>({ key: 'score', dir: 'desc' });
  const scoped = useMemo(() => rows.filter((r) => byName(query)(r.name)), [rows, query]);
  const sorted = useSorted(scoped, sort, 'name', (r) => r.name, (r, k) => (k === 'onTimePct' ? (r.onTimePct ?? -1) : (r[k as Exclude<PullKey, 'name' | 'onTimePct'>] as number)));
  const title = 'People To Pull Up';
  return (
    <SectionCard
      title={title}
      icon="trendDown"
      info="Each person is scored 2 per overdue task, 1 per task delivered late and 2 per sent-back task."
      search={query}
      onSearch={setQuery}
      onShare={() => reportText(title, `${sorted.length} ${sorted.length === 1 ? 'person' : 'people'}`, ['Person', 'Overdue', 'Delivered late', 'Sent back', 'On time'], sorted.map((r) => [r.name, String(r.overdue), String(r.late), String(r.sentBack), r.onTimePct == null ? '' : `${r.onTimePct}%`]))}
      extra={<SortChips options={[{ key: 'score', label: 'Score' }, { key: 'name', label: 'Person' }, { key: 'overdue', label: 'Overdue' }, { key: 'late', label: 'Delivered late' }, { key: 'sentBack', label: 'Sent back' }, { key: 'onTimePct', label: 'On time' }]} sort={sort} onSort={(k) => setSort((cur) => nextSort(cur, k, 'name'))} />}>
      {sorted.length === 0 ? (
        <Empty icon="trendDown" title="Nobody to show" text={rows.length === 0 ? 'Nobody needs a nudge in the current filters.' : 'No one matches your search.'} />
      ) : (
        sorted.map((r) => (
          <PersonCard key={r.employeeId} name={r.name} onPress={() => onOpen(`/tasks?emp=${r.employeeId}`)}>
            <Figure label="Overdue" value={r.overdue} color="#dc2626" />
            <Figure label="Delivered late" value={r.late} color={C.amber} />
            <Figure label="Sent back" value={r.sentBack} color="#dc2626" />
            <Figure label="On time" value={pctText(r.onTimePct)} color={r.onTimePct == null ? C.faint : r.onTimePct < 50 ? '#b91c1c' : C.blueDeep} />
          </PersonCard>
        ))
      )}
    </SectionCard>
  );
}

// ── 10. Delivered on Time ──────────────────────────────────────────────────

type LateKey = 'daysLate' | 'title' | 'assignee' | 'dueAt' | 'completedAt';
const gaugeColor = (pct: number) => (pct < 50 ? '#b91c1c' : pct < 80 ? '#d97706' : '#059669');

export function DeliveredOnTime({ delivery, late, onOpen }: { delivery: Delivery; late: Dashboard['lateDeliveries']; onOpen: Open }) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort<LateKey>>({ key: 'daysLate', dir: 'desc' });
  const total = delivery.onBeforeTotal + delivery.lateTotal;
  const latePct = total > 0 ? 100 - delivery.onTimePct : 0;
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const dir = sort.dir === 'asc' ? 1 : -1;
    return late.tasks
      .filter((t) => !q || t.title.toLowerCase().includes(q) || t.assignee.toLowerCase().includes(q) || (t.client ?? '').toLowerCase().includes(q))
      .sort((a: LateDelivery, b: LateDelivery) => (sort.key === 'daysLate' ? (a.daysLate - b.daysLate) * dir : String(a[sort.key]).localeCompare(String(b[sort.key])) * dir));
  }, [late.tasks, query, sort]);
  const color = gaugeColor(delivery.onTimePct);
  const title = 'Delivered on Time';
  return (
    <SectionCard
      title={title}
      icon="taskAlt"
      search={query}
      onSearch={setQuery}
      onShare={() =>
        reportText(title, `${delivery.onTimePct}% on time · ${delivery.onBeforeTotal} on time · ${delivery.lateTotal} late`, ['Task', 'Client', 'Assignee', 'Days late', 'Due', 'Completed'], rows.map((t) => [t.title, t.client ?? '', t.assignee, String(t.daysLate), fmtDate(t.dueAt), fmtDate(t.completedAt)]))
      }>
      <View style={x.gauge} accessibilityLabel={`${delivery.onTimePct}% delivered on time`}>
        <Text style={[x.gaugeNum, { color }]}>
          {delivery.onTimePct}
          <Text style={x.gaugePct}>%</Text>
        </Text>
        <Text style={x.gaugeLabel}>ON TIME</Text>
        <View style={{ alignSelf: 'stretch' }}>
          <Bar pct={delivery.onTimePct} color={color} height={12} />
        </View>
        <View style={x.legend}>
          <View style={[x.dot, { backgroundColor: '#10b981' }]} />
          <Text style={x.legendText}>On time {delivery.onBeforeTotal}</Text>
          <View style={[x.dot, { backgroundColor: '#dc2626', marginLeft: 10 }]} />
          <Text style={[x.legendText, { color: '#dc2626' }]}>Late {delivery.lateTotal}</Text>
        </View>
      </View>
      <View style={x.statGrid}>
        <View style={[x.stat, { flexBasis: '100%' }]}>
          <Text style={x.statLabel}>TOTAL COMPLETED</Text>
          <Text style={[x.statValue, { color: '#334155' }]}>{total}</Text>
          <Text style={x.statNote}>tasks</Text>
        </View>
        <View style={x.stat}>
          <Text style={x.statLabel}>ON TIME</Text>
          <Text style={[x.statValue, { color: '#059669' }]}>
            {delivery.onBeforeTotal} <Text style={x.statNote}>({delivery.onTimePct}%)</Text>
          </Text>
          <Text style={x.statNote}>tasks</Text>
        </View>
        <View style={[x.stat, x.statLate]}>
          <Text style={x.statLabel}>LATE DELIVERIES</Text>
          <Text style={[x.statValue, { color: '#dc2626' }]}>
            {delivery.lateTotal} <Text style={x.statNote}>({latePct}%)</Text>
          </Text>
          <Text style={x.statNote}>tasks</Text>
        </View>
      </View>
      <SortChips options={[{ key: 'daysLate', label: 'Days late' }, { key: 'title', label: 'Task' }, { key: 'assignee', label: 'Assignee' }, { key: 'dueAt', label: 'Due' }, { key: 'completedAt', label: 'Completed' }]} sort={sort} onSort={(k) => setSort((cur) => nextSort(cur, k, 'title'))} />
      {rows.length === 0 ? (
        <Empty text={late.tasks.length === 0 ? 'No late deliveries to list.' : 'No tasks match your search.'} />
      ) : (
        rows.map((t) => (
          <Pressable key={t.id} onPress={() => onOpen(`/tasks/${t.id}`)} accessibilityRole="button" accessibilityLabel={`Open ${t.title} in WMS`} style={({ pressed }) => [x.lateRow, pressed && { backgroundColor: '#F7F9FD' }]}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={x.lateTitle} numberOfLines={2}>
                {t.title}
              </Text>
              {t.client ? <Text style={x.lateClient}>{t.client}</Text> : null}
              <Text style={x.lateMeta}>
                {t.assignee} · Due {fmtDate(t.dueAt)} · Completed {fmtDate(t.completedAt)}
              </Text>
            </View>
            <View style={x.lateDays}>
              <Text style={x.lateDaysNum}>{t.daysLate}</Text>
              <Text style={x.lateDaysLabel}>days late</Text>
            </View>
          </Pressable>
        ))
      )}
      <Text style={x.note}>
        Showing {rows.length} of {late.tasks.length}
        {late.hidden > 0 ? ` (${late.hidden} private)` : ''}
      </Text>
    </SectionCard>
  );
}

const x = StyleSheet.create({
  rateRow: { flexDirection: 'row', alignItems: 'center', gap: 8, width: '100%' },
  rateLabel: { color: C.muted, fontSize: 12, fontWeight: '600' },
  rateValue: { fontSize: 13.5, fontWeight: '800', minWidth: 42, textAlign: 'right' },
  ageRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  ageLabel: { color: C.muted, fontSize: 11.5, fontWeight: '800', letterSpacing: 1 },
  ageChip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 5 },
  ageChipText: { fontSize: 12, fontWeight: '700' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  modeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  modeLabel: { color: C.muted, fontSize: 12.5, fontWeight: '600' },
  modeChip: { borderWidth: 1, borderColor: C.lineStrong, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 6 },
  modeChipOn: { borderColor: C.blue, backgroundColor: '#EAF2FF' },
  modeText: { color: C.soft, fontSize: 13, fontWeight: '600' },
  modeTextOn: { color: C.blueDeep, fontWeight: '800' },
  alert: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#FEECEC', borderLeftWidth: 3, borderLeftColor: '#dc2626', borderRadius: 8, padding: 10 },
  alertText: { flex: 1, color: C.soft, fontSize: 13, lineHeight: 18 },
  agingCard: { borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 10, gap: 8 },
  agingHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  agingName: { flex: 1, color: C.ink, fontSize: 15, fontWeight: '700' },
  risk: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 2, minWidth: 36, alignItems: 'center' },
  riskText: { fontSize: 13, fontWeight: '800' },
  agingTotal: { color: C.ink, fontSize: 15, fontWeight: '800', minWidth: 24, textAlign: 'right' },
  stack: { flexDirection: 'row', height: 14, borderRadius: 7, overflow: 'hidden', backgroundColor: '#F1F4F9' },
  segRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  seg: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 9, paddingVertical: 6 },
  segText: { fontSize: 12.5, fontWeight: '700' },
  cellList: { borderTopWidth: 1, borderColor: C.line, paddingTop: 6, gap: 4 },
  cellTask: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingHorizontal: 4, minHeight: 44 },
  cellTitle: { flex: 1, color: C.ink, fontSize: 14 },
  cellAge: { color: C.muted, fontSize: 12.5, fontWeight: '700' },
  cellHidden: { color: C.muted, fontSize: 12.5, fontStyle: 'italic' },
  note: { color: C.muted, fontSize: 12, textAlign: 'center' },
  caps: { color: C.ink, fontSize: 12.5, fontWeight: '800', letterSpacing: 1.2 },
  summary: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.line, borderRadius: 10, paddingHorizontal: 10, paddingVertical: 7, alignSelf: 'flex-start' },
  summaryText: { color: C.muted, fontSize: 12.5, fontWeight: '600' },
  summaryNum: { color: C.ink, fontSize: 15, fontWeight: '800' },
  summaryDot: { color: C.faint },
  group: { color: C.muted, fontSize: 11.5, fontWeight: '800', letterSpacing: 1, marginTop: 6 },
  bucketRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 32 },
  bucketLabel: { width: '42%', color: C.ink, fontSize: 13, fontWeight: '700' },
  bucketBar: { flex: 1, flexDirection: 'row' },
  bucketChip: { minWidth: 32, height: 26, borderRadius: 7, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  bucketChipText: { fontSize: 13, fontWeight: '800' },
  foot: { color: C.muted, fontSize: 11.5, fontWeight: '700', marginTop: 4 },
  podium: { borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 12, gap: 6 },
  podiumHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  podiumName: { color: C.ink, fontSize: 16, fontWeight: '800' },
  deptChip: { alignSelf: 'flex-start', marginTop: 3, color: C.soft, fontSize: 11, fontWeight: '700', backgroundColor: '#F1F5F9', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden' },
  rank: { color: C.blue, fontSize: 13, fontWeight: '800', backgroundColor: '#EAF2FF', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, overflow: 'hidden' },
  podiumDone: { color: C.green, fontSize: 26, fontWeight: '800' },
  podiumDoneLabel: { color: C.green, fontSize: 12, fontWeight: '800', letterSpacing: 1 },
  podiumOnTime: { color: C.muted, fontSize: 13 },
  dashed: { borderWidth: 1, borderStyle: 'dashed', borderColor: '#d6dbe4', borderRadius: 12, paddingVertical: 18, alignItems: 'center' },
  dashedText: { color: C.muted, fontSize: 13.5 },
  restRank: { color: C.blue, fontSize: 14, fontWeight: '800' },
  gauge: { alignItems: 'center', gap: 4, paddingVertical: 6 },
  gaugeNum: { fontSize: 44, fontWeight: '800' },
  gaugePct: { fontSize: 22 },
  gaugeLabel: { color: C.muted, fontSize: 11.5, fontWeight: '800', letterSpacing: 2, marginBottom: 6 },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  legendText: { color: C.soft, fontSize: 13, fontWeight: '700' },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stat: { flexGrow: 1, flexBasis: '45%', borderWidth: 1, borderColor: C.lineStrong, borderRadius: 12, padding: 10 },
  statLate: { borderColor: '#f2a4a4', borderWidth: 1.5, backgroundColor: '#FFF5F5' },
  statLabel: { color: C.muted, fontSize: 10.5, fontWeight: '800', letterSpacing: 1 },
  statValue: { fontSize: 22, fontWeight: '800', marginTop: 2 },
  statNote: { color: C.muted, fontSize: 12, fontWeight: '600' },
  lateRow: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 10 },
  lateTitle: { color: C.ink, fontSize: 14.5, fontWeight: '700' },
  lateClient: { color: C.muted, fontSize: 12, fontWeight: '600', marginTop: 1 },
  lateMeta: { color: C.muted, fontSize: 12, marginTop: 3 },
  lateDays: { alignItems: 'center', minWidth: 52 },
  lateDaysNum: { color: '#dc2626', fontSize: 20, fontWeight: '800' },
  lateDaysLabel: { color: C.muted, fontSize: 10.5, fontWeight: '700' },
});
