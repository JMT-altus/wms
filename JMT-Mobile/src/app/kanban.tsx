import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar, C, Icon, SearchField, type IconName } from '@/components/dashboard/ui';
import { ColumnTabs, GoalCard, KanbanCard } from '@/components/tasks/kanban-ui';
import { TaskFilterSheet, type TaskFilterGroup } from '@/components/tasks/task-filter-sheet';
import { Sheet, SheetRow } from '@/components/tasks/task-ui';
import { AuthError } from '@/lib/auth-api';
import { openWms } from '@/lib/hub';
import { useSession } from '@/lib/session';
import {
  ARCHIVE_COL,
  COL_STEP,
  columnGoals,
  columnLabel,
  columnTasks,
  columnTone,
  fetchBoard,
  matchesBoardSearch,
  matchesGoalSearch,
  SIDES,
  UNASSIGNED_COL,
  type Board,
  type BoardTask,
  type Side,
} from '@/lib/wms-kanban';
import { changeStatus, defaultTaskFilters, fetchTaskDetail, fmtDay, statusLabel, type TaskFilters } from '@/lib/wms-tasks';

/**
 * WMS ▸ Kanban — the phone version of the web Kanban page
 * (wms: app/(app)/tasks/kanban/page.tsx, components/tasks/kanban-board.tsx).
 *
 * Same cards, weekly goals, columns, colours and counts (GET /api/mobile/task-board),
 * the same filters (the Kanban bar has no due or initiator-status chips) and the
 * same Doer / Initiator switch. On a phone the board is one column at a time: a
 * column picker on top, and a swipe moves to the next column. Swiping never
 * changes a task — moving a card is an explicit "Move to" in its ⋯ menu, which
 * offers only the moves the server allows this person and runs the same status
 * change a drop on the web board runs (with the same Undo).
 *
 * Archiving, restoring, rulings (Initiator half) and assigning a pool task have
 * no mobile endpoint yet, so those open the web board through the sign-in handoff.
 * A weekly-goal card opens that person's week in the app's Weekly Goals.
 */

const KANBAN_GROUPS: TaskFilterGroup[] = ['date', 'employees', 'clients', 'departments', 'priorities', 'statuses', 'subjects'];
const WMS_MENU: { label: string; href: string; icon: IconName; adminOnly?: boolean }[] = [
  { label: 'Archive', href: '/archived', icon: 'archive', adminOnly: true },
];
/** How long a move's Undo stays offered (the web's UNDO_MS). */
const UNDO_MS = 10_000;

type Column = { id: string; side: Side; label: string; tone: { base: string; deep: string; bg: string }; tasks: BoardTask[]; goals: Board['goals']; count: number; icon?: 'inbox' | 'archive' };
type Action = { task: BoardTask; col: Column };
type ActionInfo = { loading: boolean; error: string | null; allowed: string[]; updatedAt: string | null };

export default function KanbanScreen() {
  const { employee, getIdToken, signOut } = useSession();
  const isAdmin = !!employee?.isAdmin;
  const params = useLocalSearchParams<{ side?: string }>();
  const { width } = useWindowDimensions();
  const [filters, setFilters] = useState<TaskFilters>(() => defaultTaskFilters());
  const [side, setSide] = useState<Side>(params.side === 'initiator' ? 'initiator' : 'doer');
  const [board, setBoard] = useState<Board | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState(0);
  const [visibleByCol, setVisibleByCol] = useState<Record<string, number>>({});
  const [filterSheet, setFilterSheet] = useState<TaskFilterGroup | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [action, setAction] = useState<Action | null>(null);
  const [info, setInfo] = useState<ActionInfo | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ message: string; undo?: () => void } | null>(null);
  const [pagerHeight, setPagerHeight] = useState(0);
  const request = useRef(0);
  const pagerRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const tabsRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const tabPos = useRef<Record<number, { x: number; w: number }>>({});
  const activeRef = useRef(0);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
      const b = await fetchBoard(await getIdToken(), filters, isAdmin);
      if (id === request.current) setBoard(b);
    } catch (e) {
      if (id === request.current) setError(fail(e, 'The board could not be loaded. Try again.'));
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [filters, isAdmin, getIdToken, fail]);

  // Loads on open, when the filters change, and again on coming back to the board
  // (a task opened from it may have changed).
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const showToast = useCallback((message: string, undo?: () => void) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast({ message, undo });
    toastTimer.current = setTimeout(() => setToast(null), undo ? UNDO_MS : 4000);
  }, []);
  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const sd = useMemo(() => board?.statusDisplay ?? {}, [board]);
  // The search box narrows the cards already on the board, as on the web.
  const shownTasks = useMemo(() => (board ? board.tasks.filter((t) => matchesBoardSearch(t, search)) : []), [board, search]);
  const shownGoals = useMemo(() => (board ? board.goals.filter((g) => matchesGoalSearch(g, search)) : []), [board, search]);
  const boardAdmin = board?.me.isAdmin ?? isAdmin;

  const columns: Column[] = useMemo(() => {
    if (!board) return [];
    const half = side === 'doer' ? board.columns.doer : board.columns.initiator;
    // The Unassigned pool is pinned first on an admin's board, in both views.
    const ids = [...(boardAdmin ? [UNASSIGNED_COL] : []), ...half];
    return ids.map((id) => {
      const colSide: Side = id === UNASSIGNED_COL ? 'doer' : side;
      const tasks = columnTasks(shownTasks, id, colSide);
      const goals = columnGoals(shownGoals, id);
      return {
        id,
        side: colSide,
        label: columnLabel(id, sd),
        tone: columnTone(id, sd),
        tasks,
        goals,
        count: tasks.length + goals.length,
        icon: id === UNASSIGNED_COL ? 'inbox' : id === ARCHIVE_COL ? 'archive' : undefined,
      };
    });
  }, [board, side, boardAdmin, shownTasks, shownGoals, sd]);

  const scrollTabsTo = (i: number) => {
    const p = tabPos.current[i];
    if (p) tabsRef.current?.scrollTo({ x: Math.max(0, p.x - 12), animated: true });
  };
  const goTo = (i: number, animated = true) => {
    activeRef.current = i;
    setActive(i);
    pagerRef.current?.scrollTo({ x: i * width, animated });
    scrollTabsTo(i);
  };
  // A swipe across the board lands on the next column (never moves a card).
  const onPagerScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / Math.max(1, width));
    if (i !== activeRef.current && i >= 0 && i < columns.length) {
      activeRef.current = i;
      setActive(i);
      scrollTabsTo(i);
    }
  };
  const pickSide = (next: Side) => {
    if (next === side) return;
    setSide(next);
    activeRef.current = 0;
    setActive(0);
    pagerRef.current?.scrollTo({ x: 0, animated: false });
    tabsRef.current?.scrollTo({ x: 0, animated: false });
  };
  const current = columns[Math.min(active, Math.max(0, columns.length - 1))];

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

  // The ⋯ menu: for a card in a status lane, ask the server which moves this person may make.
  const openActions = async (task: BoardTask, col: Column) => {
    setAction({ task, col });
    const statusLane = col.side === 'doer' && col.id !== UNASSIGNED_COL && col.id !== ARCHIVE_COL && !task.archived;
    if (!statusLane) {
      setInfo(null);
      return;
    }
    setInfo({ loading: true, error: null, allowed: [], updatedAt: null });
    try {
      const d = await fetchTaskDetail(await getIdToken(), task.id);
      // Only the columns this board shows, as a drop can only land on a visible column.
      const lanes = board?.columns.doer ?? [];
      setInfo({ loading: false, error: null, allowed: d.allowedTransitions.filter((s) => s !== d.task.status && lanes.includes(s)), updatedAt: d.task.updatedAt });
    } catch (e) {
      setInfo({ loading: false, error: fail(e, 'Could not check this task. Try again.'), allowed: [], updatedAt: null });
    }
  };

  const moveError = (e: unknown) => {
    if (e instanceof AuthError) {
      if (e.code === 'unauthorised') signOut();
      if (e.code === 'forbidden') return e.message === "You don't have permission to do that." ? "You can't move this task to that status." : e.message;
      if (e.code === 'stale') return 'Someone else changed this first - refreshing.';
      if (e.code === 'http-400') return e.message || "That move isn't allowed from here.";
      return e.message;
    }
    return "Couldn't update the task.";
  };

  // A move is the web board's drop on a Doer column: the status endpoint, then Undo for 10 seconds.
  const move = async (task: BoardTask, to: string, expectedUpdatedAt: string) => {
    setAction(null);
    setInfo(null);
    const from = task.status;
    const before = board;
    setBoard((b) => (b ? { ...b, tasks: b.tasks.map((t) => (t.id === task.id ? { ...t, status: to } : t)) } : b));
    setSavingId(task.id);
    try {
      const r = await changeStatus(await getIdToken(), task.id, to, expectedUpdatedAt);
      showToast(`Moved to ${statusLabel(sd, to)}.`, async () => {
        setToast(null);
        try {
          await changeStatus(await getIdToken(), task.id, from, r.updatedAt);
          showToast('Move undone.');
        } catch {
          showToast("Couldn't undo that move.");
        }
        await load();
      });
    } catch (e) {
      setBoard(before);
      showToast(moveError(e));
    } finally {
      setSavingId(null);
    }
    await load();
  };

  const chipLabel = (list: string[], all: string, labelOf: (v: string) => string, many: string) => (list.length === 0 ? all : list.length === 1 ? labelOf(list[0]!) : `${list.length} ${many}`);
  const nameOf = (id: string) => board?.options.employees.find((e) => e.id === id)?.name ?? '1 employee';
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
    { group: 'priorities', label: chipLabel(filters.priorities, 'All Priorities', (v) => board?.options.priorities.find((p) => p.value === v)?.label ?? v, 'Priorities'), on: filters.priorities.length > 0 },
    { group: 'statuses', label: chipLabel(filters.statuses, 'All Status', (v) => statusLabel(sd, v), 'Statuses'), on: filters.statuses.length > 0 },
    { group: 'subjects', label: chipLabel(filters.subjects, 'All Subjects', (v) => v, 'Subjects'), on: filters.subjects.length > 0 },
  ];

  const renderColumn = (c: Column) => {
    const limit = visibleByCol[c.id] ?? COL_STEP;
    const cards = c.tasks.slice(0, limit);
    const hidden = c.tasks.length - cards.length;
    return (
      <View key={c.id} style={{ width, height: pagerHeight || undefined }}>
        <ScrollView contentContainerStyle={st.col} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.blue} />}>
          <View style={[st.colHead, { borderTopColor: c.tone.base }]}>
            {c.icon ? <Icon name={c.icon} size={17} color={c.tone.base} /> : <View style={[st.colDot, { backgroundColor: c.tone.base }]} />}
            <Text style={[st.colTitle, { color: c.tone.deep }]} accessibilityRole="header">
              {c.label}
            </Text>
            <Text style={[st.colCount, { color: c.tone.deep, backgroundColor: `${c.tone.base}1F` }]}>{c.count}</Text>
          </View>
          {c.id === UNASSIGNED_COL && c.tasks.length > 0 && <Text style={st.hint}>Tap a card to assign it to someone.</Text>}
          {c.count === 0 && (
            <Text style={st.nothing}>{c.id === UNASSIGNED_COL ? 'No unassigned tasks. Quick-dumped tasks land here.' : c.id === ARCHIVE_COL ? 'No archived tasks.' : 'Nothing here.'}</Text>
          )}
          {/* Goals lead the column, as on the web. */}
          {c.goals.map((g) => (
            <GoalCard key={g.id} goal={g} onOpen={() => router.push({ pathname: '/weekly-goals', params: { week: g.weekStart, emp: g.employeeId } })} />
          ))}
          {cards.map((t) => (
            <View key={t.id} style={savingId === t.id ? { opacity: 0.55 } : undefined}>
              <KanbanCard
                task={t}
                accent={c.tone.base}
                priorities={board?.options.priorities ?? []}
                statusDisplay={sd}
                showStatus={c.side === 'initiator' || c.id === UNASSIGNED_COL || c.id === ARCHIVE_COL}
                // A pool card opens its assign choices, as the web pool card opens the assign panel.
                onOpen={() => (c.id === UNASSIGNED_COL ? openActions(t, c) : router.push({ pathname: '/task/[id]', params: { id: t.id } }))}
                onMore={() => openActions(t, c)}
              />
            </View>
          ))}
          {hidden > 0 && (
            <Pressable onPress={() => setVisibleByCol((m) => ({ ...m, [c.id]: limit + COL_STEP }))} accessibilityRole="button" style={st.more}>
              <Text style={st.moreText}>
                Show {Math.min(COL_STEP, hidden)} more ({hidden} hidden)
              </Text>
            </Pressable>
          )}
        </ScrollView>
      </View>
    );
  };

  const a = action;
  return (
    <SafeAreaView style={st.page} edges={['top']}>
      <View style={st.header}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8} style={st.headerBtn}>
          <Icon name="back" size={20} color={C.ink} />
        </Pressable>
        <Image source={require('@/assets/images/jmt-logo-mark.png')} style={st.logo} contentFit="contain" accessibilityLabel="JMT" />
        <View style={{ flex: 1 }}>
          <Text style={st.brand}>WMS</Text>
          <Text style={st.headerTitle}>Kanban</Text>
        </View>
        <Pressable onPress={() => setSearching((v) => !v)} accessibilityRole="button" accessibilityLabel="Search Kanban" style={[st.round, (searching || !!search) && st.roundOn]}>
          <Icon name="search" size={18} color={searching || search ? C.blue : C.soft} />
        </Pressable>
        <Pressable onPress={() => router.push('/task-new')} accessibilityRole="button" accessibilityLabel="New task" style={[st.round, st.newBtn]}>
          <Icon name="plus" size={20} color="#fff" />
        </Pressable>
        <Pressable onPress={() => setMenuOpen(true)} accessibilityRole="button" accessibilityLabel="Profile menu" hitSlop={6}>
          <Avatar name={employee?.name ?? '?'} size={34} />
        </Pressable>
      </View>

      {/* The WMS module's pages. */}
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.menu}>
          <Pressable onPress={() => router.dismissTo('/wms')} accessibilityRole="button" style={st.menuItem}>
            <Icon name="dashboard" size={15} color={C.soft} />
            <Text style={st.menuText}>Dashboard</Text>
          </Pressable>
          <Pressable onPress={() => router.dismissTo('/tasks')} accessibilityRole="button" style={st.menuItem}>
            <Icon name="checklist" size={15} color={C.soft} />
            <Text style={st.menuText}>Tasks</Text>
          </Pressable>
          <View style={[st.menuItem, st.menuItemOn]} accessibilityRole="tab" accessibilityState={{ selected: true }}>
            <Icon name="kanban" size={15} color="#fff" />
            <Text style={[st.menuText, { color: '#fff' }]}>Kanban</Text>
          </View>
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
            <SearchField value={search} onChange={setSearch} placeholder="Search Kanban..." />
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

        {/* Status view (Doer / Initiator) and List View, as in the web board's header. */}
        <View style={st.viewRow}>
          <Text style={st.viewLabel}>STATUS VIEW</Text>
          <View style={st.seg} accessibilityRole="tablist" accessibilityLabel="Status view">
            {(['doer', 'initiator'] as const).map((s) => (
              <Pressable key={s} onPress={() => pickSide(s)} accessibilityRole="tab" accessibilityState={{ selected: side === s }} aria-selected={side === s} style={[st.segBtn, side === s && st.segOn]}>
                <Text style={[st.segText, side === s && { color: '#fff' }]}>{s === 'doer' ? 'Doer' : 'Initiator'}</Text>
              </Pressable>
            ))}
          </View>
          <View style={{ flex: 1 }} />
          <Pressable onPress={() => router.dismissTo('/tasks')} accessibilityRole="button" accessibilityLabel="List View" style={st.listView}>
            <Icon name="list" size={14} color={C.soft} />
            <Text style={st.listViewText}>List View</Text>
          </Pressable>
        </View>
        <View style={[st.side, { borderLeftColor: SIDES[side].tone, backgroundColor: `${SIDES[side].tone}17` }]}>
          <Text style={[st.sideLabel, { color: SIDES[side].tone }]}>{SIDES[side].label.toUpperCase()}</Text>
          <Text style={st.sideCaption} numberOfLines={1}>
            {SIDES[side].caption}
          </Text>
        </View>

        {error && board && (
          <View style={[st.error, { marginHorizontal: 12, marginTop: 8 }]}>
            <Text style={st.errorText}>{error}</Text>
            <Pressable onPress={load} accessibilityRole="button" style={st.retry}>
              <Text style={st.retryText}>Try again</Text>
            </Pressable>
          </View>
        )}

        {board && columns.length > 0 && (
          <ColumnTabs
            columns={columns}
            active={Math.min(active, columns.length - 1)}
            onPick={(i) => goTo(i)}
            scrollRef={tabsRef}
            onTabLayout={(i, x, w) => {
              tabPos.current[i] = { x, w };
            }}
          />
        )}
      </View>

      {/* The board: one column per screen width. */}
      <View style={{ flex: 1 }} onLayout={(e) => setPagerHeight(e.nativeEvent.layout.height)}>
        {!board && loading ? (
          <View style={st.loading}>
            <ActivityIndicator color={C.blue} />
            <Text style={st.muted}>Loading the board…</Text>
          </View>
        ) : !board && error ? (
          <View style={[st.error, { margin: 12 }]}>
            <Text style={st.errorText}>{error}</Text>
            <Pressable onPress={load} accessibilityRole="button" style={st.retry}>
              <Text style={st.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : board ? (
          <ScrollView
            ref={pagerRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onScroll={onPagerScroll}
            scrollEventThrottle={32}
            accessibilityLabel={current ? `${current.label} column` : 'Board'}>
            {columns.map(renderColumn)}
          </ScrollView>
        ) : null}
        {loading && board && (
          <View style={st.reloading} pointerEvents="none">
            <ActivityIndicator color={C.blue} size="small" />
          </View>
        )}
      </View>

      {toast && (
        <View style={st.toast} accessibilityRole="alert">
          <Text style={st.toastText}>{toast.message}</Text>
          {toast.undo && (
            <Pressable onPress={toast.undo} accessibilityRole="button" style={st.undo} hitSlop={6}>
              <Icon name="undo" size={15} color="#93c5fd" />
              <Text style={st.undoText}>Undo</Text>
            </Pressable>
          )}
        </View>
      )}

      <TaskFilterSheet
        visible={filterSheet !== null}
        initialGroup={filterSheet}
        filters={filters}
        data={board}
        isAdmin={isAdmin}
        groups={KANBAN_GROUPS}
        statusTitle="Status"
        statusAll="All Status"
        onApply={(f) => {
          setFilterSheet(null);
          setVisibleByCol({});
          setFilters(f);
        }}
        onClose={() => setFilterSheet(null)}
      />

      <Sheet visible={menuOpen} title={employee?.name ?? 'Profile'} onClose={() => setMenuOpen(false)}>
        <SheetRow label="Back to Hub" onPress={() => { setMenuOpen(false); router.replace('/'); }} />
        <SheetRow label="Sign out" danger onPress={() => { setMenuOpen(false); signOut(); }} />
      </Sheet>

      {/* A card's actions: only what this person may do, from the server. */}
      <Sheet visible={!!a} title={a ? a.task.client || a.task.description || a.task.title : 'Task'} onClose={() => { setAction(null); setInfo(null); }}>
        {a && a.col.id === UNASSIGNED_COL && (
          <SheetRow
            label="Assign in WMS"
            detail="Opens the task's Complete task panel in WMS"
            onPress={() => {
              const id = a.task.id;
              setAction(null);
              onOpenWms(`/tasks/kanban?complete=${id}`);
            }}
          />
        )}
        <SheetRow
          label="Open task"
          onPress={() => {
            const id = a!.task.id;
            setAction(null);
            setInfo(null);
            router.push({ pathname: '/task/[id]', params: { id } });
          }}
        />
        {a && info?.loading && (
          <View style={st.checking}>
            <ActivityIndicator color={C.blue} size="small" />
            <Text style={st.sheetNote}>Checking which columns you can move it to…</Text>
          </View>
        )}
        {a && info && !info.loading && info.error && <Text style={st.sheetNote}>{info.error}</Text>}
        {a && info && !info.loading && !info.error && info.allowed.length > 0 && (
          <>
            <Text style={st.sheetSection}>Move to</Text>
            {info.allowed.map((s) => (
              <SheetRow key={s} label={statusLabel(sd, s)} detail={`From ${statusLabel(sd, a.task.status)}`} onPress={() => move(a.task, s, info.updatedAt ?? a.task.updatedAt)} />
            ))}
          </>
        )}
        {a && info && !info.loading && !info.error && info.allowed.length === 0 && <Text style={st.sheetNote}>You can&apos;t move this task to another column.</Text>}
        {a && (a.col.id === ARCHIVE_COL || a.col.side === 'initiator') && (
          <>
            <Text style={st.sheetNote}>
              {a.col.id === ARCHIVE_COL
                ? 'Restoring an archived task is done on the WMS board.'
                : boardAdmin
                  ? 'Rulings and archiving are done on the WMS board.'
                  : 'Only an admin can rule on a task. Archiving is done on the WMS board.'}
            </Text>
            <SheetRow
              label="Open the board in WMS"
              onPress={() => {
                setAction(null);
                onOpenWms('/tasks/kanban?side=initiator');
              }}
            />
          </>
        )}
      </Sheet>
    </SafeAreaView>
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
  pad: { paddingHorizontal: 12, paddingTop: 8 },
  menu: { gap: 6, paddingHorizontal: 12, paddingTop: 8 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 12, minHeight: 36, backgroundColor: C.card },
  menuItemOn: { backgroundColor: C.blue, borderColor: C.blue },
  menuText: { color: C.soft, fontSize: 13.5, fontWeight: '700' },
  filters: { gap: 6, paddingHorizontal: 12, paddingTop: 8 },
  filter: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 11, minHeight: 36, backgroundColor: C.card, maxWidth: 220 },
  filterOn: { borderColor: C.blue, backgroundColor: '#EAF2FF' },
  filterText: { color: C.soft, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  filterTextOn: { color: C.blueDeep },
  viewRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 10 },
  viewLabel: { color: C.muted, fontSize: 11, fontWeight: '800', letterSpacing: 0.8 },
  seg: { flexDirection: 'row', borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, padding: 3, backgroundColor: C.card },
  segBtn: { paddingHorizontal: 14, minHeight: 32, borderRadius: 7, justifyContent: 'center' },
  segOn: { backgroundColor: C.blue },
  segText: { color: C.soft, fontSize: 13.5, fontWeight: '700' },
  listView: { flexDirection: 'row', alignItems: 'center', gap: 5, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 11, minHeight: 36, backgroundColor: C.card },
  listViewText: { color: C.soft, fontSize: 13, fontWeight: '700' },
  side: { flexDirection: 'row', alignItems: 'baseline', gap: 8, marginHorizontal: 12, marginTop: 8, borderLeftWidth: 3, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 5 },
  sideLabel: { fontSize: 11.5, fontWeight: '900', letterSpacing: 1 },
  sideCaption: { flex: 1, color: C.muted, fontSize: 11.5 },
  col: { padding: 12, paddingTop: 4, gap: 8, paddingBottom: 40 },
  colHead: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.line, borderTopWidth: 3, paddingHorizontal: 12, paddingVertical: 10 },
  colDot: { width: 10, height: 10, borderRadius: 5 },
  colTitle: { flex: 1, fontSize: 15.5, fontWeight: '800' },
  colCount: { fontSize: 13, fontWeight: '800', borderRadius: 7, paddingHorizontal: 8, paddingVertical: 2, overflow: 'hidden', fontVariant: ['tabular-nums'] },
  hint: { color: C.muted, fontSize: 12.5, paddingHorizontal: 2 },
  nothing: { color: C.muted, fontSize: 13.5, textAlign: 'center', paddingVertical: 28, paddingHorizontal: 12 },
  more: { borderWidth: 1, borderStyle: 'dashed', borderColor: C.lineStrong, borderRadius: 10, paddingVertical: 11, alignItems: 'center' },
  moreText: { color: C.soft, fontSize: 14, fontWeight: '800' },
  loading: { paddingVertical: 60, alignItems: 'center', gap: 10 },
  reloading: { position: 'absolute', top: 8, right: 16 },
  muted: { color: C.muted, fontSize: 13 },
  error: { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', borderWidth: 1, borderRadius: 14, padding: 14, gap: 10 },
  errorText: { color: '#7F1D1D', fontSize: 14, lineHeight: 20 },
  retry: { alignSelf: 'flex-start', backgroundColor: '#b91c1c', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 },
  retryText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  toast: { position: 'absolute', left: 12, right: 12, bottom: 18, flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#0f172a', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12 },
  toastText: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '600' },
  undo: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  undoText: { color: '#93c5fd', fontSize: 14, fontWeight: '800' },
  checking: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10 },
  sheetSection: { color: C.muted, fontSize: 12, fontWeight: '800', letterSpacing: 0.6, paddingHorizontal: 10, paddingTop: 8, textTransform: 'uppercase' },
  sheetNote: { color: C.muted, fontSize: 13.5, padding: 10 },
});
