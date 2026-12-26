import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { C, Icon, SearchField } from '@/components/dashboard/ui';
import { DUE_BUCKETS, fmtDay, type Option, type TaskFilters, type TaskList } from '@/lib/wms-tasks';

/**
 * The web filter bar as a phone sheet (components/layout/filter-bar.tsx):
 * date range, employees (admins) or My tasks / All tasks plus added teammates
 * (everyone else), clients, departments, priorities, doer status, initiator
 * status, subjects and due date. A page shows the groups its web bar shows
 * (`groups`): the Kanban has no due or initiator-status chips. Options come
 * from the server; nothing here is a fixed list except the due buckets, which
 * are the web's own (lib/due-buckets.ts).
 */

export type TaskFilterGroup = 'date' | 'employees' | 'clients' | 'departments' | 'priorities' | 'statuses' | 'approvals' | 'subjects' | 'due';
const ALL_GROUPS: TaskFilterGroup[] = ['date', 'employees', 'clients', 'departments', 'priorities', 'statuses', 'approvals', 'subjects', 'due'];

/** What the sheet needs from a page's data: the filter options and status choices. */
export type FilterSheetData = { options: TaskList['options']; statusOptions: Option[]; approvalOptions?: Option[] };

function parseDmy(v: string): string | null {
  const m = v.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== iso ? null : iso;
}
const toDmy = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};
const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);

export function TaskFilterSheet({
  visible,
  initialGroup,
  filters,
  data,
  isAdmin,
  onApply,
  onClose,
  groups = ALL_GROUPS,
  statusTitle = 'Doer Status',
  statusAll = 'All Doer Status',
}: {
  visible: boolean;
  initialGroup: TaskFilterGroup | null;
  filters: TaskFilters;
  data: FilterSheetData | null;
  isAdmin: boolean;
  onApply: (f: TaskFilters) => void;
  onClose: () => void;
  /** The groups this page's web filter bar shows (default: the Tasks page's). */
  groups?: TaskFilterGroup[];
  /** The status chip's name and its "all" wording (the Kanban's is "All Status"). */
  statusTitle?: string;
  statusAll?: string;
}) {
  const [draft, setDraft] = useState(filters);
  const [open, setOpen] = useState<TaskFilterGroup | null>(initialGroup);
  const [start, setStart] = useState(toDmy(filters.start));
  const [end, setEnd] = useState(toDmy(filters.end));
  const [q, setQ] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!visible) return;
    setDraft(filters);
    setStart(toDmy(filters.start));
    setEnd(toDmy(filters.end));
    setOpen(initialGroup);
    setQ({});
  }, [visible, filters, initialGroup]);

  const startIso = parseDmy(start);
  const endIso = parseDmy(end);
  const dateError = !startIso || !endIso ? 'Enter dates as DD/MM/YYYY.' : startIso > endIso ? 'The start date must be on or before the end date.' : null;

  type ListKey = 'emp' | 'clients' | 'departments' | 'priorities' | 'statuses' | 'approvals' | 'subjects';
  const toggle = (key: ListKey, value: string) =>
    setDraft((d) => {
      const next = d[key].includes(value) ? d[key].filter((v) => v !== value) : [...d[key], value];
      // The web bar: a non-admin who clears every added teammate is back on "My tasks".
      if (key === 'emp' && !isAdmin && next.length === 0) return { ...d, emp: next, scope: 'default' };
      return { ...d, [key]: next };
    });

  const o = data?.options;
  const lists = useMemo(
    () => ({
      emp: (o?.employees ?? []).map((e) => ({ value: e.id, label: e.name })),
      clients: (o?.clients ?? []).map((c) => ({ value: c, label: c })),
      departments: (o?.departments ?? []).map((d) => ({ value: d, label: d })),
      priorities: o?.priorities ?? [],
      statuses: data?.statusOptions ?? [],
      approvals: data?.approvalOptions ?? [],
      subjects: (o?.subjects ?? []).map((s) => ({ value: s, label: s })),
    }),
    [o, data],
  );
  const labelOf = (key: ListKey, v: string) => lists[key].find((x) => x.value === v)?.label ?? v;
  const summarise = (key: ListKey, all: string) => (draft[key].length === 0 ? all : draft[key].length <= 2 ? draft[key].map((v) => labelOf(key, v)).join(', ') : `${draft[key].length} selected`);

  const summary: Record<TaskFilterGroup, string> = {
    date: startIso && endIso ? `${fmtDay(startIso)} – ${fmtDay(endIso)}` : 'Choose dates',
    employees: isAdmin ? summarise('emp', 'All Employees') : draft.emp.length ? summarise('emp', '') : draft.scope === 'all' ? 'All tasks' : 'My tasks',
    clients: summarise('clients', 'All Clients'),
    departments: summarise('departments', 'All Departments'),
    priorities: summarise('priorities', 'All Priorities'),
    statuses: summarise('statuses', statusAll),
    approvals: summarise('approvals', 'All Initiator Status'),
    subjects: summarise('subjects', 'All Subjects'),
    due: draft.due ? (DUE_BUCKETS.find((b) => b.value === draft.due)?.label ?? 'Due date') : 'All Due Dates',
  };

  const apply = () => {
    if (dateError || !startIso || !endIso) {
      setOpen('date');
      return;
    }
    onApply({ ...draft, start: startIso, end: endIso, unread: false });
  };
  const reset = () => setDraft((d) => ({ ...d, emp: [], scope: 'default', clients: [], departments: [], priorities: [], statuses: [], approvals: [], subjects: [], due: null, unread: false }));
  const shows = (g: TaskFilterGroup) => groups.includes(g);

  // Plain render calls, not nested components: nested ones would remount on every keystroke.
  const group = (id: TaskFilterGroup, title: string, body: React.ReactNode) => (
    <View style={f.group} key={id}>
      <Pressable onPress={() => setOpen(open === id ? null : id)} accessibilityRole="button" accessibilityState={{ expanded: open === id }} accessibilityLabel={title} style={f.groupHead}>
        <View style={{ flex: 1 }}>
          <Text style={f.groupTitle}>{title}</Text>
          <Text style={f.groupSummary} numberOfLines={1}>
            {summary[id]}
          </Text>
        </View>
        <Icon name={open === id ? 'up' : 'down'} size={16} color={C.muted} />
      </Pressable>
      {open === id && <View style={f.groupBody}>{body}</View>}
    </View>
  );
  const multi = (key: ListKey, searchable: boolean, placeholder: string) => {
    const query = (q[key] ?? '').trim().toLowerCase();
    const items: Option[] = lists[key].filter((x) => !query || x.label.toLowerCase().includes(query));
    if (!data) return <Text style={f.muted}>Loading…</Text>;
    return (
      <>
        {searchable && <SearchField value={q[key] ?? ''} onChange={(v) => setQ((cur) => ({ ...cur, [key]: v }))} placeholder={placeholder} />}
        {items.length === 0 && <Text style={f.muted}>Nothing to choose.</Text>}
        {items.map((x) => (
          <Choice key={x.value} label={x.label} selected={draft[key].includes(x.value)} onPress={() => toggle(key, x.value)} />
        ))}
      </>
    );
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={f.page} edges={['top', 'bottom']}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={f.top}>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Close filters" hitSlop={8}>
              <Icon name="close" size={22} color={C.ink} />
            </Pressable>
            <Text style={f.title}>Filters</Text>
            <Pressable onPress={reset} accessibilityRole="button" hitSlop={8}>
              <Text style={f.reset}>Clear all</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={f.content} keyboardShouldPersistTaps="handled">
            {shows('date') && group(
              'date',
              'Date range (created)',
              <>
                <View style={f.chips}>
                  {[
                    ['This year', '2026-01-01'],
                    ['Last 7 days', daysAgo(7)],
                    ['Last 30 days', daysAgo(30)],
                    ['Last 90 days', daysAgo(90)],
                  ].map(([label, s]) => (
                    <Pressable
                      key={label}
                      onPress={() => {
                        setStart(toDmy(s!));
                        setEnd(toDmy(today()));
                      }}
                      accessibilityRole="button"
                      style={f.chip}>
                      <Text style={f.chipText}>{label}</Text>
                    </Pressable>
                  ))}
                </View>
                <View style={f.dates}>
                  <View style={{ flex: 1 }}>
                    <Text style={f.label}>From</Text>
                    <TextInput value={start} onChangeText={setStart} placeholder="DD/MM/YYYY" placeholderTextColor={C.faint} style={f.input} accessibilityLabel="Start date" keyboardType="numbers-and-punctuation" />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={f.label}>To</Text>
                    <TextInput value={end} onChangeText={setEnd} placeholder="DD/MM/YYYY" placeholderTextColor={C.faint} style={f.input} accessibilityLabel="End date" keyboardType="numbers-and-punctuation" />
                  </View>
                </View>
                {dateError && <Text style={f.fieldError}>{dateError}</Text>}
              </>,
            )}
            {shows('employees') && group(
              'employees',
              isAdmin ? 'Employees (doer)' : 'Whose tasks',
              isAdmin ? (
                multi('emp', true, 'Search employees')
              ) : (
                <>
                  <Choice radio label="My tasks" selected={draft.scope === 'default' && draft.emp.length === 0} onPress={() => setDraft((d) => ({ ...d, scope: 'default', emp: [] }))} />
                  <Choice radio label="All tasks I can see" selected={draft.scope === 'all' && draft.emp.length === 0} onPress={() => setDraft((d) => ({ ...d, scope: 'all', emp: [] }))} />
                  {/* The web bar's "+ Add Teammate": named doers, within what this person may see. */}
                  <Text style={f.label}>Or add teammates</Text>
                  {multi('emp', true, 'Search teammates')}
                </>
              ),
            )}
            {shows('clients') && group('clients', 'Clients', multi('clients', true, 'Search clients'))}
            {shows('departments') && group('departments', 'Departments', multi('departments', false, ''))}
            {shows('priorities') && group('priorities', 'Priorities', multi('priorities', false, ''))}
            {shows('statuses') && group('statuses', statusTitle, multi('statuses', false, ''))}
            {shows('approvals') && group('approvals', 'Initiator Status', multi('approvals', false, ''))}
            {shows('subjects') && group('subjects', 'Subjects', multi('subjects', true, 'Search subjects'))}
            {shows('due') && group(
              'due',
              'Due dates',
              <>
                <Choice radio label="All Due Dates" selected={draft.due === null} onPress={() => setDraft((d) => ({ ...d, due: null }))} />
                {DUE_BUCKETS.map((b) => (
                  <Choice radio key={b.value} label={b.label} selected={draft.due === b.value} onPress={() => setDraft((d) => ({ ...d, due: b.value }))} />
                ))}
              </>,
            )}
          </ScrollView>
          <View style={f.bottom}>
            <Pressable onPress={apply} accessibilityRole="button" style={({ pressed }) => [f.apply, pressed && { opacity: 0.85 }]}>
              <Text style={f.applyText}>Apply</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

export function Choice({ label, selected, onPress, radio }: { label: string; selected: boolean; onPress: () => void; radio?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole={radio ? 'radio' : 'checkbox'} accessibilityState={{ checked: selected }} style={f.option}>
      <View style={[radio ? f.radio : f.box, selected && f.boxOn]}>{selected && <Icon name="check" size={13} color="#fff" />}</View>
      <Text style={f.optionText}>{label}</Text>
    </Pressable>
  );
}

export const f = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderColor: C.line, backgroundColor: C.card },
  title: { color: C.ink, fontSize: 17, fontWeight: '800' },
  reset: { color: C.blue, fontSize: 14.5, fontWeight: '700' },
  content: { padding: 14, gap: 10, paddingBottom: 30 },
  group: { backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, overflow: 'hidden' },
  groupHead: { flexDirection: 'row', alignItems: 'center', padding: 14, minHeight: 56 },
  groupTitle: { color: C.ink, fontSize: 15, fontWeight: '800' },
  groupSummary: { color: C.muted, fontSize: 13, marginTop: 2 },
  groupBody: { paddingHorizontal: 14, paddingBottom: 14, gap: 4 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { borderWidth: 1, borderColor: C.lineStrong, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 8 },
  chipText: { color: C.soft, fontSize: 13, fontWeight: '600' },
  dates: { flexDirection: 'row', gap: 10, marginTop: 10 },
  label: { color: C.muted, fontSize: 12, fontWeight: '700', marginBottom: 4 },
  input: { borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: C.ink, minHeight: 44, backgroundColor: C.card },
  fieldError: { color: '#b91c1c', fontSize: 12.5, marginTop: 6 },
  muted: { color: C.muted, fontSize: 13.5, paddingVertical: 6 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingVertical: 6 },
  box: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: '#94a3b8', alignItems: 'center', justifyContent: 'center' },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#94a3b8', alignItems: 'center', justifyContent: 'center' },
  boxOn: { backgroundColor: C.blue, borderColor: C.blue },
  optionText: { flex: 1, color: C.ink, fontSize: 15 },
  bottom: { padding: 14, borderTopWidth: 1, borderColor: C.line, backgroundColor: C.card },
  apply: { backgroundColor: C.blue, borderRadius: 13, minHeight: 50, alignItems: 'center', justifyContent: 'center' },
  applyText: { color: '#fff', fontSize: 16, fontWeight: '800' },
});
