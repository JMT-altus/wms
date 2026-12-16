import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { FilterSheet, type FilterGroup } from '@/components/dashboard/filter-sheet';
import {
  AgingHeatmap,
  DelegationScorecard,
  DeliveredOnTime,
  DeliveryVsDue,
  OverdueByPerson,
  PeopleToPullUp,
  SentBackWork,
  StatusBy,
  TopPerformers,
  WhoCreatesWork,
} from '@/components/dashboard/sections';
import { Avatar, C, Icon, type IconName } from '@/components/dashboard/ui';
import { AuthError } from '@/lib/auth-api';
import { openWms } from '@/lib/hub';
import { useSession } from '@/lib/session';
import {
  defaultFilters,
  DUE_BUCKETS,
  fetchDashboard,
  fetchFilterOptions,
  fmtDay,
  summaryPills,
  type Dashboard,
  type FilterOptions,
  type Filters,
  type View as ViewMode,
} from '@/lib/wms-dashboard';

/**
 * WMS ▸ Dashboard — the phone version of the web dashboard (wms: app/(app)/page.tsx).
 * Same data (GET /api/mobile/wms-dashboard), same filters and the same ten sections
 * in the same order, laid out for a phone. Opening a person, a task or a task list
 * goes to that WMS page in the browser, already signed in: those pages are not
 * part of the phone app yet.
 */

const SECTIONS = [
  { id: 'overdue-by-person', label: 'Overdue by Person' },
  { id: 'sent-back-work', label: 'Sent-Back Work' },
  { id: 'aging-heatmap', label: 'Aging Heatmap' },
  { id: 'delivery-vs-due', label: 'Delivery vs Due Date' },
  { id: 'status-by-doer', label: 'Status by Doer' },
  { id: 'delegation-scorecard', label: 'Delegation Scorecard' },
  { id: 'who-creates-work', label: 'Who Creates Work' },
  { id: 'top-performers', label: 'Top Performers' },
  { id: 'people-to-pull-up', label: 'People To Pull Up' },
  { id: 'delivered-on-time', label: 'Delivered on Time' },
] as const;
type SectionId = (typeof SECTIONS)[number]['id'];

/** The WMS module's own menu (wms: lib/nav-modules.ts). Archive is admin-only, as on the web. */
const WMS_MENU: { label: string; href: string; icon: IconName; adminOnly?: boolean }[] = [
  { label: 'Tasks', href: '/tasks', icon: 'checklist' },
  { label: 'Kanban', href: '/tasks/kanban', icon: 'kanban' },
  { label: 'Weekly Goals', href: '/weekly-goals', icon: 'flag' },
  { label: 'Archive', href: '/archived', icon: 'archive', adminOnly: true },
];
/** The menu pages the app has its own screens for. */
const NATIVE = new Set(['/tasks', '/tasks/kanban', '/weekly-goals']);

export default function WmsDashboardScreen() {
  const { employee, getIdToken, signOut } = useSession();
  const [filters, setFilters] = useState<Filters>(() => defaultFilters());
  const [data, setData] = useState<Dashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [options, setOptions] = useState<FilterOptions | null>(null);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [departments, setDepartments] = useState<string[]>([]);
  const [sheet, setSheet] = useState<FilterGroup | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [active, setActive] = useState<SectionId>('overdue-by-person');
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const offsets = useRef<Partial<Record<SectionId, number>>>({});
  const request = useRef(0);

  const fail = useCallback(
    (e: unknown, fallback: string) => {
      if (e instanceof AuthError && e.code === 'unauthorised') signOut();
      return e instanceof AuthError ? e.message : fallback;
    },
    [signOut],
  );

  // The dashboard, reloaded whenever the filters change. A slower, older reply never replaces a newer one.
  const load = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const d = await fetchDashboard(await getIdToken(), filters);
      if (id !== request.current) return;
      setData(d);
      // Departments seen in the results feed the Departments filter (see the report: no mobile endpoint lists them).
      setDepartments((cur) => {
        const all = new Set(cur);
        for (const r of [...d.statusTable, ...d.insights.overdueByPerson, ...d.agingTable]) if (r.department?.trim()) all.add(r.department.trim());
        return [...all].sort((a, b) => a.localeCompare(b));
      });
    } catch (e) {
      if (id === request.current) {
        // Don't leave figures on screen that no longer match the chosen filters.
        setData(null);
        setError(fail(e, 'The dashboard could not be loaded. Try again.'));
      }
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [filters, getIdToken, fail]);

  useEffect(() => {
    load();
  }, [load]);

  // Filter lists, once.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const o = await fetchFilterOptions(await getIdToken());
        if (alive) setOptions(o);
      } catch (e) {
        if (alive) setOptionsError(fail(e, 'The filter lists could not be loaded.'));
      }
    })();
    return () => {
      alive = false;
    };
  }, [getIdToken, fail]);

  const onRefresh = async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  };

  const onOpen = useCallback(
    async (href: string) => {
      // Task lists and single tasks open in the app's own Tasks screens; everything else in WMS.
      const one = href.match(/^\/tasks\/([0-9a-f-]{36})$/i);
      if (one) return router.push({ pathname: '/task/[id]', params: { id: one[1]! } });
      if (href === '/tasks' || href.startsWith('/tasks?')) return router.push({ pathname: '/tasks', params: { q: href.slice('/tasks'.length) } });
      if (href === '/tasks/kanban') return router.push('/kanban');
      if (href === '/weekly-goals' || href.startsWith('/weekly-goals?')) {
        const sp = new URLSearchParams(href.slice('/weekly-goals'.length));
        return router.push({ pathname: '/weekly-goals', params: { ...(sp.get('week') ? { week: sp.get('week')! } : {}), ...(sp.get('emp') ? { emp: sp.get('emp')! } : {}) } });
      }
      try {
        await openWms(await getIdToken(), href);
      } catch (e) {
        Alert.alert('Could not open WMS', fail(e, 'Something went wrong. Try again.'));
      }
    },
    [getIdToken, fail],
  );

  const goTo = (id: SectionId) => {
    setActive(id);
    const y = offsets.current[id];
    if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 8), animated: true });
  };
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = e.nativeEvent.contentOffset.y + 40;
    let current: SectionId = SECTIONS[0].id;
    for (const s of SECTIONS) {
      const top = offsets.current[s.id];
      if (top !== undefined && top <= y) current = s.id;
    }
    if (current !== active) setActive(current);
  };
  const mark = (id: SectionId) => (e: { nativeEvent: { layout: { y: number } } }) => {
    offsets.current[id] = e.nativeEvent.layout.y;
  };

  const nameOf = (id: string) => options?.employees.find((e) => e.id === id)?.name ?? '1 employee';
  const chips: { group: FilterGroup; label: string; on: boolean; icon?: IconName }[] = useMemo(
    () => [
      { group: 'date', label: `${fmtDay(filters.start)} – ${fmtDay(filters.end)}`, on: true, icon: 'calendar' },
      { group: 'employees', label: filters.employeeIds.length === 0 ? 'All Employees' : filters.employeeIds.length === 1 ? nameOf(filters.employeeIds[0]!) : `${filters.employeeIds.length} Employees`, on: filters.employeeIds.length > 0 },
      { group: 'due', label: filters.due ? (DUE_BUCKETS.find((b) => b.value === filters.due)?.label ?? 'Due date') : 'All Due Dates', on: !!filters.due },
      { group: 'departments', label: filters.departments.length === 0 ? 'All Departments' : filters.departments.length === 1 ? filters.departments[0]! : `${filters.departments.length} Departments`, on: filters.departments.length > 0 },
      { group: 'priorities', label: filters.priorities.length === 0 ? 'All Priorities' : `${filters.priorities.length} ${filters.priorities.length === 1 ? 'Priority' : 'Priorities'}`, on: filters.priorities.length > 0 },
      { group: 'subjects', label: filters.subjects.length === 0 ? 'All Subjects' : `${filters.subjects.length} ${filters.subjects.length === 1 ? 'Subject' : 'Subjects'}`, on: filters.subjects.length > 0 },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filters, options],
  );

  const setView = (view: ViewMode) => setFilters((f) => (f.view === view ? f : { ...f, view }));

  return (
    <SafeAreaView style={st.page} edges={['top']}>
      {/* Header: brand, title, profile. */}
      <View style={st.header}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} accessibilityRole="button" accessibilityLabel="Back to hub" hitSlop={8} style={st.headerBtn}>
          <Icon name="back" size={20} color={C.ink} />
        </Pressable>
        <Image source={require('@/assets/images/jmt-logo-mark.png')} style={st.logo} contentFit="contain" accessibilityLabel="JMT" />
        <View style={{ flex: 1 }}>
          <Text style={st.brand}>WMS</Text>
          <Text style={st.headerTitle}>Dashboard</Text>
        </View>
        <Pressable onPress={() => setMenuOpen(true)} accessibilityRole="button" accessibilityLabel="Profile menu" hitSlop={8}>
          <Avatar name={employee?.name ?? '?'} size={36} />
        </Pressable>
      </View>

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={st.content}
        onScroll={onScroll}
        scrollEventThrottle={32}
        stickyHeaderIndices={[3]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.blue} />}>
        {/* 0 · The WMS module's pages. */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.menu}>
          <View style={[st.menuItem, st.menuItemOn]} accessibilityRole="tab" accessibilityState={{ selected: true }}>
            <Icon name="dashboard" size={15} color="#fff" />
            <Text style={[st.menuText, { color: '#fff' }]}>Dashboard</Text>
          </View>
          {WMS_MENU.filter((m) => !m.adminOnly || employee?.isAdmin).map((m) => (
            <Pressable key={m.href} onPress={() => onOpen(m.href)} accessibilityRole="button" accessibilityLabel={NATIVE.has(m.href) ? m.label : `${m.label} — opens in WMS`} style={st.menuItem}>
              <Icon name={m.icon} size={15} color={C.soft} />
              <Text style={st.menuText}>{m.label}</Text>
              {!NATIVE.has(m.href) && <Icon name="openNew" size={12} color={C.faint} />}
            </Pressable>
          ))}
        </ScrollView>

        {/* 1 · Doer / Initiator. */}
        <View style={st.viewRow}>
          <Text style={st.viewLabel}>VIEW</Text>
          <View style={st.segment}>
            {(['doer', 'initiator'] as const).map((v) => (
              <Pressable key={v} onPress={() => setView(v)} accessibilityRole="button" accessibilityState={{ selected: filters.view === v }} style={[st.segItem, filters.view === v && st.segOn]}>
                <Text style={[st.segText, filters.view === v && st.segTextOn]}>{v === 'doer' ? 'Doer' : 'Initiator'}</Text>
              </Pressable>
            ))}
          </View>
          {loading && data && <ActivityIndicator size="small" color={C.blue} style={{ marginLeft: 8 }} />}
        </View>

        {/* 2 · Filters. */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.filters}>
          {chips.map((c) => (
            <Pressable key={c.group} onPress={() => setSheet(c.group)} accessibilityRole="button" accessibilityLabel={`Filter: ${c.label}`} style={[st.filter, c.on && st.filterOn]}>
              {c.icon && <Icon name={c.icon} size={14} color={c.on ? C.blueDeep : C.soft} />}
              <Text style={[st.filterText, c.on && st.filterTextOn]} numberOfLines={1}>
                {c.label}
              </Text>
              <Icon name="down" size={12} color={C.muted} />
            </Pressable>
          ))}
        </ScrollView>

        {/* 3 · Section tabs (stay at the top while scrolling). */}
        <View style={st.tabsWrap}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.tabs}>
            {SECTIONS.map((s) => (
              <Pressable key={s.id} onPress={() => goTo(s.id)} accessibilityRole="tab" accessibilityState={{ selected: active === s.id }} style={[st.tab, active === s.id && st.tabOn]}>
                <Text style={[st.tabText, active === s.id && st.tabTextOn]}>{s.id === 'status-by-doer' && filters.view === 'initiator' ? 'Status by Initiator' : s.label}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </View>

        {/* 4 · Body. */}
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
              <Text style={st.loadingText}>Loading the dashboard…</Text>
            </View>
          )}
          {data && (
            <>
              {/* Summary chips: each opens the matching task list in WMS, as on the web. */}
              <View style={st.pills}>
                {summaryPills(data).map((p) => (
                  <Pressable
                    key={p.key}
                    onPress={() => onOpen(p.href)}
                    accessibilityRole="button"
                    accessibilityLabel={`${p.label}: ${p.value}. Opens the task list in WMS`}
                    style={[st.pill, { backgroundColor: `${p.hue}1A`, borderColor: `${p.hue}59` }]}>
                    <View style={[st.pillDot, { backgroundColor: p.hue }]} />
                    <Text style={[st.pillValue, { color: p.deep }]}>{p.value.toLocaleString('en-IN')}</Text>
                    <Text style={[st.pillLabel, { color: p.deep }]}>{p.label}</Text>
                  </Pressable>
                ))}
              </View>

              <View onLayout={mark('overdue-by-person')}>
                <OverdueByPerson rows={data.insights.overdueByPerson} onOpen={onOpen} />
              </View>
              <View onLayout={mark('sent-back-work')}>
                <SentBackWork rows={data.insights.sentBack} onOpen={onOpen} />
              </View>
              <View onLayout={mark('aging-heatmap')}>
                <AgingHeatmap rows={data.agingTable} byCell={data.agingHeatmapData.byCell} hiddenByCell={data.agingHeatmapData.hiddenByCell} onOpen={onOpen} />
              </View>
              <View onLayout={mark('delivery-vs-due')}>
                <DeliveryVsDue data={data.insights.delivery} />
              </View>
              <View onLayout={mark('status-by-doer')}>
                <StatusBy rows={data.statusTable} view={filters.view} onOpen={onOpen} />
              </View>
              <View onLayout={mark('delegation-scorecard')}>
                <DelegationScorecard rows={data.insights.delegationScorecard} onOpen={onOpen} />
              </View>
              <View onLayout={mark('who-creates-work')}>
                <WhoCreatesWork rows={data.insights.whoCreatesWork} onOpen={onOpen} />
              </View>
              <View onLayout={mark('top-performers')}>
                <TopPerformers rows={data.topPerformers} onOpen={onOpen} />
              </View>
              <View onLayout={mark('people-to-pull-up')}>
                <PeopleToPullUp rows={data.insights.pullUp} onOpen={onOpen} />
              </View>
              <View onLayout={mark('delivered-on-time')}>
                <DeliveredOnTime delivery={data.insights.delivery} late={data.lateDeliveries} onOpen={onOpen} />
              </View>

              <Text style={st.updated}>
                Updated {new Date(data.generatedAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })} IST · pull down to refresh
              </Text>
            </>
          )}
        </View>
      </ScrollView>

      <FilterSheet
        visible={sheet !== null}
        initialGroup={sheet}
        filters={filters}
        options={options}
        optionsError={optionsError}
        departments={departments}
        onApply={(f) => {
          setSheet(null);
          setFilters(f);
        }}
        onClose={() => setSheet(null)}
      />

      {/* Profile menu. */}
      <Modal visible={menuOpen} transparent animationType="fade" onRequestClose={() => setMenuOpen(false)}>
        <Pressable style={st.scrim} onPress={() => setMenuOpen(false)} accessibilityLabel="Close menu">
          <View style={st.menuCard}>
            <View style={st.menuHead}>
              <Avatar name={employee?.name ?? '?'} size={40} />
              <View style={{ flex: 1 }}>
                <Text style={st.menuName}>{employee?.name}</Text>
                <Text style={st.menuEmail} numberOfLines={1}>
                  {employee?.email}
                </Text>
              </View>
            </View>
            <Pressable
              onPress={() => {
                setMenuOpen(false);
                router.canGoBack() ? router.back() : router.replace('/');
              }}
              accessibilityRole="button"
              style={st.menuRow}>
              <Icon name="dashboard" size={18} color={C.soft} />
              <Text style={st.menuRowText}>Back to Hub</Text>
            </Pressable>
            <Pressable
              onPress={() => {
                setMenuOpen(false);
                signOut();
              }}
              accessibilityRole="button"
              style={st.menuRow}>
              <Icon name="logout" size={18} color="#b91c1c" />
              <Text style={[st.menuRowText, { color: '#b91c1c' }]}>Sign out</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

const st = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: C.card, borderBottomWidth: 1, borderColor: C.line },
  headerBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  logo: { width: 34, height: 26 },
  brand: { color: C.blue, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  headerTitle: { color: C.ink, fontSize: 18, fontWeight: '800' },
  content: { paddingBottom: 40 },
  menu: { gap: 6, paddingHorizontal: 12, paddingTop: 10 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 12, minHeight: 38, backgroundColor: C.card },
  menuItemOn: { backgroundColor: C.blue, borderColor: C.blue },
  menuText: { color: C.soft, fontSize: 13.5, fontWeight: '700' },
  viewRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingTop: 10 },
  viewLabel: { color: C.muted, fontSize: 11, fontWeight: '800', letterSpacing: 1.5 },
  segment: { flexDirection: 'row', backgroundColor: 'rgba(15,23,42,0.06)', borderRadius: 11, padding: 3 },
  segItem: { paddingHorizontal: 18, paddingVertical: 8, borderRadius: 9, minHeight: 36, justifyContent: 'center' },
  segOn: { backgroundColor: C.card, shadowColor: '#0f172a', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segText: { color: C.muted, fontSize: 14, fontWeight: '600' },
  segTextOn: { color: C.ink, fontWeight: '800' },
  filters: { gap: 6, paddingHorizontal: 12, paddingVertical: 10 },
  filter: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 11, minHeight: 38, backgroundColor: C.card, maxWidth: 220 },
  filterOn: { borderColor: C.blue, backgroundColor: '#EAF2FF' },
  filterText: { color: C.soft, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  filterTextOn: { color: C.blueDeep },
  tabsWrap: { backgroundColor: C.page, paddingVertical: 6, borderBottomWidth: 1, borderColor: C.line },
  tabs: { gap: 4, paddingHorizontal: 12 },
  tab: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: 9 },
  tabOn: { backgroundColor: '#E10600' },
  tabText: { color: C.soft, fontSize: 13, fontWeight: '600' },
  tabTextOn: { color: '#fff', fontWeight: '800' },
  body: { padding: 12, gap: 12 },
  error: { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', borderWidth: 1, borderRadius: 14, padding: 14, gap: 10 },
  errorText: { color: '#7F1D1D', fontSize: 14, lineHeight: 20 },
  retry: { alignSelf: 'flex-start', backgroundColor: '#b91c1c', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 },
  retryText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  loading: { paddingVertical: 60, alignItems: 'center', gap: 10 },
  loadingText: { color: C.muted, fontSize: 14 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 11, minHeight: 34 },
  pillDot: { width: 8, height: 8, borderRadius: 4 },
  pillValue: { fontSize: 14.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  pillLabel: { fontSize: 12.5, fontWeight: '700' },
  updated: { color: C.muted, fontSize: 12, textAlign: 'center', marginTop: 4 },
  scrim: { flex: 1, backgroundColor: 'rgba(15,23,42,0.35)', alignItems: 'flex-end', paddingTop: 70, paddingHorizontal: 12 },
  menuCard: { width: 280, backgroundColor: C.card, borderRadius: 16, padding: 8, shadowColor: '#0f172a', shadowOpacity: 0.2, shadowRadius: 20, elevation: 8 },
  menuHead: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderBottomWidth: 1, borderColor: C.line, marginBottom: 4 },
  menuName: { color: C.ink, fontSize: 15, fontWeight: '800' },
  menuEmail: { color: C.muted, fontSize: 12.5 },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10, minHeight: 46, borderRadius: 10 },
  menuRowText: { color: C.ink, fontSize: 15, fontWeight: '600' },
});
