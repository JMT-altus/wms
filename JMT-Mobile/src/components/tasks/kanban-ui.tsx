import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Avatar, C, Icon } from '@/components/dashboard/ui';
import { StatusChip } from '@/components/tasks/task-ui';
import { firstName, priorityTone, type BoardGoal, type BoardTask } from '@/lib/wms-kanban';
import { fmtDate, statusLabel, toneOf, TONE_HEX, type Option, type StatusDisplay } from '@/lib/wms-tasks';

/**
 * The web Kanban card (components/tasks/kanban-board.tsx KanbanCard), laid out
 * for a phone: the task text, its number, priority, Late badge and due date,
 * then client · subject and the doer. The column's colour is the left edge.
 * The ⋯ button is a sibling of the card's own button, never inside it.
 */
export function KanbanCard({
  task,
  accent,
  priorities,
  statusDisplay,
  showStatus,
  onOpen,
  onMore,
}: {
  task: BoardTask;
  accent: string;
  priorities: Option[];
  statusDisplay: StatusDisplay;
  /** Show the doer status chip — on cards whose column is not that status. */
  showStatus: boolean;
  onOpen: () => void;
  onMore: () => void;
}) {
  const text = task.description || task.title;
  const prio = priorities.find((p) => p.value === task.priority)?.label ?? task.priority;
  const tone = TONE_HEX[priorityTone(task.priority)] ?? TONE_HEX.slate!;
  const neutral = priorityTone(task.priority) === 'slate';
  return (
    <View style={k.wrap}>
      <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Open task ${text}`} style={({ pressed }) => [k.card, { borderLeftColor: accent }, pressed && { backgroundColor: '#F7F9FD' }]}>
        <Text style={k.text} numberOfLines={3}>
          {text}
        </Text>
        <View style={k.chips}>
          {task.taskNo != null && <Text style={k.no}>#{task.taskNo}</Text>}
          <View style={[k.chip, neutral ? k.chipNeutral : { borderColor: `${tone.base}59`, backgroundColor: tone.bg }]}>
            <Icon name="flag" size={11} color={neutral ? C.soft : tone.deep} />
            <Text style={[k.chipText, { color: neutral ? C.soft : tone.deep }]}>{prio}</Text>
          </View>
          {task.late && (
            <View style={k.late} accessibilityLabel="Late: completed after its due date">
              <Text style={k.lateText}>LATE</Text>
            </View>
          )}
          <View style={[k.chip, task.overdue ? k.chipLate : k.chipNeutral]}>
            <Icon name="calendar" size={11} color={task.overdue ? '#A80400' : C.soft} />
            <Text style={[k.chipText, { color: task.overdue ? '#A80400' : C.soft }]}>
              {fmtDate(task.dueAt)}
              {task.overdue ? ' · overdue' : ''}
            </Text>
          </View>
        </View>
        {showStatus && (
          <View style={k.chips}>
            <StatusChip label={statusLabel(statusDisplay, task.status)} tone={toneOf(statusDisplay, task.status)} />
          </View>
        )}
        <View style={k.foot}>
          <Text style={k.where} numberOfLines={1}>
            {[task.client, task.subject].filter(Boolean).join(' · ')}
          </Text>
          {task.doerName ? (
            <View style={k.doer}>
              <Avatar name={task.doerName} size={22} />
              <Text style={k.doerName} numberOfLines={1}>
                {firstName(task.doerName)}
              </Text>
            </View>
          ) : (
            <Text style={k.unassigned}>Unassigned</Text>
          )}
        </View>
      </Pressable>
      <Pressable onPress={onMore} accessibilityRole="button" accessibilityLabel={`Actions for ${text}`} hitSlop={8} style={k.more}>
        <Icon name="more" size={18} color={C.soft} />
      </Pressable>
    </View>
  );
}

/**
 * A weekly goal on the board (GoalCard): red edge, WEEKLY GOAL tag, % bar. Its
 * column comes from its % done, so it cannot be moved; tapping it opens that
 * person's week in the WMS planner, as on the web.
 */
export function GoalCard({ goal, onOpen }: { goal: BoardGoal; onOpen: () => void }) {
  const pct = Math.max(0, Math.min(100, goal.pctDone));
  return (
    <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Weekly goal ${goal.targetDone || 'Untitled goal'}, ${pct}% done — opens in WMS`} style={({ pressed }) => [k.goal, pressed && { backgroundColor: '#FFF8F8' }]}>
      <View style={k.goalTop}>
        <View style={k.goalTag}>
          <Icon name="target" size={11} color="#E10600" />
          <Text style={k.goalTagText}>WEEKLY GOAL</Text>
        </View>
        <Text style={k.goalPct}>{pct}%</Text>
        <Icon name="openNew" size={13} color={C.faint} />
      </View>
      <Text style={k.text} numberOfLines={3}>
        {goal.targetDone || 'Untitled goal'}
      </Text>
      <Text style={k.where} numberOfLines={1}>
        {[goal.employeeName, goal.client, goal.subject].filter(Boolean).join(' · ')}
      </Text>
      <View style={k.bar} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: pct }}>
        <View style={[k.barFill, { width: `${pct}%`, backgroundColor: pct >= 100 ? '#16a34a' : '#E10600' }]} />
      </View>
    </Pressable>
  );
}

/** The column picker: every column of the half on show, with its colour and count. */
export function ColumnTabs({
  columns,
  active,
  onPick,
  scrollRef,
  onTabLayout,
}: {
  columns: { id: string; label: string; count: number; tone: { base: string; deep: string; bg: string }; icon?: 'inbox' | 'archive' }[];
  active: number;
  onPick: (index: number) => void;
  scrollRef: React.RefObject<React.ComponentRef<typeof ScrollView> | null>;
  onTabLayout: (index: number, x: number, width: number) => void;
}) {
  return (
    <ScrollView ref={scrollRef} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={k.tabs} accessibilityRole="tablist">
      {columns.map((c, i) => {
        const on = i === active;
        return (
          <Pressable
            key={c.id}
            onPress={() => onPick(i)}
            onLayout={(e) => onTabLayout(i, e.nativeEvent.layout.x, e.nativeEvent.layout.width)}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            aria-selected={on}
            accessibilityLabel={`${c.label}: ${c.count}`}
            style={[k.tab, on ? { backgroundColor: c.tone.bg, borderColor: c.tone.base } : null]}>
            {c.icon ? <Icon name={c.icon} size={14} color={c.tone.base} /> : <View style={[k.dot, { backgroundColor: c.tone.base }]} />}
            <Text style={[k.tabText, on && { color: c.tone.deep, fontWeight: '800' }]} numberOfLines={1}>
              {c.label}
            </Text>
            <Text style={[k.tabCount, { color: c.tone.deep, backgroundColor: `${c.tone.base}1F` }]}>{c.count}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export const k = StyleSheet.create({
  wrap: { position: 'relative' },
  card: { backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.lineStrong, borderLeftWidth: 4, padding: 11, paddingRight: 44, gap: 7 },
  text: { color: C.ink, fontSize: 14.5, fontWeight: '700', lineHeight: 20 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 },
  no: { color: C.soft, fontSize: 11.5, fontWeight: '800', backgroundColor: '#f1f4f9', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2, overflow: 'hidden', fontVariant: ['tabular-nums'] },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  chipNeutral: { borderColor: C.lineStrong, backgroundColor: C.card },
  chipLate: { borderColor: 'rgba(225,6,0,0.2)', backgroundColor: '#FEF6F6' },
  chipText: { fontSize: 11.5, fontWeight: '800' },
  late: { borderWidth: 1, borderColor: 'rgba(245,158,11,0.38)', backgroundColor: 'rgba(245,158,11,0.18)', borderRadius: 999, paddingHorizontal: 7, paddingVertical: 1 },
  lateText: { color: '#b45309', fontSize: 10.5, fontWeight: '800', letterSpacing: 0.4 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  where: { flex: 1, color: C.soft, fontSize: 12.5, fontWeight: '600' },
  doer: { flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '45%' },
  doerName: { color: C.soft, fontSize: 12.5, fontWeight: '700', flexShrink: 1 },
  unassigned: { color: C.muted, fontSize: 12.5, fontWeight: '600' },
  more: { position: 'absolute', top: 8, right: 8, width: 32, height: 32, borderRadius: 9, borderWidth: 1, borderColor: C.lineStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card },
  goal: { backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.line, borderLeftWidth: 4, borderLeftColor: '#E10600', padding: 11, gap: 7 },
  goalTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  goalTag: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: 'rgba(225,6,0,0.3)', backgroundColor: 'rgba(225,6,0,0.08)', borderRadius: 7, paddingHorizontal: 6, paddingVertical: 2 },
  goalTagText: { color: '#E10600', fontSize: 10.5, fontWeight: '800', letterSpacing: 0.6 },
  goalPct: { flex: 1, textAlign: 'right', color: C.soft, fontSize: 12.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  bar: { height: 6, borderRadius: 999, backgroundColor: '#eef0f3', overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 999 },
  tabs: { gap: 6, paddingHorizontal: 12, paddingVertical: 8 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 999, paddingHorizontal: 12, minHeight: 38, backgroundColor: C.card },
  dot: { width: 9, height: 9, borderRadius: 5 },
  tabText: { color: C.soft, fontSize: 13.5, fontWeight: '700', maxWidth: 150 },
  tabCount: { fontSize: 12, fontWeight: '800', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden', fontVariant: ['tabular-nums'] },
});
