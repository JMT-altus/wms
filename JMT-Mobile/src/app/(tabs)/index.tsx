import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AuthError } from '@/lib/auth-api';
import { FALLBACK_COLORS, fetchHub, greeting, HubTile, openWms, TILE_COLORS } from '@/lib/hub';
import { useSession } from '@/lib/session';

/**
 * Hub — the mobile version of the WMS web hub (app/(app)/hub/page.tsx): the same
 * greeting, the same header line and one card per module the person may open.
 * A card opens that module on the WMS web app. Native module screens are not
 * built yet, so the web app opens and asks the person to sign in there.
 */

const NAVY = '#12284A';
const BLUE = '#1A6BE0';
const MUTED = '#5B6B82';

export default function HubScreen() {
  const { getIdToken, signOut } = useSession();
  const [tiles, setTiles] = useState<HubTile[] | null>(null);
  const [firstName, setFirstName] = useState('there');
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const { hello, line } = greeting();

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await fetchHub(await getIdToken());
      setTiles(data.tiles);
      setFirstName(data.firstName);
    } catch (e) {
      if (e instanceof AuthError && e.code === 'unauthorised') signOut();
      setError(e instanceof AuthError ? e.message : 'Something went wrong. Pull down to try again.');
    }
  }, [getIdToken, signOut]);

  useEffect(() => {
    load();
  }, [load]);

  async function onRefresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  return (
    <SafeAreaView style={styles.page} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={BLUE} />}>
        <View style={styles.header}>
          <Text style={styles.brand}>JMT DRIVE SOLUTIONS | WORKHUB</Text>
          <Pressable onPress={signOut} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.signOut}>Sign out</Text>
          </Pressable>
        </View>

        <View style={styles.welcome}>
          <Text style={styles.hello} accessibilityRole="header">
            {hello}, <Text style={{ color: BLUE }}>{firstName}</Text>
          </Text>
          <Text style={styles.line}>{line}</Text>
        </View>

        {error && (
          <View style={styles.error} accessibilityRole="alert">
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        {!tiles && !error && (
          <View style={styles.loading}>
            <ActivityIndicator color={BLUE} />
          </View>
        )}

        {tiles && tiles.length === 0 && (
          <Text style={styles.empty}>No modules are open to you yet. Ask your admin to enable them.</Text>
        )}

        {tiles && tiles.length > 0 && (
          <View style={styles.grid}>
            {tiles.map((t) => (
              <ModuleCard key={t.key} tile={t} />
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function ModuleCard({ tile }: { tile: HubTile }) {
  const c = TILE_COLORS[tile.key] ?? FALLBACK_COLORS;
  const { getIdToken, signOut } = useSession();
  const open = async () => {
    try {
      // The browser opens already signed in as this person (see openWms).
      // The WMS dashboard is a native screen: it never opens the website.
      if (tile.key === 'wms') {
        router.push('/wms');
        return;
      }
      await openWms(await getIdToken(), tile.href);
    } catch (e) {
      if (e instanceof AuthError && e.code === 'unauthorised') signOut();
      Alert.alert('Could not open', e instanceof AuthError ? e.message : 'Something went wrong. Try again.');
    }
  };
  return (
    <Pressable
      onPress={open}
      accessibilityRole="button"
      accessibilityLabel={`${tile.label}. ${tile.tagline}`}
      style={({ pressed }) => [styles.card, { backgroundColor: c.card, borderColor: c.border }, pressed && styles.cardPressed]}>
      <View style={[styles.chip, { backgroundColor: c.chip }]}>
        <Text style={[styles.chipText, { color: c.accent }]}>{tile.label.charAt(0)}</Text>
      </View>
      <Text style={styles.cardTitle}>{tile.label}</Text>
      <Text style={styles.cardTagline}>{tile.tagline}</Text>
      <Text style={[styles.enter, { color: c.accent }]}>Open →</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#E8F1FB' },
  content: { padding: 16, paddingBottom: 110, gap: 16 },
  header: { paddingTop: 4, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  signOut: { color: BLUE, fontSize: 13.5, fontWeight: "700" },
  brand: { color: MUTED, fontSize: 10.5, fontWeight: '700', letterSpacing: 1.6 },
  welcome: { alignItems: 'center', gap: 8, paddingVertical: 8 },
  hello: { color: NAVY, fontSize: 30, fontWeight: '800', textAlign: 'center', letterSpacing: -0.5 },
  line: { color: MUTED, fontSize: 15, lineHeight: 22, textAlign: 'center', maxWidth: 320 },
  error: { backgroundColor: '#FEF2F2', borderColor: '#FCA5A5', borderWidth: 1, borderRadius: 14, padding: 14 },
  errorText: { color: '#7F1D1D', fontSize: 14, lineHeight: 20 },
  loading: { paddingVertical: 40, alignItems: 'center' },
  empty: { color: MUTED, fontSize: 15, textAlign: 'center', paddingVertical: 32 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  card: {
    width: '48%',
    flexGrow: 1,
    minHeight: 168,
    borderRadius: 18,
    borderWidth: 1,
    padding: 14,
    gap: 6,
  },
  cardPressed: { opacity: 0.85, transform: [{ scale: 0.98 }] },
  chip: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  chipText: { fontSize: 18, fontWeight: '800' },
  cardTitle: { color: NAVY, fontSize: 16, fontWeight: '700' },
  cardTagline: { color: MUTED, fontSize: 12.5, lineHeight: 17, flexShrink: 1 },
  enter: { marginTop: 'auto', fontSize: 13.5, fontWeight: '700' },
});
