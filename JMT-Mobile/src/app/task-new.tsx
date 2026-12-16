import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { C, Icon, SearchField } from '@/components/dashboard/ui';
import { Choice } from '@/components/tasks/task-filter-sheet';
import { AuthError } from '@/lib/auth-api';
import { useSession } from '@/lib/session';
import { fetchFilterOptions, type FilterOptions } from '@/lib/wms-dashboard';
import { createTask } from '@/lib/wms-tasks';

/**
 * New task — the fields the existing mobile create endpoint accepts (POST
 * /api/mobile/tasks), which are the web form's core fields: Client name (the
 * web form's title), Doer, Priority, Due date, Subject and Description. The
 * initiator is you. The server validates everything with the web's own rules.
 * Lists come from GET /api/mobile/task-form.
 */

const toDmy = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};
function parseDmy(v: string): string | null {
  const m = v.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const iso = `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(t.getTime()) || t.toISOString().slice(0, 10) !== iso ? null : iso;
}

export default function NewTaskScreen() {
  const { getIdToken, signOut } = useSession();
  const [opts, setOpts] = useState<FilterOptions | null>(null);
  const [optsError, setOptsError] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [doerId, setDoerId] = useState<string | null>(null);
  const [priority, setPriority] = useState<string | null>(null);
  // The web form's default: tomorrow.
  const [due, setDue] = useState(() => toDmy(new Date(Date.now() + 864e5).toISOString().slice(0, 10)));
  const [subject, setSubject] = useState<string | null>(null);
  const [description, setDescription] = useState('');
  const [empQuery, setEmpQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        setOpts(await fetchFilterOptions(await getIdToken()));
      } catch (e) {
        if (e instanceof AuthError && e.code === 'unauthorised') signOut();
        setOptsError(e instanceof AuthError ? e.message : 'The lists could not be loaded.');
      }
    })();
  }, [getIdToken, signOut]);

  const employees = useMemo(() => (opts?.employees ?? []).filter((e) => !empQuery.trim() || e.name.toLowerCase().includes(empQuery.trim().toLowerCase())), [opts, empQuery]);
  const dueIso = parseDmy(due);

  const submit = async () => {
    setError(null);
    if (!title.trim()) return setError('Enter the client name.');
    if (!doerId) return setError('Pick a doer.');
    if (!priority) return setError('Pick a priority.');
    if (!dueIso) return setError('Enter the due date as DD/MM/YYYY.');
    setSaving(true);
    try {
      const r = await createTask(await getIdToken(), { title: title.trim(), doerId, priority, dueDate: dueIso, subject, description: description.trim() || null });
      router.replace({ pathname: '/task/[id]', params: { id: r.id } });
    } catch (e) {
      if (e instanceof AuthError && e.code === 'unauthorised') signOut();
      setError(e instanceof AuthError ? e.message : 'The task could not be created. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={s.page} edges={['top', 'bottom']}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Cancel" hitSlop={8}>
          <Icon name="close" size={22} color={C.ink} />
        </Pressable>
        <Text style={s.title}>New task</Text>
        <View style={{ width: 22 }} />
      </View>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
          {optsError && <Text style={s.err}>{optsError}</Text>}
          <Text style={s.label}>Client name *</Text>
          <TextInput value={title} onChangeText={setTitle} placeholder="Client name" placeholderTextColor={C.faint} style={s.input} accessibilityLabel="Client name" maxLength={240} />

          <Text style={s.label}>Doer *</Text>
          {!opts ? (
            <ActivityIndicator color={C.blue} />
          ) : (
            <View style={s.box}>
              <SearchField value={empQuery} onChange={setEmpQuery} />
              <View style={s.list}>
                {employees.slice(0, 50).map((e) => (
                  <Choice key={e.id} radio label={e.name} selected={doerId === e.id} onPress={() => setDoerId(e.id)} />
                ))}
              </View>
            </View>
          )}

          <Text style={s.label}>Priority *</Text>
          <View style={s.box}>
            {(opts?.priorities ?? []).map((p) => (
              <Choice key={p.value} radio label={p.label} selected={priority === p.value} onPress={() => setPriority(p.value)} />
            ))}
          </View>

          <Text style={s.label}>Due date *</Text>
          <TextInput value={due} onChangeText={setDue} placeholder="DD/MM/YYYY" placeholderTextColor={C.faint} style={s.input} accessibilityLabel="Due date" keyboardType="numbers-and-punctuation" />

          <Text style={s.label}>Subject</Text>
          <View style={s.box}>
            <Choice radio label="No subject" selected={subject === null} onPress={() => setSubject(null)} />
            {(opts?.subjects ?? []).map((x) => (
              <Choice key={x} radio label={x} selected={subject === x} onPress={() => setSubject(x)} />
            ))}
          </View>

          <Text style={s.label}>Description</Text>
          <TextInput value={description} onChangeText={setDescription} placeholder="What needs to be done" placeholderTextColor={C.faint} style={[s.input, { minHeight: 90, textAlignVertical: 'top' }]} multiline accessibilityLabel="Description" maxLength={5000} />

          {error && (
            <Text style={s.err} accessibilityRole="alert">
              {error}
            </Text>
          )}
        </ScrollView>
        <View style={s.bottom}>
          <Pressable onPress={submit} disabled={saving} accessibilityRole="button" style={[s.save, saving && { opacity: 0.6 }]}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.saveText}>Create task</Text>}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: C.page },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 12, backgroundColor: C.card, borderBottomWidth: 1, borderColor: C.line },
  title: { color: C.ink, fontSize: 17, fontWeight: '800' },
  content: { padding: 14, gap: 8, paddingBottom: 30 },
  label: { color: C.ink, fontSize: 14, fontWeight: '800', marginTop: 8 },
  input: { borderWidth: 1, borderColor: C.lineStrong, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: C.ink, minHeight: 46, backgroundColor: C.card },
  box: { backgroundColor: C.card, borderRadius: 12, borderWidth: 1, borderColor: C.line, padding: 10, gap: 4 },
  list: { gap: 2 },
  err: { color: '#b91c1c', fontSize: 14, fontWeight: '600' },
  bottom: { padding: 14, borderTopWidth: 1, borderColor: C.line, backgroundColor: C.card },
  save: { backgroundColor: C.blue, borderRadius: 13, minHeight: 50, alignItems: 'center', justifyContent: 'center' },
  saveText: { color: '#fff', fontSize: 16, fontWeight: '800' },
});
