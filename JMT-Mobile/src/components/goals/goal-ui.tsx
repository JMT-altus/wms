import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { C, Icon } from '@/components/dashboard/ui';
import { Choice } from '@/components/tasks/task-filter-sheet';
import { goalName, goalPriorityTone, PCT_PRESETS, pctTone, type GoalFields, type GoalRow } from '@/lib/wms-goals';
import { TONE_HEX, type Option } from '@/lib/wms-tasks';

/**
 * Weekly Goals pieces for the phone, after the web board's table
 * (components/weekly-goals/weekly-goals-board.tsx): a goal as a card, the
 * add / edit form (the table's editable cells and the Add row), the % done
 * control and the web's two-step delete.
 */

const tone = (t: string) => TONE_HEX[t] ?? TONE_HEX.slate!;

function YesNoChip({ label, value, extra, testID }: { label: string; value: boolean; extra?: string; testID?: string }) {
  return (
    <View style={[g.chip, value ? { backgroundColor: '#E9F8EF', borderColor: '#A7E3BF' } : null]}>
      <Text style={[g.chipText, { color: value ? '#15803d' : C.muted }]} testID={testID}>
        {label}: {value ? 'Yes' : 'No'}
        {extra ?? ''}
      </Text>
    </View>
  );
}

export function PctBar({ value }: { value: number }) {
  const t = tone(pctTone(value));
  return (
    <View style={g.pctRow}>
      <View style={g.pctTrack}>
        <View style={[g.pctFill, { width: `${Math.max(0, Math.min(100, value))}%`, backgroundColor: t.base }]} />
      </View>
      <Text style={[g.pctText, { color: value >= 100 ? t.deep : C.ink }]} testID="goal-pct">{value}%</Text>
    </View>
  );
}

/** One goal: Sr. No., client and subject, priority, Incentive / KPI, target, % done, notes and proof link. */
export function GoalCard({ row, srNo, priorities, onOpen, onMore, onPct }: { row: GoalRow; srNo: number; priorities: Option[]; onOpen: () => void; onMore: () => void; onPct: () => void }) {
  const prio = priorities.find((p) => p.value === row.priority)?.label ?? row.priority;
  const pt = tone(goalPriorityTone(row.priority));
  const neutral = goalPriorityTone(row.priority) === 'slate';
  return (
    <View style={g.wrap} testID="goal-card">
      <Pressable onPress={onOpen} disabled={!row.canEdit} accessibilityRole="button" accessibilityLabel={`Goal ${srNo}: ${goalName(row)}${row.canEdit ? ' — edit' : ''}`} style={({ pressed }) => [g.card, pressed && { backgroundColor: '#F7F9FD' }]}>
        <View style={g.top}>
          <Text style={g.no} testID="goal-sr">#{srNo}</Text>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={g.client} numberOfLines={2} testID="goal-client">
              {row.client || '—'}
            </Text>
            {row.subject ? (
              <Text style={g.subject} numberOfLines={1} testID="goal-subject">
                {row.subject}
              </Text>
            ) : null}
          </View>
        </View>
        <View style={g.chips}>
          <View style={[g.chip, neutral ? null : { backgroundColor: pt.bg, borderColor: `${pt.base}66` }]}>
            <Icon name="flag" size={11} color={neutral ? C.soft : pt.deep} />
            <Text style={[g.chipText, { color: neutral ? C.soft : pt.deep }]} testID="goal-priority">{prio}</Text>
          </View>
          <YesNoChip testID="goal-incentive" label="Incentive" value={row.incentive} extra={row.incentive && row.incentiveAmount > 0 ? ` · ₹${row.incentiveAmount.toLocaleString('en-IN')}` : undefined} />
          <YesNoChip testID="goal-kpi" label="KPI" value={row.kpi} />
          {row.carriedFromId && (
            <View style={g.chip}>
              <Text style={[g.chipText, { color: C.muted }]} testID="goal-carried">↪ carried over</Text>
            </View>
          )}
        </View>
        <Text style={g.label}>TARGET</Text>
        <Text style={[g.body, !row.targetDone && g.empty]} numberOfLines={4} testID={row.targetDone ? 'goal-target' : undefined}>
          {row.targetDone || 'Not set'}
        </Text>
        {row.explanation ? (
          <>
            <Text style={g.label}>EXPLANATION</Text>
            <Text style={g.body} numberOfLines={3} testID="goal-explanation">
              {row.explanation}
            </Text>
          </>
        ) : null}
      </Pressable>
      {/* The proof link sits outside the card's own button (a link may not be inside a button). */}
      {row.linkUrl ? (
        <Pressable onPress={() => Linking.openURL(row.linkUrl!)} accessibilityRole="link" accessibilityLabel="Open the proof link" style={g.link}>
          <Icon name="openNew" size={13} color={C.blue} />
          <Text style={g.linkText} numberOfLines={1} testID="goal-link">
            {row.linkUrl}
          </Text>
        </Pressable>
      ) : null}
      <Pressable onPress={onPct} disabled={!row.canEdit} accessibilityRole="button" accessibilityLabel={`% done ${row.pctDone}${row.canEdit ? ' — change' : ''}`} style={g.pctBox}>
        <Text style={g.label}>% DONE</Text>
        <PctBar value={row.pctDone} />
      </Pressable>
      {row.canEdit && (
        <Pressable onPress={onMore} accessibilityRole="button" accessibilityLabel={`Actions for goal ${srNo}`} hitSlop={8} style={g.more}>
          <Icon name="more" size={18} color={C.soft} />
        </Pressable>
      )}
    </View>
  );
}

/** Type-ahead suggestions under a text field (the web's ComboInput: free text, suggestions speed entry). */
function Suggest({ value, options, onPick }: { value: string; options: string[]; onPick: (v: string) => void }) {
  const q = value.trim().toLowerCase();
  const list = useMemo(() => (q ? options.filter((o) => o.toLowerCase().includes(q) && o.toLowerCase() !== q).slice(0, 6) : []), [q, options]);
  if (list.length === 0) return null;
  return (
    <View style={g.suggest}>
      {list.map((o) => (
        <Pressable key={o} onPress={() => onPick(o)} accessibilityRole="button" accessibilityLabel={`Use ${o}`} style={g.suggestItem}>
          <Text style={g.suggestText}>{o}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function YesNoToggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={g.toggleRow}>
      <Text style={g.fieldLabel}>{label}</Text>
      <View style={g.seg}>
        {[false, true].map((v) => (
          <Pressable key={String(v)} onPress={() => onChange(v)} accessibilityRole="radio" accessibilityState={{ checked: value === v }} aria-checked={value === v} accessibilityLabel={`${label} ${v ? 'Yes' : 'No'}`} style={[g.segBtn, value === v && (v ? g.segYes : g.segNo)]}>
            <Text style={[g.segText, value === v && { color: v ? '#15803d' : C.ink }]}>{v ? 'Yes' : 'No'}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export type GoalFormValue = GoalFields & { incentiveAmount: number };

/**
 * Add or edit a goal. Adding asks for the web Add row's fields; editing adds the
 * table's Explanation and Link. Admins also see the incentive ₹ amount (the
 * web's admin-only amount field). Validation and messages are the server's,
 * plus the Add row's own "Add a client, subject, or target before saving."
 */
export function GoalForm({
  visible,
  mode,
  title,
  subtitle,
  initial,
  isAdmin,
  priorities,
  clientOptions,
  subjectOptions,
  saving,
  error,
  onSave,
  onClose,
}: {
  visible: boolean;
  mode: 'add' | 'edit';
  title: string;
  subtitle: string;
  initial: GoalFormValue;
  isAdmin: boolean;
  priorities: Option[];
  clientOptions: string[];
  subjectOptions: string[];
  saving: boolean;
  error: string | null;
  onSave: (v: GoalFormValue) => void;
  onClose: () => void;
}) {
  const [v, setV] = useState<GoalFormValue>(initial);
  const [amount, setAmount] = useState(String(initial.incentiveAmount || ''));
  const [local, setLocal] = useState<string | null>(null);
  useEffect(() => {
    if (!visible) return;
    setV(initial);
    setAmount(String(initial.incentiveAmount || ''));
    setLocal(null);
  }, [visible, initial]);
  const set = (patch: Partial<GoalFormValue>) => setV((cur) => ({ ...cur, ...patch }));

  const save = () => {
    if (mode === 'add' && !(v.client ?? '').trim() && !(v.subject ?? '').trim() && !(v.targetDone ?? '').trim()) {
      setLocal('Add a client, subject, or target before saving.');
      return;
    }
    setLocal(null);
    onSave({ ...v, incentiveAmount: Number(amount) || 0 });
  };
  const shown = local ?? error;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={g.page} edges={['top', 'bottom']}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={g.formTop}>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Cancel" hitSlop={8}>
              <Icon name="close" size={22} color={C.ink} />
            </Pressable>
            <View style={{ flex: 1, alignItems: 'center' }}>
              <Text style={g.formTitle}>{title}</Text>
              <Text style={g.formSub} numberOfLines={1}>
                {subtitle}
              </Text>
            </View>
            <View style={{ width: 22 }} />
          </View>
          <ScrollView contentContainerStyle={g.form} keyboardShouldPersistTaps="handled">
            <Text style={g.fieldLabel}>Client</Text>
            <TextInput value={v.client ?? ''} onChangeText={(t) => set({ client: t })} placeholder="Client…" placeholderTextColor={C.faint} style={g.input} accessibilityLabel="Client" maxLength={160} />
            <Suggest value={v.client ?? ''} options={clientOptions} onPick={(o) => set({ client: o })} />

            <Text style={g.fieldLabel}>Subject</Text>
            <TextInput value={v.subject ?? ''} onChangeText={(t) => set({ subject: t })} placeholder="Subject…" placeholderTextColor={C.faint} style={g.input} accessibilityLabel="Subject" maxLength={160} />
            <Suggest value={v.subject ?? ''} options={subjectOptions} onPick={(o) => set({ subject: o })} />

            <Text style={g.fieldLabel}>Priority</Text>
            <View style={g.box}>
              {priorities.map((p) => (
                <Choice key={p.value} radio label={p.label} selected={v.priority === p.value} onPress={() => set({ priority: p.value })} />
              ))}
            </View>

            <YesNoToggle label="Incentive" value={v.incentive} onChange={(x) => set({ incentive: x })} />
            {mode === 'edit' && isAdmin && v.incentive && (
              <View style={g.amountRow}>
                <Text style={g.rupee}>₹</Text>
                <TextInput value={amount} onChangeText={setAmount} placeholder="0" placeholderTextColor={C.faint} keyboardType="number-pad" style={[g.input, { flex: 1 }]} accessibilityLabel="Incentive amount" />
              </View>
            )}
            <YesNoToggle label="KPI" value={v.kpi} onChange={(x) => set({ kpi: x })} />

            <Text style={g.fieldLabel}>Target</Text>
            <TextInput value={v.targetDone ?? ''} onChangeText={(t) => set({ targetDone: t })} placeholder="What does done look like?" placeholderTextColor={C.faint} style={[g.input, g.multi]} multiline accessibilityLabel="Target" maxLength={2000} />

            {mode === 'edit' && (
              <>
                <Text style={g.fieldLabel}>Explanation</Text>
                <TextInput value={v.explanation ?? ''} onChangeText={(t) => set({ explanation: t })} placeholder="Notes…" placeholderTextColor={C.faint} style={[g.input, g.multi]} multiline accessibilityLabel="Explanation" maxLength={4000} />
                <Text style={g.fieldLabel}>Link</Text>
                <TextInput value={v.linkUrl ?? ''} onChangeText={(t) => set({ linkUrl: t })} placeholder="https://link to proof" placeholderTextColor={C.faint} style={g.input} accessibilityLabel="Link" autoCapitalize="none" keyboardType="url" maxLength={2000} />
              </>
            )}
            {shown && (
              <Text style={g.err} accessibilityRole="alert">
                {shown}
              </Text>
            )}
          </ScrollView>
          <View style={g.bottom}>
            <Pressable onPress={save} disabled={saving} accessibilityRole="button" style={[g.save, saving && { opacity: 0.6 }]}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={g.saveText}>{mode === 'add' ? 'Add priority' : 'Save changes'}</Text>}
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

/** % done (Actual): the web's quick picks and a number, 0–100. */
export function PctDialog({ row, saving, error, onSave, onClose }: { row: GoalRow | null; saving: boolean; error: string | null; onSave: (n: number) => void; onClose: () => void }) {
  const [v, setV] = useState('');
  const [local, setLocal] = useState<string | null>(null);
  useEffect(() => {
    if (row) {
      setV(String(row.pctDone));
      setLocal(null);
    }
  }, [row]);
  const commit = (n: number) => {
    if (!Number.isFinite(n)) {
      setLocal('Enter a number from 0 to 100.');
      return;
    }
    // The web's PctControl rounds and clamps before saving.
    onSave(Math.max(0, Math.min(100, Math.round(n))));
  };
  return (
    <Modal visible={!!row} transparent animationType="fade" onRequestClose={onClose}>
      <View style={g.dialogWrap}>
        <View style={g.dialog}>
          <Text style={g.dialogTitle}>% done</Text>
          <Text style={g.muted} numberOfLines={2}>
            {row ? goalName(row) : ''}
          </Text>
          <View style={g.presets}>
            {PCT_PRESETS.map((p) => (
              <Pressable key={p} onPress={() => commit(p)} disabled={saving} accessibilityRole="button" accessibilityLabel={`${p}%`} style={[g.preset, row?.pctDone === p && g.presetOn]}>
                <Text style={[g.presetText, row?.pctDone === p && { color: '#fff' }]}>{p}%</Text>
              </Pressable>
            ))}
          </View>
          <View style={g.amountRow}>
            <TextInput value={v} onChangeText={setV} keyboardType="number-pad" style={[g.input, { flex: 1 }]} accessibilityLabel="% done" maxLength={3} />
            <Text style={g.rupee}>%</Text>
          </View>
          {(local ?? error) && (
            <Text style={g.err} accessibilityRole="alert">
              {local ?? error}
            </Text>
          )}
          <View style={g.dialogBtns}>
            <Pressable onPress={onClose} accessibilityRole="button" style={g.cancel}>
              <Text style={g.cancelText}>Cancel</Text>
            </Pressable>
            <Pressable onPress={() => commit(v.trim() === '' ? Number.NaN : Number(v))} disabled={saving} accessibilityRole="button" style={[g.saveSmall, saving && { opacity: 0.6 }]}>
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={g.saveText}>Save</Text>}
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** The web's two-step delete: review, then type the goal's name. */
export function DeleteGoalDialog({ row, pending, error, onConfirm, onClose }: { row: GoalRow | null; pending: boolean; error: string | null; onConfirm: () => void; onClose: () => void }) {
  const [step, setStep] = useState<1 | 2>(1);
  const [typed, setTyped] = useState('');
  useEffect(() => {
    if (row) {
      setStep(1);
      setTyped('');
    }
  }, [row]);
  const name = row ? goalName(row) : '';
  const confirmable = typed.trim().toLowerCase() === name.trim().toLowerCase();
  return (
    <Modal visible={!!row} transparent animationType="fade" onRequestClose={onClose}>
      <View style={g.dialogWrap}>
        <View style={g.dialog}>
          <View style={g.delHead}>
            <View style={g.delIcon}>
              <Icon name="cancel" size={20} color="#b91c1c" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={g.dialogTitle}>Delete weekly goal?</Text>
              <Text style={g.muted}>{step === 1 ? 'Step 1 of 2 — review what will be removed.' : 'Step 2 of 2 — confirm to finish.'}</Text>
            </View>
          </View>
          {step === 1 ? (
            <>
              <View style={g.delBox}>
                <Text style={g.delName}>“{name}”</Text>
                <Text style={g.delPoint}>• Removes this goal and its % progress history.</Text>
                <Text style={g.delPoint}>• Any linked incentive entry is handled separately.</Text>
                <Text style={g.delPoint}>• This cannot be undone.</Text>
              </View>
              <View style={g.dialogBtns}>
                <Pressable onPress={onClose} accessibilityRole="button" style={g.cancel}>
                  <Text style={g.cancelText}>Cancel</Text>
                </Pressable>
                <Pressable onPress={() => setStep(2)} accessibilityRole="button" style={[g.saveSmall, { backgroundColor: '#b91c1c' }]}>
                  <Text style={g.saveText}>Continue</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <Text style={g.body}>
                Type <Text style={{ fontWeight: '800' }}>{name}</Text> to confirm deletion.
              </Text>
              <TextInput value={typed} onChangeText={setTyped} placeholder={name} placeholderTextColor={C.faint} style={g.input} accessibilityLabel="Type the goal name to confirm" autoCapitalize="none" />
              {error && (
                <Text style={g.err} accessibilityRole="alert">
                  {error}
                </Text>
              )}
              <View style={[g.dialogBtns, { justifyContent: 'space-between' }]}>
                <Pressable onPress={() => setStep(1)} disabled={pending} accessibilityRole="button" style={g.cancel}>
                  <Text style={g.cancelText}>← Back</Text>
                </Pressable>
                <Pressable onPress={onConfirm} disabled={!confirmable || pending} accessibilityRole="button" style={[g.saveSmall, { backgroundColor: '#b91c1c' }, (!confirmable || pending) && { opacity: 0.45 }]}>
                  {pending ? <ActivityIndicator color="#fff" /> : <Text style={g.saveText}>Permanently delete</Text>}
                </Pressable>
              </View>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}

export const g = StyleSheet.create({
  wrap: { position: 'relative', backgroundColor: C.card, borderRadius: 14, borderWidth: 1, borderColor: C.line, overflow: 'hidden' },
  card: { padding: 12, paddingRight: 46, gap: 7 },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  no: { color: C.muted, fontSize: 13, fontWeight: '800', marginTop: 2, fontVariant: ['tabular-nums'] },
  client: { color: C.ink, fontSize: 15.5, fontWeight: '800' },
  subject: { color: C.muted, fontSize: 13, fontWeight: '600', marginTop: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3, backgroundColor: C.card },
  chipText: { fontSize: 11.5, fontWeight: '800' },
  label: { color: C.muted, fontSize: 10.5, fontWeight: '800', letterSpacing: 0.6, marginTop: 2 },
  body: { color: C.soft, fontSize: 14, lineHeight: 20 },
  empty: { color: C.faint, fontStyle: 'italic' },
  link: { flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start', maxWidth: '100%', paddingHorizontal: 12, paddingBottom: 10, marginTop: -2 },
  linkText: { color: C.blue, fontSize: 13, fontWeight: '600', flexShrink: 1 },
  pctBox: { borderTopWidth: 1, borderColor: C.line, paddingHorizontal: 12, paddingVertical: 9, gap: 4, backgroundColor: '#FBFCFE' },
  pctRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  pctTrack: { flex: 1, height: 8, borderRadius: 999, backgroundColor: 'rgba(15,23,42,0.07)', overflow: 'hidden' },
  pctFill: { height: '100%', borderRadius: 999 },
  pctText: { width: 46, textAlign: 'right', fontSize: 14, fontWeight: '800', fontVariant: ['tabular-nums'] },
  more: { position: 'absolute', top: 10, right: 10, width: 34, height: 34, borderRadius: 10, borderWidth: 1, borderColor: C.lineStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card },
  page: { flex: 1, backgroundColor: C.page },
  formTop: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderColor: C.line, backgroundColor: C.card },
  formTitle: { color: C.ink, fontSize: 17, fontWeight: '800' },
  formSub: { color: C.muted, fontSize: 12.5, marginTop: 1 },
  form: { padding: 14, gap: 8, paddingBottom: 30 },
  fieldLabel: { color: C.ink, fontSize: 14, fontWeight: '800', marginTop: 6 },
  input: { borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: C.ink, minHeight: 46, backgroundColor: C.card },
  multi: { minHeight: 84, textAlignVertical: 'top' },
  box: { backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.line, padding: 8 },
  suggest: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  suggestItem: { borderWidth: 1, borderColor: C.lineStrong, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6, backgroundColor: '#EEF3FB' },
  suggestText: { color: C.soft, fontSize: 13, fontWeight: '700' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  seg: { flexDirection: 'row', borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, padding: 3, backgroundColor: C.card },
  segBtn: { paddingHorizontal: 16, minHeight: 34, borderRadius: 7, justifyContent: 'center' },
  segYes: { backgroundColor: '#E9F8EF' },
  segNo: { backgroundColor: '#EEF2F7' },
  segText: { color: C.muted, fontSize: 14, fontWeight: '800' },
  amountRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rupee: { color: C.soft, fontSize: 16, fontWeight: '800' },
  err: { color: '#b91c1c', fontSize: 14, fontWeight: '600' },
  bottom: { padding: 14, borderTopWidth: 1, borderColor: C.line, backgroundColor: C.card },
  save: { backgroundColor: C.blue, borderRadius: 13, minHeight: 50, alignItems: 'center', justifyContent: 'center' },
  saveText: { color: '#fff', fontSize: 15.5, fontWeight: '800' },
  dialogWrap: { flex: 1, backgroundColor: 'rgba(15,23,42,0.4)', justifyContent: 'center', padding: 18 },
  dialog: { backgroundColor: C.card, borderRadius: 18, padding: 16, gap: 12 },
  dialogTitle: { color: C.ink, fontSize: 17, fontWeight: '800' },
  muted: { color: C.muted, fontSize: 13.5 },
  presets: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  preset: { borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 14, minHeight: 40, justifyContent: 'center', backgroundColor: C.card },
  presetOn: { backgroundColor: C.blue, borderColor: C.blue },
  presetText: { color: C.soft, fontSize: 14, fontWeight: '800' },
  dialogBtns: { flexDirection: 'row', gap: 10, justifyContent: 'flex-end' },
  cancel: { paddingHorizontal: 16, minHeight: 44, justifyContent: 'center', borderRadius: 11, borderWidth: 1, borderColor: C.lineStrong },
  cancelText: { color: C.ink, fontWeight: '700', fontSize: 15 },
  saveSmall: { paddingHorizontal: 20, minHeight: 44, justifyContent: 'center', borderRadius: 11, backgroundColor: C.blue },
  delHead: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  delIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: '#FEE2E2', alignItems: 'center', justifyContent: 'center' },
  delBox: { backgroundColor: '#FEF6F6', borderRadius: 12, borderWidth: 1, borderColor: '#FECACA', padding: 12, gap: 4 },
  delName: { color: C.ink, fontSize: 15, fontWeight: '700' },
  delPoint: { color: C.soft, fontSize: 13.5, lineHeight: 20 },
});
