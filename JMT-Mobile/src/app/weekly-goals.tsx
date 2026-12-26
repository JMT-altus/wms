import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Avatar, C, Icon, SearchField, type IconName } from '@/components/dashboard/ui';
import { DeleteGoalDialog, GoalCard, GoalForm, PctDialog, type GoalFormValue } from '@/components/goals/goal-ui';
import { Sheet, SheetRow } from '@/components/tasks/task-ui';
import { AuthError } from '@/lib/auth-api';
import { openWms } from '@/lib/hub';
import { useSession } from '@/lib/session';
import { avgPct, carryOverGoal, createGoal, deleteGoal, editGoal, fetchGoals, points, setGoalIncentive, setGoalPct, type GoalRow, type GoalsWeek } from '@/lib/wms-goals';

/**
 * WMS ▸ Weekly Goals — the phone version of the web planner
 * (wms: app/(app)/weekly-goals/page.tsx, components/weekly-goals/weekly-goals-board.tsx).
 *
 * Same weeks (Monday–Sunday, IST, worked out by the server), same scope (a
 * non-admin sees only their own goals; an admin sees the whole team or picks
 * one person), the person's KRA & criteria, and the same actions through the
 * same server code: add, edit, % done, carry over, delete, and the admin's
 * incentive amount. Import opens the web's own import (it needs a file picker
 * the app does not have). The Performance Dashboard is a screen of its own.
 */

const WMS_MENU: { label: string; href: string; icon: IconName }[] = [{ label: 'Archive', href: '/archived', icon: 'archive' }];
const IMPORT_HEADERS = ['Client', 'Subject', 'Priority', 'Incentive', 'KPI', 'Target', '% Done', 'Explanation', 'Link'];
const BLANK: GoalFormValue = { client: '', subject: '', priority: 'imp_not_urgent', incentive: false, kpi: false, targetDone: '', explanation: '', linkUrl: '', incentiveAmount: 0 };
const norm = (s: string | null | undefined) => (s ?? '').trim() || null;

export default function WeeklyGoalsScreen() {
  const { employee, getIdToken, signOut } = useSession();
  const isAdmin = !!employee?.isAdmin;
  const params = useLocalSearchParams<{ week?: string; emp?: string }>();
  const [week, setWeek] = useState<string | null>(params.week ?? null);
  const [emp, setEmp] = useState<string | null>(params.emp ?? null);
  const [data, setData] = useState<GoalsWeek | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [form, setForm] = useState<{ mode: 'add' | 'edit'; row?: GoalRow } | null>(null);
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionRow, setActionRow] = useState<GoalRow | null>(null);
  const [pctRow, setPctRow] = useState<GoalRow | null>(null);
  const [pctSaving, setPctSaving] = useState(false);
  const [pctError, setPctError] = useState<string | null>(null);
  const [delRow, setDelRow] = useState<GoalRow | null>(null);
  const [delPending, setDelPending] = useState(false);
  const [delError, setDelError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQ, setPickerQ] = useState('');
  const [importOpen, setImportOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const request = useRef(0);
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
      const d = await fetchGoals(await getIdToken(), week, emp);
      if (id === request.current) setData(d);
    } catch (e) {
      if (id === request.current) setError(fail(e, 'Weekly goals could not be loaded. Try again.'));
    } finally {
      if (id === request.current) setLoading(false);
    }
  }, [week, emp, getIdToken, fail]);

  // Loads on open, on every week / person change, and on coming back to the screen.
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
  const showToast = useCallback((m: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(m);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, []);
  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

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

  // The whole-team view lists each person's goals under their name (the web's grouping).
  const groups = useMemo(() => {
    const m = new Map<string, { name: string; rows: GoalRow[] }>();
    for (const r of data?.rows ?? []) {
      if (!m.has(r.employeeId)) m.set(r.employeeId, { name: r.employeeName, rows: [] });
      m.get(r.employeeId)!.rows.push(r);
    }
    return [...m.entries()];
  }, [data]);
  const showingAll = data?.scope === 'all';
  const scopeName = showingAll ? 'All team members' : data?.employees.find((e) => e.id === data?.scope)?.name ?? data?.criteria?.name ?? employee?.name ?? '';
  const pickerList = useMemo(() => (data?.employees ?? []).filter((e) => !pickerQ.trim() || e.name.toLowerCase().includes(pickerQ.trim().toLowerCase())), [data, pickerQ]);

  // ── Writes: the web board's actions, through the same server code ─────
  const saveForm = async (v: GoalFormValue) => {
    if (!data || !form) return;
    setFormSaving(true);
    setFormError(null);
    try {
      const token = await getIdToken();
      if (form.mode === 'add') {
        await createGoal(token, data.scope, data.week.start, { client: norm(v.client), subject: norm(v.subject), priority: v.priority, incentive: v.incentive, kpi: v.kpi, targetDone: norm(v.targetDone) });
        showToast('Priority added.');
      } else {
        const row = form.row!;
        const patch: Record<string, unknown> = {};
        if (norm(v.client) !== row.client) patch.client = norm(v.client);
        if (norm(v.subject) !== row.subject) patch.subject = norm(v.subject);
        if (v.priority !== row.priority) patch.priority = v.priority;
        if (v.kpi !== row.kpi) patch.kpi = v.kpi;
        if (norm(v.targetDone) !== row.targetDone) patch.targetDone = norm(v.targetDone);
        if (norm(v.explanation) !== row.explanation) patch.explanation = norm(v.explanation);
        if (norm(v.linkUrl) !== row.linkUrl) patch.linkUrl = norm(v.linkUrl);
        // On the web an admin's Incentive goes through the admin-only incentive action (with its ₹ amount); anyone else's is an edit.
        if (!data.me.isAdmin && v.incentive !== row.incentive) patch.incentive = v.incentive;
        if (Object.keys(patch).length) await editGoal(token, row.id, patch);
        const incentiveChanged = data.me.isAdmin && (v.incentive !== row.incentive || (v.incentive && v.incentiveAmount !== row.incentiveAmount));
        if (incentiveChanged) await setGoalIncentive(token, row.id, v.incentive, v.incentiveAmount);
        showToast(incentiveChanged ? (v.incentive && v.incentiveAmount > 0 ? 'Saved. Incentive saved to the Incentive tab.' : 'Saved. Incentive cleared.') : 'Saved.');
      }
      setForm(null);
      await load();
    } catch (e) {
      setFormError(fail(e, 'The goal could not be saved. Try again.'));
    } finally {
      setFormSaving(false);
    }
  };
  const savePct = async (n: number) => {
    if (!pctRow) return;
    setPctSaving(true);
    setPctError(null);
    try {
      await setGoalPct(await getIdToken(), pctRow.id, n);
      setPctRow(null);
      showToast(`% done set to ${n}%.`);
      await load();
    } catch (e) {
      setPctError(fail(e, '% done could not be saved. Try again.'));
    } finally {
      setPctSaving(false);
    }
  };
  const carry = async (row: GoalRow) => {
    setActionRow(null);
    try {
      await carryOverGoal(await getIdToken(), row);
      showToast('Carried over to the next week.');
      await load();
    } catch (e) {
      Alert.alert('Not carried over', fail(e, 'Something went wrong. Try again.'));
    }
  };
  const confirmDelete = async () => {
    if (!delRow) return;
    setDelPending(true);
    setDelError(null);
    try {
      await deleteGoal(await getIdToken(), delRow.id);
      setDelRow(null);
      showToast('Goal deleted.');
      await load();
    } catch (e) {
      setDelError(fail(e, 'The goal could not be deleted. Try again.'));
    } finally {
      setDelPending(false);
    }
  };

  const openEdit = (row: GoalRow) => {
    setFormError(null);
    setForm({ mode: 'edit', row });
  };
  const openAdd = () => {
    setFormError(null);
    setForm({ mode: 'add' });
  };
  const formInitial: GoalFormValue = useMemo(
    () =>
      form?.mode === 'edit' && form.row
        ? { client: form.row.client ?? '', subject: form.row.subject ?? '', priority: form.row.priority, incentive: form.row.incentive, kpi: form.row.kpi, targetDone: form.row.targetDone ?? '', explanation: form.row.explanation ?? '', linkUrl: form.row.linkUrl ?? '', incentiveAmount: form.row.incentiveAmount }
        : BLANK,
    [form],
  );

  const renderCards = (rows: GoalRow[]) =>
    rows.map((r, i) => <GoalCard key={r.id} row={r} srNo={i + 1} priorities={data?.priorities ?? []} onOpen={() => openEdit(r)} onMore={() => setActionRow(r)} onPct={() => { setPctError(null); setPctRow(r); }} />);

  const crit = data?.criteria;
  const kra = points(crit?.kra ?? null);
  const crits = points(crit?.criteria ?? null);

  return (
    <SafeAreaView style={st.page} edges={['top']}>
      <View style={st.header}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8} style={st.headerBtn}>
          <Icon name="back" size={20} color={C.ink} />
        </Pressable>
        <Image source={require('@/assets/images/jmt-logo-mark.png')} style={st.logo} contentFit="contain" accessibilityLabel="JMT" />
        <View style={{ flex: 1 }}>
          <Text style={st.brand}>WMS</Text>
          <Text style={st.headerTitle} numberOfLines={1}>
            Weekly Goals
          </Text>
        </View>
        {data?.canAdd && (
          <Pressable onPress={openAdd} accessibilityRole="button" accessibilityLabel="Add priority" style={[st.round, st.newBtn]}>
            <Icon name="plus" size={20} color="#fff" />
          </Pressable>
        )}
        <Pressable onPress={() => setMenuOpen(true)} accessibilityRole="button" accessibilityLabel="Profile menu" hitSlop={6}>
          <Avatar name={employee?.name ?? '?'} size={34} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={st.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={C.blue} />}>
        {/* The WMS module's pages. */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={st.menu}>
          <Pressable onPress={() => router.dismissTo('/wms')} accessibilityRole="button" style={st.menuItem}>
            <Icon name="dashboard" size={15} color={C.soft} />
            <Text style={st.menuText}>Dashboard</Text>
          </Pressable>
          <Pressable onPress={() => router.dismissTo('/tasks')} accessibilityRole="button" style={st.menuItem}>
            <Icon name="checklist" size={15} color={C.soft} />
            <Text style={st.menuText}>Tasks</Text>
          </Pressable>
          <Pressable onPress={() => router.dismissTo('/kanban')} accessibilityRole="button" style={st.menuItem}>
            <Icon name="kanban" size={15} color={C.soft} />
            <Text style={st.menuText}>Kanban</Text>
          </Pressable>
          <View style={[st.menuItem, st.menuItemOn]} accessibilityRole="tab" accessibilityState={{ selected: true }} aria-selected>
            <Icon name="target" size={15} color="#fff" />
            <Text style={[st.menuText, { color: '#fff' }]}>Weekly Goals</Text>
          </View>
          {isAdmin &&
            WMS_MENU.map((m) => (
              <Pressable key={m.href} onPress={() => onOpenWms(m.href)} accessibilityRole="button" accessibilityLabel={`${m.label} — opens in WMS`} style={st.menuItem}>
                <Icon name={m.icon} size={15} color={C.soft} />
                <Text style={st.menuText}>{m.label}</Text>
                <Icon name="openNew" size={12} color={C.faint} />
              </Pressable>
            ))}
        </ScrollView>

        <View style={st.pad}>
          <Text style={st.title} accessibilityRole="header">
            Weekly Goals
          </Text>
          <Text style={st.lead}>Top priorities each team member commits to finishing this week.</Text>
          <View style={st.actions}>
            <Pressable onPress={() => setImportOpen(true)} accessibilityRole="button" style={st.outlineBtn}>
              <Icon name="share" size={15} color={C.ink} />
              <Text style={st.outlineText}>Import file</Text>
            </Pressable>
            <Pressable onPress={() => router.push('/goals-performance')} accessibilityRole="button" style={st.primaryBtn}>
              <Icon name="trophy" size={15} color="#fff" />
              <Text style={st.primaryText}>Performance Dashboard</Text>
            </Pressable>
          </View>

          {/* Week: previous, this one, next — the server's Monday-to-Sunday weeks. */}
          {data && (
            <View style={st.weekRow}>
              <View style={st.week}>
                <Pressable onPress={() => setWeek(data.week.prev)} accessibilityRole="button" accessibilityLabel="Previous week" style={st.weekBtn}>
                  <Icon name="back" size={18} color={C.ink} />
                </Pressable>
                <View style={st.weekLabel} accessibilityLabel={`Week ${data.week.label}`}>
                  <Icon name="calendar" size={15} color={C.muted} />
                  <Text style={st.weekText}>{data.week.label}</Text>
                </View>
                <Pressable onPress={() => setWeek(data.week.next)} accessibilityRole="button" accessibilityLabel="Next week" style={st.weekBtn}>
                  <Icon name="right" size={18} color={C.ink} />
                </Pressable>
              </View>
              {!data.week.isCurrent && (
                <Pressable onPress={() => setWeek(data.week.thisWeek)} accessibilityRole="button" style={st.thisWeek}>
                  <Text style={st.thisWeekText}>This week</Text>
                </Pressable>
              )}
            </View>
          )}
          {data?.me.isAdmin && (
            <Pressable onPress={() => { setPickerQ(''); setPickerOpen(true); }} accessibilityRole="button" accessibilityLabel={`Team member: ${scopeName}`} style={st.picker}>
              <Icon name={showingAll ? 'group' : 'person'} size={16} color={C.soft} />
              <Text style={st.pickerText} numberOfLines={1}>
                {scopeName}
              </Text>
              <Icon name="down" size={14} color={C.muted} />
            </Pressable>
          )}
        </View>

        <View style={st.body}>
          {!data && loading ? (
            <View style={st.loading}>
              <ActivityIndicator color={C.blue} />
              <Text style={st.muted}>Loading weekly goals…</Text>
            </View>
          ) : error ? (
            <View style={st.error}>
              <Text style={st.errorText}>{error}</Text>
              <Pressable onPress={load} accessibilityRole="button" style={st.retry}>
                <Text style={st.retryText}>Try again</Text>
              </Pressable>
            </View>
          ) : data ? (
            <>
              {loading && <ActivityIndicator color={C.blue} style={{ alignSelf: 'flex-end' }} />}
              {/* KRA & criteria for the person in view (the web's criteria card). */}
              {crit && (
                <View style={st.crit}>
                  <View style={st.critHead}>
                    <Icon name="target" size={16} color="#E10600" />
                    <Text style={st.critTitle}>KRA &amp; Performance criteria{data.me.isAdmin && crit.isSomeoneElse ? ` — ${crit.name}` : ''}</Text>
                  </View>
                  {kra.length || crits.length ? (
                    <>
                      {[['KEY RESULT AREAS', kra, 'No KRA set yet.'] as const, ['EVALUATION CRITERIA', crits, 'No criteria set yet.'] as const].map(([label, list, none]) =>
                        list.length || data.me.isAdmin ? (
                          <View key={label} style={{ gap: 6 }}>
                            <Text style={st.critLabel}>{label}</Text>
                            {list.length ? (
                              <View style={st.critChips}>
                                {list.map((p, i) => (
                                  <Text key={i} style={st.critChip}>
                                    {p.toUpperCase()}
                                  </Text>
                                ))}
                              </View>
                            ) : (
                              <Text style={st.muted}>{none}</Text>
                            )}
                          </View>
                        ) : null,
                      )}
                    </>
                  ) : (
                    <Text style={st.muted}>{data.me.isAdmin ? 'No KRA or criteria set yet.' : 'Not set yet.'}</Text>
                  )}
                  {data.me.isAdmin && (
                    <Pressable onPress={() => onOpenWms(`/weekly-goals?week=${data.week.start}&emp=${crit.employeeId}`)} accessibilityRole="button" style={st.critEdit}>
                      <Text style={st.critEditText}>Edit KRA & criteria in WMS</Text>
                      <Icon name="openNew" size={12} color={C.blue} />
                    </Pressable>
                  )}
                </View>
              )}

              {showingAll ? (
                groups.length === 0 ? (
                  <View style={st.empty}>
                    <Icon name="target" size={26} color={C.faint} />
                    <Text style={st.emptyTitle}>No weekly goals set yet.</Text>
                    <Text style={st.emptyText}>Pick a team member, then add their top priorities for the week.</Text>
                    <Pressable onPress={() => { setPickerQ(''); setPickerOpen(true); }} accessibilityRole="button" style={st.emptyBtn}>
                      <Text style={st.emptyBtnText}>Pick a team member</Text>
                    </Pressable>
                  </View>
                ) : (
                  groups.map(([id, grp]) => (
                    <View key={id} style={{ gap: 8 }}>
                      <Pressable onPress={() => setEmp(id)} accessibilityRole="button" accessibilityLabel={`${grp.name}: ${grp.rows.length} goals, ${avgPct(grp.rows)}% average — show only ${grp.name}`} style={st.groupHead}>
                        <Text style={st.groupName}>{grp.name}</Text>
                        <Text style={st.groupMeta}>
                          · {grp.rows.length} {grp.rows.length === 1 ? 'goal' : 'goals'} · {avgPct(grp.rows)}% avg
                        </Text>
                        <Icon name="right" size={14} color={C.muted} />
                      </Pressable>
                      {renderCards(grp.rows)}
                    </View>
                  ))
                )
              ) : data.rows.length === 0 ? (
                <View style={st.empty}>
                  <Icon name="target" size={26} color={C.faint} />
                  <Text style={st.emptyTitle}>No goals for this week yet.</Text>
                  <Text style={st.emptyText}>{data.canAdd ? 'Add the top priorities for this week.' : 'Nothing has been set for this week.'}</Text>
                  {data.canAdd && (
                    <Pressable onPress={openAdd} accessibilityRole="button" style={st.emptyBtn}>
                      <Text style={st.emptyBtnText}>Add priority</Text>
                    </Pressable>
                  )}
                </View>
              ) : (
                <>
                  <Text style={st.muted}>
                    {data.rows.length} {data.rows.length === 1 ? 'goal' : 'goals'} · {avgPct(data.rows)}% average done
                  </Text>
                  {renderCards(data.rows)}
                  {data.canAdd && (
                    <Pressable onPress={openAdd} accessibilityRole="button" style={st.addRow}>
                      <Icon name="plus" size={16} color={C.blue} />
                      <Text style={st.addRowText}>Add priority</Text>
                    </Pressable>
                  )}
                </>
              )}
            </>
          ) : null}
        </View>
      </ScrollView>

      {toast && (
        <View style={st.toast} accessibilityRole="alert">
          <Text style={st.toastText}>{toast}</Text>
        </View>
      )}

      <GoalForm
        visible={!!form}
        mode={form?.mode ?? 'add'}
        title={form?.mode === 'edit' ? 'Edit goal' : 'Add priority'}
        subtitle={`${form?.mode === 'edit' ? form.row?.employeeName : scopeName} · ${data?.week.label ?? ''}`}
        initial={formInitial}
        isAdmin={!!data?.me.isAdmin}
        priorities={data?.priorities ?? []}
        clientOptions={data?.clientOptions ?? []}
        subjectOptions={data?.subjectOptions ?? []}
        saving={formSaving}
        error={formError}
        onSave={saveForm}
        onClose={() => setForm(null)}
      />
      <PctDialog row={pctRow} saving={pctSaving} error={pctError} onSave={savePct} onClose={() => setPctRow(null)} />
      <DeleteGoalDialog row={delRow} pending={delPending} error={delError} onConfirm={confirmDelete} onClose={() => setDelRow(null)} />

      <Sheet visible={!!actionRow} title={actionRow ? actionRow.client || actionRow.subject || 'Goal' : 'Goal'} onClose={() => setActionRow(null)}>
        <SheetRow label="Edit goal" onPress={() => { const r = actionRow!; setActionRow(null); openEdit(r); }} />
        <SheetRow label="Set % done" detail={actionRow ? `Now ${actionRow.pctDone}%` : undefined} onPress={() => { const r = actionRow!; setActionRow(null); setPctError(null); setPctRow(r); }} />
        <SheetRow
          label="Carry over to next week"
          detail={actionRow && actionRow.pctDone > 0 && actionRow.pctDone < 100 ? `Keeps its ${actionRow.pctDone}% progress` : 'Starts again at 0%'}
          onPress={() => carry(actionRow!)}
        />
        <SheetRow label="Delete goal" danger onPress={() => { const r = actionRow!; setActionRow(null); setDelError(null); setDelRow(r); }} />
      </Sheet>

      <Sheet visible={pickerOpen} title="Team member" onClose={() => setPickerOpen(false)}>
        <SheetRow label="All team members" selected={showingAll} onPress={() => { setPickerOpen(false); setEmp('all'); }} />
        <View style={{ paddingHorizontal: 6, paddingVertical: 4 }}>
          <SearchField value={pickerQ} onChange={setPickerQ} placeholder="Search team members" />
        </View>
        {pickerList.length === 0 ? <Text style={st.sheetNote}>No team members found.</Text> : null}
        {pickerList.map((e) => (
          <SheetRow key={e.id} label={e.name} selected={data?.scope === e.id} onPress={() => { setPickerOpen(false); setEmp(e.id); }} />
        ))}
      </Sheet>

      <Sheet visible={importOpen} title="Import Weekly Goals" onClose={() => setImportOpen(false)}>
        <Text style={st.sheetNote}>
          Import a CSV or Excel file (or one exported from Google Sheets) for {data?.week.label}. The first row must be the column headers; every row after becomes a goal. Importing
          opens Weekly Goals in WMS, already signed in — tap Import file there and pick the file. WMS checks the file and shows what was imported or skipped.
        </Text>
        <Text style={st.sheetLabel}>RECOGNISED HEADERS</Text>
        <View style={[st.critChips, { paddingHorizontal: 10 }]}>
          {[...IMPORT_HEADERS, ...(data?.me.isAdmin ? ['Employee (name or email)'] : [])].map((h) => (
            <Text key={h} style={st.headerChip}>
              {h}
            </Text>
          ))}
        </View>
        {data?.me.isAdmin && showingAll && (
          <Text style={st.warn}>You&apos;re viewing all team members — include an Employee column (name or email) in the file, or pick one person first.</Text>
        )}
        <SheetRow
          label="Open Import in WMS"
          detail={`${scopeName} · ${data?.week.label ?? ''}`}
          onPress={() => {
            setImportOpen(false);
            if (data) onOpenWms(`/weekly-goals?week=${data.week.start}&emp=${data.scope}`);
          }}
        />
      </Sheet>

      <Sheet visible={menuOpen} title={employee?.name ?? 'Profile'} onClose={() => setMenuOpen(false)}>
        <SheetRow label="Back to Hub" onPress={() => { setMenuOpen(false); router.replace('/'); }} />
        <SheetRow label="Sign out" danger onPress={() => { setMenuOpen(false); signOut(); }} />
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
  newBtn: { backgroundColor: C.blue, borderColor: C.blue },
  content: { paddingBottom: 60 },
  menu: { gap: 6, paddingHorizontal: 12, paddingTop: 10 },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 12, minHeight: 38, backgroundColor: C.card },
  menuItemOn: { backgroundColor: C.blue, borderColor: C.blue },
  menuText: { color: C.soft, fontSize: 13.5, fontWeight: '700' },
  pad: { paddingHorizontal: 12, paddingTop: 14, gap: 10 },
  title: { color: C.ink, fontSize: 24, fontWeight: '900', letterSpacing: -0.4 },
  lead: { color: C.muted, fontSize: 14, marginTop: -4 },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  outlineBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 14, minHeight: 42, backgroundColor: C.card },
  outlineText: { color: C.ink, fontSize: 14, fontWeight: '700' },
  primaryBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 10, paddingHorizontal: 14, minHeight: 42, backgroundColor: C.blue },
  primaryText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  weekRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  week: { flexDirection: 'row', alignItems: 'stretch', borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, backgroundColor: C.card, overflow: 'hidden' },
  weekBtn: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  weekLabel: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderLeftWidth: 1, borderRightWidth: 1, borderColor: C.lineStrong },
  weekText: { color: C.ink, fontSize: 14.5, fontWeight: '800', fontVariant: ['tabular-nums'] },
  thisWeek: { borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center', backgroundColor: C.card },
  thisWeekText: { color: C.soft, fontSize: 13.5, fontWeight: '700' },
  picker: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 12, minHeight: 44, backgroundColor: C.card },
  pickerText: { flex: 1, color: C.ink, fontSize: 14.5, fontWeight: '700' },
  body: { padding: 12, gap: 10 },
  loading: { paddingVertical: 60, alignItems: 'center', gap: 10 },
  muted: { color: C.muted, fontSize: 13 },
  error: { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', borderWidth: 1, borderRadius: 14, padding: 14, gap: 10 },
  errorText: { color: '#7F1D1D', fontSize: 14, lineHeight: 20 },
  retry: { alignSelf: 'flex-start', backgroundColor: '#b91c1c', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 },
  retryText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  crit: { backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, padding: 12, gap: 10 },
  critHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  critTitle: { flex: 1, color: C.ink, fontSize: 15, fontWeight: '900' },
  critLabel: { color: C.muted, fontSize: 11, fontWeight: '900', letterSpacing: 0.6 },
  critChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  critChip: { color: C.soft, fontSize: 11.5, fontWeight: '800', borderWidth: 1, borderColor: C.lineStrong, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, overflow: 'hidden', backgroundColor: '#F7F9FD' },
  critEdit: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start' },
  critEditText: { color: C.blue, fontSize: 13, fontWeight: '700' },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 34, paddingHorizontal: 16, backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line },
  emptyTitle: { color: C.ink, fontSize: 16, fontWeight: '800' },
  emptyText: { color: C.muted, fontSize: 13.5, textAlign: 'center' },
  emptyBtn: { marginTop: 6, backgroundColor: C.blue, borderRadius: 10, paddingHorizontal: 16, minHeight: 42, justifyContent: 'center' },
  emptyBtnText: { color: '#fff', fontSize: 14, fontWeight: '800' },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  groupName: { color: C.ink, fontSize: 17, fontWeight: '900' },
  groupMeta: { flex: 1, color: C.muted, fontSize: 13, fontWeight: '700' },
  addRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderStyle: 'dashed', borderColor: C.blue, borderRadius: 12, minHeight: 48, backgroundColor: '#F3F8FF' },
  addRowText: { color: C.blue, fontSize: 14.5, fontWeight: '800' },
  toast: { position: 'absolute', left: 12, right: 12, bottom: 18, backgroundColor: '#0f172a', borderRadius: 12, paddingHorizontal: 14, paddingVertical: 12 },
  toastText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  sheetNote: { color: C.soft, fontSize: 13.5, lineHeight: 20, padding: 10 },
  sheetLabel: { color: C.muted, fontSize: 11, fontWeight: '900', letterSpacing: 0.6, paddingHorizontal: 10, paddingBottom: 6 },
  headerChip: { color: C.soft, fontSize: 12, fontWeight: '700', borderWidth: 1, borderColor: C.lineStrong, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, overflow: 'hidden', backgroundColor: C.card },
  warn: { color: '#9A5B00', backgroundColor: '#FFF8E8', borderColor: '#FDE6B3', borderWidth: 1, borderRadius: 10, padding: 10, margin: 10, fontSize: 13, lineHeight: 19, overflow: 'hidden' },
});
