import { useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { DUE_BUCKETS, fmtDay, presetRange, type FilterOptions, type Filters } from '@/lib/wms-dashboard';
import { C, Icon, SearchField } from './ui';

/**
 * The web dashboard's filter bar as a phone sheet: date range, employees, due
 * date, departments, priorities and subjects. Changes apply together with
 * "Apply"; the dashboard then reloads with the same query the web would send.
 */

export type FilterGroup = 'date' | 'employees' | 'due' | 'departments' | 'priorities' | 'subjects';

const PRESETS = [
  { key: 'today', label: 'Today' },
  { key: '7', label: 'Last 7 days' },
  { key: '30', label: 'Last 30 days' },
  { key: 'thisMonth', label: 'This month' },
  { key: 'lastMonth', label: 'Last month' },
  { key: '90', label: 'Last 90 days' },
] as const;

/** "28/10/2026" → "2026-10-28", or null when it isn't a real date. */
function parseDmy(v: string): string | null {
  const m = v.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [, d, mo, y] = m;
  const iso = `${y}-${mo!.padStart(2, '0')}-${d!.padStart(2, '0')}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== iso ? null : iso;
}
const toDmy = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

export function FilterSheet({
  visible,
  initialGroup,
  filters,
  options,
  optionsError,
  departments,
  onApply,
  onClose,
}: {
  visible: boolean;
  initialGroup: FilterGroup | null;
  filters: Filters;
  options: FilterOptions | null;
  optionsError: string | null;
  departments: string[];
  onApply: (f: Filters) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(filters);
  const [open, setOpen] = useState<FilterGroup | null>(initialGroup);
  const [start, setStart] = useState(toDmy(filters.start));
  const [end, setEnd] = useState(toDmy(filters.end));
  const [empQuery, setEmpQuery] = useState('');
  const [subjQuery, setSubjQuery] = useState('');

  useEffect(() => {
    if (!visible) return;
    setDraft(filters);
    setStart(toDmy(filters.start));
    setEnd(toDmy(filters.end));
    setOpen(initialGroup);
  }, [visible, filters, initialGroup]);

  const startIso = parseDmy(start);
  const endIso = parseDmy(end);
  const dateError = !startIso || !endIso ? 'Enter dates as DD/MM/YYYY.' : startIso > endIso ? 'The start date must be on or before the end date.' : null;

  const toggle = (key: 'employeeIds' | 'departments' | 'priorities' | 'subjects', value: string) =>
    setDraft((d) => ({ ...d, [key]: d[key].includes(value) ? d[key].filter((v) => v !== value) : [...d[key], value] }));

  const employees = useMemo(() => {
    const q = empQuery.trim().toLowerCase();
    return (options?.employees ?? []).filter((e) => !q || e.name.toLowerCase().includes(q));
  }, [options, empQuery]);
  const subjects = useMemo(() => {
    const q = subjQuery.trim().toLowerCase();
    return (options?.subjects ?? []).filter((s) => !q || s.toLowerCase().includes(q));
  }, [options, subjQuery]);

  const nameOf = (id: string) => options?.employees.find((e) => e.id === id)?.name ?? 'Employee';
  const summary: Record<FilterGroup, string> = {
    date: startIso && endIso ? `${fmtDay(startIso)} – ${fmtDay(endIso)}` : 'Choose dates',
    employees: draft.employeeIds.length === 0 ? 'All Employees' : draft.employeeIds.length === 1 ? nameOf(draft.employeeIds[0]!) : `${draft.employeeIds.length} employees`,
    due: draft.due ? (DUE_BUCKETS.find((b) => b.value === draft.due)?.label ?? 'Due date') : 'All Due Dates',
    departments: draft.departments.length === 0 ? 'All Departments' : draft.departments.join(', '),
    priorities: draft.priorities.length === 0 ? 'All Priorities' : draft.priorities.map((p) => options?.priorities.find((o) => o.value === p)?.label ?? p).join(', '),
    subjects: draft.subjects.length === 0 ? 'All Subjects' : draft.subjects.join(', '),
  };

  const apply = () => {
    if (dateError || !startIso || !endIso) {
      setOpen('date');
      return;
    }
    onApply({ ...draft, start: startIso, end: endIso });
  };
  const reset = () => {
    setDraft((d) => ({ ...d, employeeIds: [], departments: [], priorities: [], subjects: [], due: null }));
  };

  // A plain render call, not a nested component: a nested component would remount on every keystroke.
  const group = (id: FilterGroup, title: string, children: React.ReactNode) => (
    <View style={f.group}>
      <Pressable onPress={() => setOpen(open === id ? null : id)} accessibilityRole="button" accessibilityState={{ expanded: open === id }} style={f.groupHead}>
        <View style={{ flex: 1 }}>
          <Text style={f.groupTitle}>{title}</Text>
          <Text style={f.groupSummary} numberOfLines={1}>
            {summary[id]}
          </Text>
        </View>
        <Icon name={open === id ? 'up' : 'down'} size={16} color={C.muted} />
      </Pressable>
      {open === id && <View style={f.groupBody}>{children}</View>}
    </View>
  );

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
            {optionsError && (
              <View style={f.error}>
                <Text style={f.errorText}>{optionsError}</Text>
              </View>
            )}

            {group('date', 'Date range', <>
              <View style={f.chips}>
                {PRESETS.map((p) => (
                  <Pressable
                    key={p.key}
                    onPress={() => {
                      const r = presetRange(p.key);
                      setStart(toDmy(r.start));
                      setEnd(toDmy(r.end));
                    }}
                    accessibilityRole="button"
                    style={f.chip}>
                    <Text style={f.chipText}>{p.label}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={f.dates}>
                <View style={{ flex: 1 }}>
                  <Text style={f.label}>From</Text>
                  <TextInput value={start} onChangeText={setStart} placeholder="DD/MM/YYYY" placeholderTextColor={C.faint} style={f.input} keyboardType="numbers-and-punctuation" accessibilityLabel="Start date" />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={f.label}>To</Text>
                  <TextInput value={end} onChangeText={setEnd} placeholder="DD/MM/YYYY" placeholderTextColor={C.faint} style={f.input} keyboardType="numbers-and-punctuation" accessibilityLabel="End date" />
                </View>
              </View>
              {dateError && <Text style={f.fieldError}>{dateError}</Text>}
            </>)}

            {group('employees', 'Employees', <>
              {!options ? (
                <Text style={f.muted}>{optionsError ? 'Employee list unavailable.' : 'Loading employees…'}</Text>
              ) : (
                <>
                  <SearchField value={empQuery} onChange={setEmpQuery} />
                  {employees.map((e) => (
                    <Option key={e.id} label={e.name} selected={draft.employeeIds.includes(e.id)} onPress={() => toggle('employeeIds', e.id)} />
                  ))}
                </>
              )}
            </>)}

            {group('due', 'Due dates', <>
              <Option label="All Due Dates" selected={draft.due === null} onPress={() => setDraft((d) => ({ ...d, due: null }))} radio />
              {DUE_BUCKETS.map((b) => (
                <Option key={b.value} label={b.label} selected={draft.due === b.value} onPress={() => setDraft((d) => ({ ...d, due: b.value }))} radio />
              ))}
            </>)}

            {group('departments', 'Departments', <>
              {departments.length === 0 ? (
                <Text style={f.muted}>No departments in the current results.</Text>
              ) : (
                departments.map((d) => <Option key={d} label={d} selected={draft.departments.includes(d)} onPress={() => toggle('departments', d)} />)
              )}
            </>)}

            {group('priorities', 'Priorities', <>
              {(options?.priorities ?? []).map((p) => (
                <Option key={p.value} label={p.label} selected={draft.priorities.includes(p.value)} onPress={() => toggle('priorities', p.value)} />
              ))}
              {!options && <Text style={f.muted}>{optionsError ? 'Priority list unavailable.' : 'Loading…'}</Text>}
            </>)}

            {group('subjects', 'Subjects', <>
              {!options ? (
                <Text style={f.muted}>{optionsError ? 'Subject list unavailable.' : 'Loading…'}</Text>
              ) : (
                <>
                  <SearchField value={subjQuery} onChange={setSubjQuery} placeholder="Search subjects" />
                  {subjects.map((s) => (
                    <Option key={s} label={s} selected={draft.subjects.includes(s)} onPress={() => toggle('subjects', s)} />
                  ))}
                </>
              )}
            </>)}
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

function Option({ label, selected, onPress, radio }: { label: string; selected: boolean; onPress: () => void; radio?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole={radio ? 'radio' : 'checkbox'} accessibilityState={{ checked: selected }} style={f.option}>
      <View style={[radio ? f.radio : f.box, selected && f.boxOn]}>{selected && <Icon name="check" size={13} color="#fff" />}</View>
      <Text style={f.optionText}>{label}</Text>
    </Pressable>
  );
}

const f = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderColor: C.line, backgroundColor: C.card },
  title: { color: C.ink, fontSize: 17, fontWeight: '800' },
  reset: { color: C.blue, fontSize: 14.5, fontWeight: '700' },
  content: { padding: 14, gap: 10, paddingBottom: 30 },
  error: { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', borderWidth: 1, borderRadius: 12, padding: 12 },
  errorText: { color: '#7F1D1D', fontSize: 13.5 },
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
  input: { borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: C.ink, minHeight: 44 },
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
