import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { C, Icon } from '@/components/dashboard/ui';
import { StatusChip } from '@/components/tasks/task-ui';
import { AuthError } from '@/lib/auth-api';
import { useSession } from '@/lib/session';
import { addComment, APPROVAL_TONE, changeStatus, eventText, fetchTaskDetail, fmtDate, statusLabel, toneOf, TONE_HEX, type TaskDetail } from '@/lib/wms-tasks';

/**
 * One task (wms: app/(app)/tasks/[id]) — its details, the statuses you may move it
 * to, comments and its timeline. Data: GET /api/mobile/task-detail/<id>, which
 * opens a task only when the web's visibility rule lets this person see it.
 * Changing status and commenting use the existing mobile endpoints, which apply
 * the web's own rules on the server.
 */

export default function TaskDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { getIdToken, signOut } = useSession();
  const [data, setData] = useState<TaskDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [pick, setPick] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState<null | 'status' | 'comment'>(null);

  const fail = useCallback(
    (e: unknown, fallback: string) => {
      if (e instanceof AuthError && e.code === 'unauthorised') signOut();
      return e instanceof AuthError ? e.message : fallback;
    },
    [signOut],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fetchTaskDetail(await getIdToken(), String(id)));
    } catch (e) {
      setData(null);
      setError(fail(e, 'The task could not be loaded. Try again.'));
    } finally {
      setLoading(false);
    }
  }, [id, getIdToken, fail]);

  useEffect(() => {
    load();
  }, [load]);

  const saveStatus = async () => {
    if (!data || !pick || !data.task.updatedAt) return;
    setBusy('status');
    try {
      await changeStatus(await getIdToken(), data.task.id, pick, data.task.updatedAt, note);
      setPick(null);
      setNote('');
      await load();
    } catch (e) {
      Alert.alert('Status not changed', fail(e, 'Something went wrong. Try again.'));
    } finally {
      setBusy(null);
    }
  };
  const sendComment = async () => {
    if (!data || !comment.trim()) return;
    setBusy('comment');
    try {
      await addComment(await getIdToken(), data.task.id, comment.trim());
      setComment('');
      await load();
    } catch (e) {
      Alert.alert('Comment not added', fail(e, 'Something went wrong. Try again.'));
    } finally {
      setBusy(null);
    }
  };

  const t = data?.task;
  const d = data?.statusDisplay ?? {};

  return (
    <SafeAreaView style={s.page} edges={['top']}>
      <View style={s.header}>
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/tasks'))} accessibilityRole="button" accessibilityLabel="Back to tasks" hitSlop={8} style={s.back}>
          <Icon name="back" size={20} color={C.ink} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={s.brand}>WMS · TASK{t?.taskNo != null ? ` #${t.taskNo}` : ''}</Text>
          <Text style={s.headerTitle} numberOfLines={1}>
            {t?.client || t?.title || 'Task'}
          </Text>
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled" refreshControl={<RefreshControl refreshing={loading && !!data} onRefresh={load} tintColor={C.blue} />}>
          {error && (
            <View style={s.error} accessibilityRole="alert">
              <Text style={s.errorText}>{error}</Text>
              <Pressable onPress={load} accessibilityRole="button" style={s.retry}>
                <Text style={s.retryText}>Try again</Text>
              </Pressable>
            </View>
          )}
          {!data && loading && (
            <View style={s.loading}>
              <ActivityIndicator color={C.blue} />
            </View>
          )}
          {t && data && (
            <>
              <View style={s.card}>
                {t.subject ? <Text style={s.subject}>{t.subject}</Text> : null}
                <Text style={s.title}>{t.title}</Text>
                <View style={s.chips}>
                  <StatusChip label={statusLabel(d, t.status)} tone={toneOf(d, t.status)} />
                  {t.approvalStatus && <StatusChip label={t.approvalLabel ?? t.approvalStatus} tone={TONE_HEX[APPROVAL_TONE[t.approvalStatus] ?? 'slate']!} />}
                  {t.archived && <StatusChip label="Archived" tone={TONE_HEX.stone!} />}
                </View>
                {t.description ? <Text style={s.desc}>{t.description}</Text> : null}
                {t.notes ? (
                  <View style={s.notes}>
                    <Text style={s.label}>Notes</Text>
                    <Text style={s.desc}>{t.notes}</Text>
                  </View>
                ) : null}
              </View>

              <View style={s.card}>
                <Field label="Client" value={t.client} />
                <Field label="Doer" value={t.doerName ?? 'Unassigned'} />
                <Field label="Initiator" value={t.initiatorName} />
                <Field label="Created by" value={t.creatorName} />
                <Field label="Priority" value={t.priorityLabel ?? t.priority} />
                <Field label="Due" value={fmtDate(t.revisedTargetDate ?? t.dueAt)} extra={t.revisedTargetDate ? `revised · originally ${fmtDate(t.dueAt)}` : undefined} />
                <Field label="Created" value={fmtDate(t.createdAt)} />
                {t.completedAt ? <Field label="Completed" value={fmtDate(t.completedAt)} /> : null}
              </View>

              {data.allowedTransitions.length > 0 && (
                <View style={s.card}>
                  <Text style={s.section}>Change status</Text>
                  <View style={s.chips}>
                    {data.allowedTransitions.map((st) => {
                      const tone = toneOf(d, st);
                      const on = pick === st;
                      return (
                        <Pressable
                          key={st}
                          onPress={() => setPick(on ? null : st)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: on }}
                          style={[s.statusBtn, { borderColor: on ? tone.deep : `${tone.base}66`, backgroundColor: on ? tone.bg : C.card }, on && { borderWidth: 2 }]}>
                          <Text style={[s.statusText, { color: tone.deep }]}>{statusLabel(d, st)}</Text>
                        </Pressable>
                      );
                    })}
                  </View>
                  {pick && (
                    <>
                      <TextInput value={note} onChangeText={setNote} placeholder="Note (optional)" placeholderTextColor={C.faint} style={s.input} multiline accessibilityLabel="Status note" maxLength={2000} />
                      <Pressable onPress={saveStatus} disabled={busy !== null} accessibilityRole="button" style={[s.primary, busy && { opacity: 0.6 }]}>
                        {busy === 'status' ? <ActivityIndicator color="#fff" /> : <Text style={s.primaryText}>Set to {statusLabel(d, pick)}</Text>}
                      </Pressable>
                    </>
                  )}
                </View>
              )}

              {data.canComment && (
                <View style={s.card}>
                  <Text style={s.section}>Add a comment</Text>
                  <TextInput value={comment} onChangeText={setComment} placeholder="Write a comment" placeholderTextColor={C.faint} style={s.input} multiline accessibilityLabel="Comment" maxLength={5000} />
                  <Pressable onPress={sendComment} disabled={!comment.trim() || busy !== null} accessibilityRole="button" style={[s.primary, (!comment.trim() || busy) && { opacity: 0.6 }]}>
                    {busy === 'comment' ? (
                      <ActivityIndicator color="#fff" />
                    ) : (
                      <View style={s.row}>
                        <Icon name="send" size={16} color="#fff" />
                        <Text style={s.primaryText}>Post comment</Text>
                      </View>
                    )}
                  </Pressable>
                </View>
              )}

              <View style={s.card}>
                <Text style={s.section}>Timeline</Text>
                {data.timeline.length === 0 && <Text style={s.muted}>Nothing recorded yet.</Text>}
                {data.timeline.map((e) => (
                  <View key={e.id} style={s.event}>
                    <View style={s.eventDot} />
                    <View style={{ flex: 1 }}>
                      <Text style={s.eventText}>
                        <Text style={{ fontWeight: '800' }}>{e.actorName ?? 'Someone'}</Text> {eventText(e, d).toLowerCase()}
                      </Text>
                      {e.note ? <Text style={s.eventNote}>{e.note}</Text> : null}
                      <Text style={s.muted}>
                        {fmtDate(e.createdAt)} {new Date(e.createdAt).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' })}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Field({ label, value, extra }: { label: string; value: string | null | undefined; extra?: string }) {
  return (
    <View style={s.field}>
      <Text style={s.label}>{label}</Text>
      <View style={{ flex: 1 }}>
        <Text style={s.value}>{value || '—'}</Text>
        {extra ? <Text style={s.muted}>{extra}</Text> : null}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: C.card, borderBottomWidth: 1, borderColor: C.line },
  back: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  brand: { color: C.blue, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  headerTitle: { color: C.ink, fontSize: 17, fontWeight: '800' },
  content: { padding: 12, gap: 12, paddingBottom: 40 },
  error: { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', borderWidth: 1, borderRadius: 14, padding: 14, gap: 10 },
  errorText: { color: '#7F1D1D', fontSize: 14, lineHeight: 20 },
  retry: { alignSelf: 'flex-start', backgroundColor: '#b91c1c', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 9 },
  retryText: { color: '#fff', fontWeight: '800', fontSize: 14 },
  loading: { paddingVertical: 60, alignItems: 'center' },
  card: { backgroundColor: C.card, borderRadius: 16, borderWidth: 1, borderColor: C.line, padding: 14, gap: 10 },
  subject: { color: C.muted, fontSize: 13, fontWeight: '700' },
  title: { color: C.ink, fontSize: 17, fontWeight: '800', lineHeight: 23 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  desc: { color: C.soft, fontSize: 14.5, lineHeight: 21 },
  notes: { gap: 4, borderTopWidth: 1, borderColor: C.line, paddingTop: 8 },
  field: { flexDirection: 'row', gap: 10, minHeight: 24 },
  label: { width: 92, color: C.muted, fontSize: 13, fontWeight: '700' },
  value: { color: C.ink, fontSize: 14.5, fontWeight: '600' },
  section: { color: C.ink, fontSize: 15, fontWeight: '800' },
  statusBtn: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, minHeight: 40, justifyContent: 'center' },
  statusText: { fontSize: 13.5, fontWeight: '700' },
  input: { borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, padding: 10, minHeight: 64, fontSize: 15, color: C.ink, textAlignVertical: 'top' },
  primary: { backgroundColor: C.blue, borderRadius: 12, minHeight: 46, alignItems: 'center', justifyContent: 'center' },
  primaryText: { color: '#fff', fontWeight: '800', fontSize: 15 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  muted: { color: C.muted, fontSize: 12.5 },
  event: { flexDirection: 'row', gap: 10 },
  eventDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#cbd5e1', marginTop: 5 },
  eventText: { color: C.soft, fontSize: 14 },
  eventNote: { color: C.ink, fontSize: 14, backgroundColor: '#F7F9FC', borderRadius: 8, padding: 8, marginTop: 4 },
});
