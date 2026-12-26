import { router, useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { C, Icon, type IconName } from '@/components/dashboard/ui';
import { AuthError } from '@/lib/auth-api';
import { useSession } from '@/lib/session';
import { fetchPerformance, PERIOD_LABELS, PERIOD_TAB, STAR_DEPARTMENTS, STAR_FRAMEWORK, STAR_PURPOSE, type Performance, type Period, type Ranking } from '@/lib/wms-goals';

/**
 * WMS ▸ Weekly Goals ▸ Performance Dashboard — the phone version of the web
 * dashboard (wms: app/(app)/weekly-goals/dashboard/page.tsx and
 * components/weekly-goals/weekly-goals-dashboard.tsx). Every number comes from
 * the server's own queries (GET /api/mobile/weekly-goals/performance): Star of
 * the Month, the three Performer cards, the 8-week average (the team's for an
 * admin, your own otherwise) and the leaderboards. Nothing is worked out here.
 */

const PERFORMER_TONE: Record<Period, { icon: IconName; base: string; deep: string; bg: string }> = {
  week: { icon: 'trophy', base: '#3b82f6', deep: '#1d4ed8', bg: '#eff6ff' },
  month: { icon: 'trophy', base: '#6366f1', deep: '#4338ca', bg: '#eef2ff' },
  year: { icon: 'taskAlt', base: '#14b8a6', deep: '#0f766e', bg: '#f0fdfa' },
};
const MEDAL: Record<number, { bg: string; fg: string }> = { 1: { bg: '#FDE9B8', fg: '#b45309' }, 2: { bg: '#E2E8F0', fg: '#334155' }, 3: { bg: '#FED7AA', fg: '#c2410c' } };

export default function GoalsPerformanceScreen() {
  const { getIdToken, signOut } = useSession();
  const [data, setData] = useState<Performance | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [period, setPeriod] = useState<Period>('week');
  const [framework, setFramework] = useState(false);
  const request = useRef(0);

  const load = useCallback(async () => {
    const id = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const d = await fetchPerformance(await getIdToken());
      if (id === request.current) setData(d);
    } catch (e) {
      if (e instanceof AuthError && e.code === 'unauthorised') signOut();
      if (id === request.current) setError(e instanceof AuthError ? e.message : 'The dashboard could not be loaded. Try again.');
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [getIdToken, signOut]);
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

  const ranking: Ranking[] = data?.rankings[period] ?? [];
  const star = data?.starOfMonth;

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <View style={s.header}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/weekly-goals'))} accessibilityRole="button" accessibilityLabel="Back to Weekly Goals" hitSlop={8} style={s.headerBtn}>
          <Icon name="back" size={20} color={C.ink} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={s.brand}>WMS · WEEKLY GOALS</Text>
          <Text style={s.headerTitle}>Performance Dashboard</Text>
        </View>
      </View>
      <ScrollView contentContainerStyle={s.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.blue} />}>
        <Text style={s.lead}>% done, week-over-week, and who&apos;s leading the pack.</Text>
        {!data && loading ? (
          <View style={s.loading}>
            <ActivityIndicator color={C.blue} />
            <Text style={s.muted}>Loading the dashboard…</Text>
          </View>
        ) : error && !data ? (
          <View style={s.error}>
            <Text style={s.errorText}>{error}</Text>
            <Pressable onPress={load} accessibilityRole="button" style={s.retry}>
              <Text style={s.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : data ? (
          <>
            {/* Star of the Month. */}
            <View style={s.star}>
              <View style={s.starTop}>
                <Icon name="trophy" size={15} color="#CFE1FF" />
                <Text style={s.starKicker}>STAR OF THE MONTH</Text>
              </View>
              {star ? (
                <>
                  <Text style={s.starName} testID="star-name">{star.employeeName}</Text>
                  <Text style={s.starStats} testID="star-stats">
                    {star.tasksDone} tasks · {star.goalsDone} goals · {star.onTimePct}% on-time · {star.presentDays}d present · {star.incentivesWon} incentives
                  </Text>
                  <Text style={s.starNote}>Scored across tasks, weekly goals, attendance &amp; incentives this month</Text>
                </>
              ) : (
                <Text style={s.starEmpty}>No standout yet this month — keep going.</Text>
              )}
              <Pressable onPress={() => setFramework((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: framework }} style={s.starBtn}>
                <Text style={s.starBtnText}>{framework ? 'Hide framework' : 'View framework'}</Text>
              </Pressable>
              {framework && (
                <View style={{ gap: 14, marginTop: 6 }}>
                  <View style={{ gap: 4 }}>
                    <Text style={s.fwHead}>PURPOSE</Text>
                    <Text style={s.fwText}>{STAR_PURPOSE}</Text>
                  </View>
                  {STAR_FRAMEWORK.map((sec) => (
                    <View key={sec.title} style={{ gap: 3 }}>
                      <Text style={s.fwHead}>{sec.title.toUpperCase()}</Text>
                      {sec.points.map((p, i) => (
                        <Text key={i} style={s.fwText}>
                          • {p}
                        </Text>
                      ))}
                    </View>
                  ))}
                  <Text style={s.fwHead}>DEPARTMENT-SPECIFIC CONSIDERATIONS</Text>
                  {STAR_DEPARTMENTS.map((d) => (
                    <View key={d.dept} style={{ gap: 3 }}>
                      <Text style={s.fwDept}>{d.dept}</Text>
                      {d.points.map((p, i) => (
                        <Text key={i} style={s.fwText}>
                          • {p}
                        </Text>
                      ))}
                    </View>
                  ))}
                </View>
              )}
            </View>

            {/* Performer of the week / month / year. */}
            {(['week', 'month', 'year'] as Period[]).map((p) => {
              const t = PERFORMER_TONE[p];
              const perf = data.performers[p];
              return (
                <View key={p} style={[s.perf, { borderTopColor: t.base }]}>
                  <View style={[s.perfIcon, { backgroundColor: t.bg }]}>
                    <Icon name={t.icon} size={16} color={t.deep} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[s.perfLabel, { color: t.deep }]}>{PERIOD_LABELS[p].toUpperCase()}</Text>
                    {perf ? (
                      <>
                        <Text style={s.perfName} testID={`perf-${p}-name`}>{perf.employeeName}</Text>
                        <Text style={s.perfMeta} testID={`perf-${p}-line`}>
                          {perf.avgPct}% avg · {perf.completed}/{perf.goals} done
                        </Text>
                      </>
                    ) : (
                      <Text style={s.perfMeta}>No goals yet</Text>
                    )}
                  </View>
                </View>
              );
            })}

            {/* The last 8 weeks. */}
            <Text style={s.h2} testID="trend-title">{data.trendScope} average % done — last 8 weeks</Text>
            <View style={s.trend} accessibilityLabel={`${data.trendScope} average % done, last 8 weeks: ${data.trend.map((t) => `${t.label} ${t.avgPct}%`).join(', ')}`}>
              {data.trend.map((pt) => (
                <View key={pt.weekStart} style={s.bar}>
                  <Text style={s.barPct}>{pt.avgPct}%</Text>
                  <View style={s.barTrack}>
                    <View style={[s.barFill, { height: `${Math.max(2, pt.avgPct)}%`, opacity: pt.goals === 0 ? 0.18 : 1 }]} />
                  </View>
                  <Text style={s.barLabel}>{pt.label.slice(0, 5)}</Text>
                </View>
              ))}
            </View>

            {/* Leaderboard. */}
            <View style={s.boardHead}>
              <Text style={s.h1}>Leaderboard</Text>
            </View>
            <View style={s.tabs} accessibilityRole="tablist">
              {(['week', 'month', 'year'] as Period[]).map((p) => (
                <Pressable key={p} onPress={() => setPeriod(p)} accessibilityRole="tab" accessibilityState={{ selected: period === p }} aria-selected={period === p} style={[s.tab, period === p && s.tabOn]}>
                  <Text style={[s.tabText, period === p && { color: '#fff' }]}>{PERIOD_TAB[p]}</Text>
                </Pressable>
              ))}
            </View>
            {ranking.length === 0 ? (
              <View style={s.emptyBox}>
                <Text style={s.emptyText}>No goals recorded for this period yet.</Text>
              </View>
            ) : (
              <View style={s.list}>
                {ranking.map((r, i) => {
                  const rank = i + 1;
                  const mine = r.employeeId === data.me.id;
                  const medal = MEDAL[rank];
                  return (
                    <View key={r.employeeId} style={[s.rankRow, mine && s.rankMine]} accessibilityLabel={`Rank ${rank}: ${r.employeeName}${mine ? ' (you)' : ''}, ${r.goals} goals, ${r.completed} completed, ${r.avgPct}% average`}>
                      <View style={[s.rankBadge, medal && { backgroundColor: medal.bg }]}>
                        {medal ? <Icon name="trophy" size={14} color={medal.fg} /> : <Text style={s.rankNo}>{rank}</Text>}
                      </View>
                      <View style={{ flex: 1, gap: 4 }}>
                        <Text style={s.rankName} numberOfLines={1}>
                          {r.employeeName}
                          {mine ? <Text style={s.you}>  YOU</Text> : null}
                        </Text>
                        <View style={s.rankBarRow}>
                          <View style={s.rankTrack}>
                            <View style={[s.rankFill, { width: `${r.avgPct}%` }]} />
                          </View>
                          <Text style={s.rankPct}>{r.avgPct}%</Text>
                        </View>
                        <Text style={s.rankMeta}>
                          {r.goals} goals · {r.completed} completed
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: C.card, borderBottomWidth: 1, borderColor: C.line },
  headerBtn: { width: 32, height: 36, alignItems: 'center', justifyContent: 'center' },
  brand: { color: C.blue, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  headerTitle: { color: C.ink, fontSize: 18, fontWeight: '800' },
  content: { padding: 12, gap: 10, paddingBottom: 50 },
  lead: { color: C.muted, fontSize: 13.5 },
  loading: { paddingVertical: 60, alignItems: 'center', gap: 10 },
  muted: { color: C.muted, fontSize: 13 },
  error: { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', borderWidth: 1, borderRadius: 14, padding: 14, gap: 10 },
  errorText: { color: '#7F1D1D', fontSize: 14, lineHeight: 20 },
  retry: { alignSelf: 'flex-start', backgroundColor: '#b91c1c', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 },
  retryText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  star: { backgroundColor: '#12284A', borderRadius: 16, padding: 16, gap: 4 },
  starTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  starKicker: { color: 'rgba(255,255,255,0.72)', fontSize: 11, fontWeight: '800', letterSpacing: 1.8 },
  starName: { color: '#fff', fontSize: 23, fontWeight: '900', marginTop: 2 },
  starStats: { color: 'rgba(255,255,255,0.72)', fontSize: 12.5, fontWeight: '600' },
  starNote: { color: 'rgba(255,255,255,0.45)', fontSize: 12, fontWeight: '600' },
  starEmpty: { color: 'rgba(255,255,255,0.82)', fontSize: 14, fontWeight: '600', marginTop: 2 },
  starBtn: { alignSelf: 'flex-start', marginTop: 10, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)', borderRadius: 10, paddingHorizontal: 12, minHeight: 38, justifyContent: 'center' },
  starBtnText: { color: '#fff', fontSize: 13, fontWeight: '700' },
  fwHead: { color: '#CFE1FF', fontSize: 11.5, fontWeight: '900', letterSpacing: 0.8 },
  fwDept: { color: 'rgba(255,255,255,0.92)', fontSize: 13, fontWeight: '900' },
  fwText: { color: 'rgba(255,255,255,0.82)', fontSize: 13, lineHeight: 19 },
  perf: { flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, borderTopWidth: 3, padding: 12 },
  perfIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  perfLabel: { fontSize: 11, fontWeight: '900', letterSpacing: 0.6 },
  perfName: { color: C.ink, fontSize: 17, fontWeight: '800', marginTop: 2 },
  perfMeta: { color: C.muted, fontSize: 12.5, fontWeight: '600', marginTop: 1 },
  h2: { color: C.ink, fontSize: 15.5, fontWeight: '800', marginTop: 6 },
  h1: { color: C.ink, fontSize: 20, fontWeight: '900' },
  trend: { flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 170, backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 12 },
  bar: { flex: 1, alignItems: 'center', gap: 4, height: '100%' },
  barPct: { color: C.soft, fontSize: 11, fontWeight: '900', fontVariant: ['tabular-nums'] },
  barTrack: { flex: 1, width: '100%', justifyContent: 'flex-end' },
  barFill: { width: '100%', borderTopLeftRadius: 5, borderTopRightRadius: 5, backgroundColor: '#E10600' },
  barLabel: { color: C.muted, fontSize: 10, fontWeight: '700' },
  boardHead: { marginTop: 8 },
  tabs: { flexDirection: 'row', borderWidth: 1, borderColor: C.line, borderRadius: 999, backgroundColor: C.card, padding: 3, alignSelf: 'flex-start' },
  tab: { paddingHorizontal: 14, minHeight: 34, borderRadius: 999, justifyContent: 'center' },
  tabOn: { backgroundColor: '#E10600' },
  tabText: { color: C.soft, fontSize: 13, fontWeight: '800' },
  emptyBox: { backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 26, alignItems: 'center' },
  emptyText: { color: C.muted, fontSize: 14, fontWeight: '600', textAlign: 'center' },
  list: { backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, overflow: 'hidden' },
  rankRow: { flexDirection: 'row', gap: 12, alignItems: 'center', paddingHorizontal: 12, paddingVertical: 11, borderBottomWidth: 1, borderColor: C.line },
  rankMine: { backgroundColor: 'rgba(225,6,0,0.05)' },
  rankBadge: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  rankNo: { color: C.muted, fontSize: 14, fontWeight: '900' },
  rankName: { color: C.ink, fontSize: 15, fontWeight: '800' },
  you: { color: '#E10600', fontSize: 11, fontWeight: '900' },
  rankBarRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rankTrack: { flex: 1, height: 8, borderRadius: 999, backgroundColor: 'rgba(15,23,42,0.06)', overflow: 'hidden' },
  rankFill: { height: '100%', borderRadius: 999, backgroundColor: '#22c55e' },
  rankPct: { width: 42, textAlign: 'right', color: C.ink, fontSize: 13.5, fontWeight: '900', fontVariant: ['tabular-nums'] },
  rankMeta: { color: C.muted, fontSize: 12, fontWeight: '600' },
});
