import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { C, Icon } from '@/components/dashboard/ui';
import { APPROVAL_TONE, dueState, fmtDate, statusLabel, toneOf, TONE_HEX, type FieldKey, type Option, type StatusDisplay, type TaskRow } from '@/lib/wms-tasks';

/** A bottom sheet: title, close button and its content. */
export function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={u.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[u.sheet, { paddingBottom: insets.bottom + 12 }]}>
        <View style={u.sheetHead}>
          <Text style={u.sheetTitle} accessibilityRole="header">
            {title}
          </Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={`Close ${title}`} hitSlop={8}>
            <Icon name="close" size={20} color={C.ink} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={u.sheetBody} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </View>
    </Modal>
  );
}

/** A row in a sheet: a label, optional detail, a tick when chosen. */
export function SheetRow({ label, detail, selected, onPress, danger }: { label: string; detail?: string; selected?: boolean; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: !!selected }} style={({ pressed }) => [u.row, pressed && { backgroundColor: '#F1F5F9' }]}>
      <View style={{ flex: 1 }}>
        <Text style={[u.rowLabel, danger && { color: '#b91c1c' }, selected && { color: C.blueDeep, fontWeight: '800' }]}>{label}</Text>
        {detail ? <Text style={u.rowDetail}>{detail}</Text> : null}
      </View>
      {selected && <Icon name="check" size={18} color={C.blue} />}
    </Pressable>
  );
}

/** A coloured status chip, in the status's own colour. */
export function StatusChip({ label, tone }: { label: string; tone: { base: string; deep: string; bg: string } }) {
  return (
    <View style={[u.chip, { backgroundColor: tone.bg, borderColor: `${tone.base}55` }]}>
      <View style={[u.dot, { backgroundColor: tone.base }]} />
      <Text style={[u.chipText, { color: tone.deep }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** One task as a card: the web table's visible columns, laid out for a phone. */
export function TaskCard({
  task,
  fields,
  statusDisplay,
  priorities,
  approvals,
  pending,
  onOpen,
  onMore,
}: {
  task: TaskRow;
  fields: Record<FieldKey, boolean>;
  statusDisplay: StatusDisplay;
  priorities: Option[];
  approvals: Option[];
  pending: Set<string>;
  onOpen: () => void;
  onMore: () => void;
}) {
  const due = dueState(task, pending);
  const prio = priorities.find((p) => p.value === task.priority)?.label ?? task.priority;
  const approval = task.approvalStatus ? (approvals.find((a) => a.value === task.approvalStatus)?.label ?? task.approvalStatus) : null;
  const unread = pending.has(task.status) && task.firstReadAt == null;
  return (
    <View style={u.cardWrap}>
    <Pressable onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Open task ${task.title}`} style={({ pressed }) => [u.card, pressed && { backgroundColor: '#F7F9FD' }]}>
      <View style={u.cardTop}>
        <View style={{ flex: 1, minWidth: 0 }}>
          {fields.client && <Text style={u.client} numberOfLines={1}>{task.client || '—'}</Text>}
          {fields.subject && task.subject ? <Text style={u.subject} numberOfLines={1}>{task.subject}</Text> : null}
        </View>
        {fields.taskNo && task.taskNo != null && <Text style={u.no}>#{task.taskNo}</Text>}
        {unread && <View style={u.unread} accessibilityLabel="Not read yet" />}
      </View>
      {fields.title && (
        <Text style={u.title} numberOfLines={3}>
          {task.title}
        </Text>
      )}
      {fields.projectName && task.projectName ? <Text style={u.meta}>Project: {task.projectName}</Text> : null}
      <View style={u.chips}>
        {fields.status && <StatusChip label={statusLabel(statusDisplay, task.status)} tone={toneOf(statusDisplay, task.status)} />}
        {fields.approvalStatus && approval && <StatusChip label={approval} tone={TONE_HEX[APPROVAL_TONE[task.approvalStatus!] ?? 'slate']!} />}
        {fields.priority && (
          <View style={u.prio}>
            <Icon name="flag" size={12} color={task.priority === 'imp_urgent' ? '#b91c1c' : C.soft} />
            <Text style={[u.prioText, task.priority === 'imp_urgent' && { color: '#b91c1c' }]}>{prio}</Text>
          </View>
        )}
      </View>
      <View style={u.people}>
        {fields.doerName && (
          <Text style={u.meta} numberOfLines={1}>
            <Text style={u.metaLabel}>Doer </Text>
            {task.doerName ?? 'Unassigned'}
          </Text>
        )}
        {fields.initiatorName && (
          <Text style={u.meta} numberOfLines={1}>
            <Text style={u.metaLabel}>Initiator </Text>
            {task.initiatorName ?? '—'}
          </Text>
        )}
      </View>
      <View style={u.people}>
        {fields.dueAt && due.text ? (
          <Text style={[u.meta, due.tone === 'late' && { color: '#b91c1c', fontWeight: '700' }, due.tone === 'today' && { color: '#b45309', fontWeight: '700' }]}>
            <Text style={u.metaLabel}>Due </Text>
            {due.text}
            {task.revisedTargetDate ? ' (revised)' : ''}
          </Text>
        ) : null}
        {fields.createdAt && (
          <Text style={u.meta}>
            <Text style={u.metaLabel}>Created </Text>
            {fmtDate(task.createdAt)}
          </Text>
        )}
        {fields.ageDays && (
          <Text style={u.meta}>
            <Text style={u.metaLabel}>Age </Text>
            {task.ageDays}d
          </Text>
        )}
      </View>
    </Pressable>
      <Pressable onPress={onMore} accessibilityRole="button" accessibilityLabel={`Actions for ${task.title}`} hitSlop={8} style={u.more}>
        <Icon name="more" size={18} color={C.soft} />
      </Pressable>
    </View>
  );
}

export const u = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: 'rgba(15,23,42,0.35)' },
  sheet: { position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: '80%', backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingTop: 6 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 12, borderBottomWidth: 1, borderColor: C.line },
  sheetTitle: { color: C.ink, fontSize: 17, fontWeight: '800', flex: 1 },
  sheetBody: { padding: 10, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10 },
  rowLabel: { color: C.ink, fontSize: 15.5, fontWeight: '600' },
  rowDetail: { color: C.muted, fontSize: 12.5, marginTop: 2 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, maxWidth: '100%' },
  dot: { width: 7, height: 7, borderRadius: 4 },
  chipText: { fontSize: 12, fontWeight: '700', flexShrink: 1 },
  card: { backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 12, gap: 7 },
  cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingRight: 40 },
  client: { color: C.ink, fontSize: 15.5, fontWeight: '800' },
  subject: { color: C.muted, fontSize: 13, fontWeight: '600', marginTop: 1 },
  no: { color: C.muted, fontSize: 12.5, fontWeight: '700', marginTop: 2 },
  unread: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#7c3aed', marginTop: 6 },
  cardWrap: { position: 'relative' },
  more: { position: 'absolute', top: 10, right: 10, width: 34, height: 34, borderRadius: 10, borderWidth: 1, borderColor: C.lineStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card },
  title: { color: C.soft, fontSize: 14.5, lineHeight: 20 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  prio: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4 },
  prioText: { color: C.soft, fontSize: 12, fontWeight: '700' },
  people: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 2 },
  meta: { color: C.soft, fontSize: 12.5 },
  metaLabel: { color: C.muted, fontWeight: '700' },
});
