import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar, C, Icon, SearchField, type IconName } from '@/components/dashboard/ui';
import { TaskFilterSheet, type TaskFilterGroup } from '@/components/tasks/task-filter-sheet';
import { Sheet, SheetRow, TaskCard } from '@/components/tasks/task-ui';
import { AuthError } from '@/lib/auth-api';
import { openWms } from '@/lib/hub';
import { useSession } from '@/lib/session';
import {
  ACCENTS,
  changeStatus,
  DEFAULT_FIELDS,
  DEFAULT_PAGE_SIZE,
  defaultTaskFilters,
  DUE_BUCKETS,
  FIELDS,
  fetchTaskList,
  filtersFromQuery,
  fmtDay,
  GROUP_OPTIONS,
  isUnreadPending,
  matchesSearch,
  PAGE_SIZES,
  sortRows,
  statusLabel,
  stripCounts,
  WORKFLOW_PILL_STATUSES,
  type FieldKey,
  type GroupKey,
  type SortKey,
  type TaskFilters,
  type TaskList,
  type TaskRow,
} from '@/lib/wms-tasks';

/**
 * WMS ▸ Tasks — the phone version of the web Tasks page (wms: app/(app)/tasks/page.tsx).
 * Same rows, filters and status names (GET /api/mobile/task-list), the web's
 * summary strip, Group By, sorting, rows per page, Columns and search, worked out
 * from the loaded rows as the web table does. Row actions are limited to what the
 * phone can do through existing endpoints: open the task and change its status.
 */

const WMS_MENU: { label: string; href: string; icon: IconName; adminOnly?: boolean }[] = [
  { label: 'Archive', href: '/archived', icon: 'archive', adminOnly: true },
];

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'dueAt', label: 'Due' },
  { key: 'createdAt', label: 'Created' },
  { key: 'client', label: 'Client' },
  { key: 'subject', label: 'Subject' },
  { key: 'title', label: 'Task' },
  { key: 'doerName', label: 'Doer' },
  { key: 'initiatorName', label: 'Initiator' },
  { key: 'priority', label: 'Priority' },
  { key: 'status', label: 'Doer Status' },
  { key: 'approvalStatus', label: 'Initiator Status' },
  { key: 'ageDays', label: 'Age' },
  { key: 'taskNo', label: 'ID No.' },
  { key: 'projectName', label: 'Project' },
];

export default function TasksScreen() {
  const { employee, getIdToken, signOut } = useSession();
  const isAdmin = !!employee?.isAdmin;
  const params = useLocalSearchParams<{ q?: string }>();
  const [filters, setFilters] = useState<TaskFilters>(() => (params.q ? filtersFromQuery(params.q) : defaultTaskFilters()));
  const [data, setData] = useState<TaskList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [groupBy, setGroupBy] = useState<GroupKey>('none');
  const [sort, setSort] = useState<{ key: SortKey | null; dir: 'asc' | 'desc' }>({ key: null, dir: 'asc' });
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [page, setPage] = useState(0);
  const [fields, setFields] = useState<Record<FieldKey, boolean>>(DEFAULT_FIELDS);
  const [filterSheet, setFilterSheet] = useState<TaskFilterGroup | null>(null);
  const [sheet, setSheet] = useState<null | 'group' | 'sort' | 'columns' | 'rows' | 'menu'>(null);
  const [actionTask, setActionTask] = useState<TaskRow | null>(null);
  const [statusTask, setStatusTask] = useState<TaskRow | null>(null);
  const [statusPick, setStatusPick] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState('');
  const [saving, setSaving] = useState(false);
  const request = useRef(0);
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const fail = useCallback(
    (e: unknown, fallback: string) => {
      if (e instanceof AuthError && e.code === 'unauthorised') signOut();
      return e instanceof AuthError ? e.message : fallback;
    },
    [signOut],
  );

  const load = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const d = await fetchTaskList(await getIdToken(), filters, isAdmin);
      if (id !== request.current) return;
      setData(d);
    } catch (e) {
      if (id === request.current) {
        setData(null);
        setError(fail(e, 'Tasks could not be loaded. Try again.'));
      }
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [filters, isAdmin, getIdToken, fail]);

  useEffect(() => {
    load();
  }, [load]);
  // A new list starts on the first page.
  useEffect(() => setPage(0), [filters, search, groupBy, sort, pageSize]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const pending = useMemo(() => new Set(data?.pendingStatuses ?? []), [data]);
  const statusDisplay = useMemo(() => data?.statusDisplay ?? {}, [data]);
  // The web's ?unread=1 narrows the loaded rows to unread open tasks.
  const shown = useMemo(() => (data ? (filters.unread ? data.tasks.filter((r) => isUnreadPending(r, pending)) : data.tasks) : []), [data, filters.unread, pending]);
  const counts = useMemo(() => stripCounts(shown, pending), [shown, pending]);
  const searched = useMemo(() => shown.filter((r) => matchesSearch(r, search, statusDisplay)), [shown, search, statusDisplay]);

  const order = useMemo(
    () => ({ status: (data?.statusOptions ?? []).map((o) => o.value), priority: (data?.options.priorities ?? []).map((o) => o.value), approval: (data?.approvalOptions ?? []).map((o) => o.value) }),
    [data],
  );
  const groupLabel = useCallback(
    (r: TaskRow): string => {
      switch (groupBy) {
        case 'client':
          return r.client || '—';
        case 'subject':
          return r.subject || '—';
        case 'status':
          return statusLabel(statusDisplay, r.status);
        case 'employee':
          return r.doerName || 'Unassigned';
        case 'priority':
          return data?.options.priorities.find((p) => p.value === r.priority)?.label ?? r.priority;
        default:
          return '';
      }
    },
    [groupBy, statusDisplay, data],
  );
  const sorted = useMemo(() => {
    const byUser = sortRows(searched, sort.key, sort.dir, order);
    if (groupBy === 'none') return byUser;
    // Groups in the order of their own column; the chosen sort applies inside each group.
    const groupKey: SortKey = groupBy === 'employee' ? 'doerName' : groupBy === 'status' ? 'status' : groupBy === 'priority' ? 'priority' : groupBy;
    const groupOrder = sortRows(byUser, groupKey, 'asc', order).map(groupLabel);
    const rank = new Map<string, number>();
    groupOrder.forEach((g) => rank.has(g) || rank.set(g, rank.size));
    return [...byUser].sort((a, b) => rank.get(groupLabel(a))! - rank.get(groupLabel(b))!);
  }, [searched, sort, order, groupBy, groupLabel]);
  const groupCounts = useMemo(() => {
    const m = new Map<string, number>();
    if (groupBy !== 'none') for (const r of sorted) m.set(groupLabel(r), (m.get(groupLabel(r)) ?? 0) + 1);
    return m;
  }, [sorted, groupBy, groupLabel]);

  const pages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const current = Math.min(page, pages - 1);
  const pageRows = sorted.slice(current * pageSize, current * pageSize + pageSize);
  const from = sorted.length === 0 ? 0 : current * pageSize + 1;
  const to = current * pageSize + pageRows.length;

  const goPage = (p: number) => {
    setPage(p);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
  };

  const onOpenWms = useCallback(
    async (href: string) => {
      try {
        await openWms(await getIdToken(), href);
      } catch (e) {
        Alert.alert('Could not open WMS', fail(e, 'Something went wrong. Try again.'));
      }
    },
    [getIdToken, fail],
  );

  // Summary strip taps: the web's links (task-list-page.tsx).
  const pill = (key: string) => {
    setFilters((f) => {
      if (key === 'total') return { ...f, statuses: [], priorities: [], unread: false };
      if (key === 'notRead') return { ...f, statuses: [], priorities: [], unread: !f.unread };
      if (key === 'done') return { ...f, statuses: ['done', 'approved'], priorities: [], unread: false };
      return { ...f, statuses: [key], priorities: [], unread: false };
    });
  };
  const pillActive = (key: string) => {
    const s = filters.statuses;
    if (key === 'total') return !filters.unread && s.length === 0 && filters.priorities.length === 0;
    if (key === 'notRead') return filters.unread;
    if (filters.unread || filters.priorities.length) return false;
    if (key === 'done') return s.length === 2 && s.includes('done') && s.includes('approved');
    return s.length === 1 && s[0] === key;
  };

  const chipLabel = (list: string[], all: string, labelOf: (v: string) => string, many: string) => (list.length === 0 ? all : list.length === 1 ? labelOf(list[0]!) : `${list.length} ${many}`);
  const nameOf = (id: string) => data?.options.employees.find((e) => e.id === id)?.name ?? '1 employee';
  const chips: { group: TaskFilterGroup; label: string; on: boolean; icon?: IconName }[] = [
    { group: 'date', label: `${fmtDay(filters.start)} – ${fmtDay(filters.end)}`, on: true, icon: 'calendar' },
    {
      group: 'employees',
      label: filters.emp.length ? chipLabel(filters.emp, '', nameOf, 'Employees') : isAdmin ? 'All Employees' : filters.scope === 'all' ? 'All tasks' : 'My tasks',
      on: filters.emp.length > 0 || (!isAdmin && filters.scope === 'all'),
      icon: 'person',
    },
    { group: 'clients', label: chipLabel(filters.clients, 'All Clients', (v) => v, 'Clients'), on: filters.clients.length > 0 },
    { group: 'departments', label: chipLabel(filters.departments, 'All Departments', (v) => v, 'Departments'), on: filters.departments.length > 0 },
    { group: 'priorities', label: chipLabel(filters.priorities, 'All Priorities', (v) => data?.options.priorities.find((p) => p.value === v)?.label ?? v, 'Priorities'), on: filters.priorities.length > 0 },
    { group: 'statuses', label: chipLabel(filters.statuses, 'All Doer Status', (v) => (v === 'archived' ? 'Archived' : statusLabel(statusDisplay, v)), 'Statuses'), on: filters.statuses.length > 0 },
    { group: 'approvals', label: chipLabel(filters.approvals, 'All Initiator Status', (v) => data?.approvalOptions.find((a) => a.value === v)?.label ?? v, 'Initiator Statuses'), on: filters.approvals.length > 0 },
    { group: 'subjects', label: chipLabel(filters.subjects, 'All Subjects', (v) => v, 'Subjects'), on: filters.subjects.length > 0 },
    { group: 'due', label: filters.due ? (DUE_BUCKETS.find((b) => b.value === filters.due)?.label ?? 'Due') : 'All Due Dates', on: !!filters.due },
  ];

  const submitStatus = async () => {
    if (!statusTask || !statusPick) return;
    setSaving(true);
    try {
      await changeStatus(await getIdToken(), statusTask.id, statusPick, statusTask.updatedAt, statusNote);
      setStatusTask(null);
      setStatusPick(null);
      setStatusNote('');
      await load();
    } catch (e) {
      Alert.alert('Status not changed', fail(e, 'Something went wrong. Try again.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={st.page} edges={['top']}>
      <View style={st.header}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8} style={st.headerBtn}>
          <Icon name="back" size={20} color={C.ink} />
        </Pressable>
        <Image source={require('@/assets/images/jmt-logo-mark.png')} style={st.logo} contentFit="contain" accessibilityLabel="JMT" />
        <View style={{ flex: 1 }}>
          <Text style={st.brand}>WMS</Text>
          <Text style={st.headerTitle}>Tasks</Text>
        </View>
        <Pressable onPress={() => setSearching((v) => !v)} accessibilityRole="button" accessibilityLabel="Search tasks" style={[st.round, (searching || !!search) && st.roundOn]}>
          <Icon name="search" size={18} color={searching || search ? C.blue : C.soft} />
        </Pressable>
        <Pressable onPress={() => router.push('/task-new')} accessibilityRole="button" accessibilityLabel="New task" style={[st.round, st.newBtn]}>
          <Icon name="plus" size={20} color="#fff" />
        </Pressable>
        <Pressable onPress={() => setSheet('menu')} accessibilityRole="button" accessibilityLabel="Profile menu" hitSlop={6}>
          <Avatar name={employee?.name ?? '?'} size={34} />
        </Pressable>
      </View>

      <ScrollView ref={scrollRef} contentContainerStyle={st.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.blue} />}>
        {/* The WMS module's pages. */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.menu}>
          <Pressable onPress={() => router.dismissTo('/wms')} accessibilityRole="button" style={st.menuItem}>
            <Icon name="dashboard" size={15} color={C.soft} />
            <Text style={st.menuText}>Dashboard</Text>
          </Pressable>
          <View style={[st.menuItem, st.menuItemOn]} accessibilityRole="tab" accessibilityState={{ selected: true }}>
            <Icon name="checklist" size={15} color="#fff" />
            <Text style={[st.menuText, { color: '#fff' }]}>Tasks</Text>
          </View>
          <Pressable onPress={() => router.dismissTo('/kanban')} accessibilityRole="button" style={st.menuItem}>
            <Icon name="kanban" size={15} color={C.soft} />
            <Text style={st.menuText}>Kanban</Text>
          </Pressable>
          <Pressable onPress={() => router.dismissTo('/weekly-goals')} accessibilityRole="button" style={st.menuItem}>
            <Icon name="target" size={15} color={C.soft} />
            <Text style={st.menuText}>Weekly Goals</Text>
          </Pressable>
          {WMS_MENU.filter((m) => !m.adminOnly || isAdmin).map((m) => (
            <Pressable key={m.href} onPress={() => onOpenWms(m.href)} accessibilityRole="button" accessibilityLabel={`${m.label} — opens in WMS`} style={st.menuItem}>
              <Icon name={m.icon} size={15} color={C.soft} />
              <Text style={st.menuText}>{m.label}</Text>
              <Icon name="openNew" size={12} color={C.faint} />
            </Pressable>
          ))}
        </ScrollView>

        {searching || search ? (
          <View style={st.pad}>
            <SearchField value={search} onChange={setSearch} placeholder="Search number, task, client, people, status" />
          </View>
        ) : null}

        {/* Filters. */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.filters}>
          {chips.map((c) => (
            <Pressable key={c.group} onPress={() => setFilterSheet(c.group)} accessibilityRole="button" accessibilityLabel={`Filter: ${c.label}`} style={[st.filter, c.on && st.filterOn]}>
              {c.icon && <Icon name={c.icon} size={14} color={c.on ? C.blueDeep : C.soft} />}
              <Text style={[st.filterText, c.on && st.filterTextOn]} numberOfLines={1}>
                {c.label}
              </Text>
              <Icon name="down" size={12} color={C.muted} />
            </Pressable>
          ))}
        </ScrollView>

        {/* Summary strip. */}
        {data && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.strip}>
            {[
              { key: 'total', label: 'Total', value: counts.total },
              { key: 'notRead', label: 'Not read', value: counts.notRead },
              ...WORKFLOW_PILL_STATUSES.map((s) => ({ key: s, label: statusLabel(statusDisplay, s), value: counts.byStatus[s] ?? 0 })),
              { key: 'done', label: statusLabel(statusDisplay, 'done'), value: counts.done },
              { key: 'abandoned', label: statusLabel(statusDisplay, 'abandoned'), value: counts.byStatus.abandoned ?? 0 },
            ].map((p) => {
              const hue = ACCENTS[p.key] ?? C.soft;
              const on = pillActive(p.key);
              return (
                <Pressable
                  key={p.key}
                  onPress={() => pill(p.key)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={`${p.label}: ${p.value}`}
                  style={[st.pill, { backgroundColor: `${hue}1A`, borderColor: on ? hue : `${hue}59` }, on && { borderWidth: 2 }]}>
                  <View style={[st.pillDot, { backgroundColor: hue }]} />
                  <Text style={[st.pillValue, { color: hue }]}>{p.value}</Text>
                  <Text style={[st.pillLabel, { color: hue }]}>{p.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
        )}

        {/* Toolbar: Group by, Sort, Columns, Rows. */}
        <View style={st.toolbar}>
          <Tool icon="layers" label={`Group: ${GROUP_OPTIONS.find((g) => g.key === groupBy)!.label}`} on={groupBy !== 'none'} onPress={() => setSheet('group')} />
          <Tool icon="sort" label={sort.key ? `${SORTS.find((s) => s.key === sort.key)!.label} ${sort.dir === 'asc' ? '↑' : '↓'}` : 'Sort'} on={!!sort.key} onPress={() => setSheet('sort')} />
          <Tool icon="columns" label="Columns" on={false} onPress={() => setSheet('columns')} />
          <Tool icon="tune" label={`Rows ${pageSize}`} on={false} onPress={() => setSheet('rows')} />
        </View>

        <View style={st.body}>
          {error && (
            <View style={st.error} accessibilityRole="alert">
              <Text style={st.errorText}>{error}</Text>
              <Pressable onPress={load} accessibilityRole="button" style={st.retry}>
                <Text style={st.retryText}>Try again</Text>
              </Pressable>
            </View>
          )}
          {!data && loading && (
            <View style={st.loading}>
              <ActivityIndicator color={C.blue} />
              <Text style={st.muted}>Loading tasks…</Text>
            </View>
          )}
          {data && (
            <>
              <View style={st.showing}>
                <Text style={st.muted}>
                  {sorted.length === 0 ? 'No tasks' : `Showing ${from}–${to} of ${sorted.length}`}
                  {search ? ` matching "${search}"` : ''}
                </Text>
                {loading && <ActivityIndicator size="small" color={C.blue} />}
              </View>
              {sorted.length === 0 ? (
                <View style={st.empty}>
                  <Icon name="checklist" size={26} color={C.muted} />
                  <Text style={st.emptyTitle}>{search ? 'No tasks match your search.' : 'No tasks for these filters.'}</Text>
                  <Text style={st.muted}>{search ? 'Try different words.' : 'Change the dates or filters to see more.'}</Text>
                </View>
              ) : (
                pageRows.map((r, i) => {
                  const g = groupBy !== 'none' ? groupLabel(r) : null;
                  const newGroup = g !== null && (i === 0 || groupLabel(pageRows[i - 1]!) !== g);
                  return (
                    <Fragment key={r.id}>
                      {newGroup && (
                        <View style={st.groupHead}>
                          <Text style={st.groupText}>{g}</Text>
                          <Text style={st.groupCount}>{groupCounts.get(g!)}</Text>
                        </View>
                      )}
                      <TaskCard
                        task={r}
                        fields={fields}
                        statusDisplay={statusDisplay}
                        priorities={data.options.priorities}
                        approvals={data.approvalOptions}
                        pending={pending}
                        onOpen={() => router.push({ pathname: '/task/[id]', params: { id: r.id } })}
                        onMore={() => setActionTask(r)}
                      />
                    </Fragment>
                  );
                })
              )}
              {pages > 1 && (
                <View style={st.pager}>
                  <Pressable onPress={() => goPage(current - 1)} disabled={current === 0} accessibilityRole="button" accessibilityLabel="Previous page" style={[st.pageBtn, current === 0 && st.pageBtnOff]}>
                    <Icon name="back" size={16} color={current === 0 ? C.faint : C.ink} />
                  </Pressable>
                  <Text style={st.pageText}>
                    Page {current + 1} of {pages}
                  </Text>
                  <Pressable onPress={() => goPage(current + 1)} disabled={current >= pages - 1} accessibilityRole="button" accessibilityLabel="Next page" style={[st.pageBtn, current >= pages - 1 && st.pageBtnOff]}>
                    <Icon name="right" size={16} color={current >= pages - 1 ? C.faint : C.ink} />
                  </Pressable>
                </View>
              )}
            </>
          )}
        </View>
      </ScrollView>

      <TaskFilterSheet
        visible={filterSheet !== null}
        initialGroup={filterSheet}
        filters={filters}
        data={data}
        isAdmin={isAdmin}
        onApply={(f) => {
          setFilterSheet(null);
          setFilters(f);
        }}
        onClose={() => setFilterSheet(null)}
      />

      <Sheet visible={sheet === 'group'} title="Group by" onClose={() => setSheet(null)}>
        {GROUP_OPTIONS.map((g) => (
          <SheetRow key={g.key} label={g.label} selected={groupBy === g.key} onPress={() => { setGroupBy(g.key); setSheet(null); }} />
        ))}
      </Sheet>
      <Sheet visible={sheet === 'sort'} title="Sort by" onClose={() => setSheet(null)}>
        <SheetRow label="As loaded (newest first)" selected={!sort.key} onPress={() => { setSort({ key: null, dir: 'asc' }); setSheet(null); }} />
        {SORTS.map((o) => (
          <SheetRow
            key={o.key}
            label={o.label}
            detail={sort.key === o.key ? (sort.dir === 'asc' ? 'Ascending — tap for descending' : 'Descending — tap for ascending') : undefined}
            selected={sort.key === o.key}
            onPress={() => setSort((s) => (s.key === o.key ? { key: o.key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key: o.key, dir: 'asc' }))}
          />
        ))}
      </Sheet>
      <Sheet visible={sheet === 'columns'} title="Columns shown on each task" onClose={() => setSheet(null)}>
        {FIELDS.map((c) => (
          <SheetRow key={c.key} label={c.label} selected={fields[c.key]} onPress={() => setFields((cur) => ({ ...cur, [c.key]: !cur[c.key] }))} />
        ))}
        <SheetRow label="Reset to default" onPress={() => setFields(DEFAULT_FIELDS)} />
      </Sheet>
      <Sheet visible={sheet === 'rows'} title="Rows per page" onClose={() => setSheet(null)}>
        {PAGE_SIZES.map((n) => (
          <SheetRow key={n} label={String(n)} selected={pageSize === n} onPress={() => { setPageSize(n); setSheet(null); }} />
        ))}
      </Sheet>
      <Sheet visible={sheet === 'menu'} title={employee?.name ?? 'Profile'} onClose={() => setSheet(null)}>
        <SheetRow label="Back to Hub" onPress={() => { setSheet(null); router.replace('/'); }} />
        <SheetRow label="Sign out" danger onPress={() => { setSheet(null); signOut(); }} />
      </Sheet>

      {/* Row actions. */}
      <Sheet visible={!!actionTask} title={actionTask?.client || actionTask?.title || 'Task'} onClose={() => setActionTask(null)}>
        <SheetRow
          label="Open task"
          onPress={() => {
            const t = actionTask!;
            setActionTask(null);
            router.push({ pathname: '/task/[id]', params: { id: t.id } });
          }}
        />
        {actionTask && actionTask.allowedTransitions.length > 0 ? (
          <SheetRow
            label="Change status"
            detail={`Now: ${statusLabel(statusDisplay, actionTask.status)}`}
            onPress={() => {
              setStatusTask(actionTask);
              setActionTask(null);
            }}
          />
        ) : (
          <Text style={st.sheetNote}>You can't change this task's status.</Text>
        )}
      </Sheet>

      {/* Status change. */}
      <Modal visible={!!statusTask} transparent animationType="fade" onRequestClose={() => setStatusTask(null)}>
        <View style={st.dialogWrap}>
          <View style={st.dialog}>
            <Text style={st.dialogTitle}>Change status</Text>
            <Text style={st.muted} numberOfLines={2}>
              {statusTask?.client ? `${statusTask.client} · ` : ''}
              {statusTask?.title}
            </Text>
            <View style={st.statusList}>
              {(statusTask?.allowedTransitions ?? []).map((s) => (
                <SheetRow key={s} label={statusLabel(statusDisplay, s)} selected={statusPick === s} onPress={() => setStatusPick(s)} />
              ))}
            </View>
            <TextInput value={statusNote} onChangeText={setStatusNote} placeholder="Note (optional)" placeholderTextColor={C.faint} style={st.note} multiline accessibilityLabel="Note" maxLength={2000} />
            <View style={st.dialogBtns}>
              <Pressable onPress={() => { setStatusTask(null); setStatusPick(null); setStatusNote(''); }} accessibilityRole="button" style={st.cancel}>
                <Text style={st.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable onPress={submitStatus} disabled={!statusPick || saving} accessibilityRole="button" style={[st.save, (!statusPick || saving) && { opacity: 0.6 }]}>
                {saving ? <ActivityIndicator color="#fff" /> : <Text style={st.saveText}>Save</Text>}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function Tool({ icon, label, on, onPress }: { icon: IconName; label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={[st.tool, on && st.toolOn]}>
      <Icon name={icon} size={14} color={on ? C.blueDeep : C.soft} />
      <Text style={[st.toolText, on && { color: C.blueDeep }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: C.card, borderBottomWidth: 1, borderColor: C.line },
  headerBtn: { width: 32, height: 36, alignItems: 'center', justifyContent: 'center' },
  logo: { width: 32, height: 24 },
  brand: { color: C.blue, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  headerTitle: { color: C.ink, fontSize: 18, fontWeight: '800' },
  round: { width: 38, height: 38, borderRadius: 19, borderWidth: 1, borderColor: C.lineStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card },
  roundOn: { borderColor: C.blue, backgroundColor: '#EAF2FF' },
  newBtn: { backgroundColor: C.blue, borderColor: C.blue },
  content: { paddingBottom: 40 },
  pad: { paddingHorizontal: 12, paddingTop: 10 },
  menu: { gap: 6, paddingHorizontal: 12, paddingTop: 10 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 12, minHeight: 38, backgroundColor: C.card },
  menuItemOn: { backgroundColor: C.blue, borderColor: C.blue },
  menuText: { color: C.soft, fontSize: 13.5, fontWeight: '700' },
  filters: { gap: 6, paddingHorizontal: 12, paddingTop: 10 },
  filter: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 11, minHeight: 38, backgroundColor: C.card, maxWidth: 220 },
  filterOn: { borderColor: C.blue, backgroundColor: '#EAF2FF' },
  filterText: { color: C.soft, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  filterTextOn: { color: C.blueDeep },
  strip: { gap: 6, paddingHorizontal: 12, paddingTop: 10 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 11, minHeight: 34 },
  pillDot: { width: 8, height: 8, borderRadius: 4 },
  pillValue: { fontSize: 14.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  pillLabel: { fontSize: 12.5, fontWeight: '700' },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: 12, paddingTop: 10 },
  tool: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 10, minHeight: 36, backgroundColor: C.card, flexGrow: 1, justifyContent: 'center' },
  toolOn: { borderColor: C.blue, backgroundColor: '#EAF2FF' },
  toolText: { color: C.soft, fontSize: 12.5, fontWeight: '700' },
  body: { padding: 12, gap: 10 },
  showing: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  muted: { color: C.muted, fontSize: 13 },
  error: { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', borderWidth: 1, borderRadius: 14, padding: 14, gap: 10 },
  errorText: { color: '#7F1D1D', fontSize: 14, lineHeight: 20 },
  retry: { alignSelf: 'flex-start', backgroundColor: '#b91c1c', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 },
  retryText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  loading: { paddingVertical: 60, alignItems: 'center', gap: 10 },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 40, backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line },
  emptyTitle: { color: C.ink, fontSize: 15.5, fontWeight: '800' },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  groupText: { color: C.ink, fontSize: 14, fontWeight: '800' },
  groupCount: { color: C.soft, fontSize: 12, fontWeight: '700', backgroundColor: 'rgba(15,23,42,0.07)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden' },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 14, paddingVertical: 6 },
  pageBtn: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: C.lineStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card },
  pageBtnOff: { opacity: 0.5 },
  pageText: { color: C.ink, fontSize: 14, fontWeight: '700' },
  sheetNote: { color: C.muted, fontSize: 13.5, padding: 10 },
  dialogWrap: { flex: 1, backgroundColor: 'rgba(15,23,42,0.4)', justifyContent: 'center', padding: 18 },
  dialog: { backgroundColor: C.card, borderRadius: 18, padding: 16, gap: 10, maxHeight: '85%' },
  dialogTitle: { color: C.ink, fontSize: 17, fontWeight: '800' },
  statusList: { borderWidth: 1, borderColor: C.line, borderRadius: 12, padding: 4 },
  note: { borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, padding: 10, minHeight: 64, fontSize: 15, color: C.ink, textAlignVertical: 'top' },
  dialogBtns: { flexDirection: 'row', gap: 10, justifyContent: 'flex-end' },
  cancel: { paddingHorizontal: 16, minHeight: 44, justifyContent: 'center', borderRadius: 11, borderWidth: 1, borderColor: C.lineStrong },
  cancelText: { color: C.ink, fontWeight: '700', fontSize: 15 },
  save: { paddingHorizontal: 22, minHeight: 44, justifyContent: 'center', borderRadius: 11, backgroundColor: C.blue },
  saveText: { color: '#fff', fontWeight: '800', fontSize: 15 },
});
