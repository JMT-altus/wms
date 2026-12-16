import { SymbolView } from 'expo-symbols';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import { initials, type Sort } from '@/lib/wms-dashboard';

/** Shared pieces of the mobile WMS dashboard: one look for all ten sections. */

export const C = {
  navy: '#12284A',
  ink: '#0f172a',
  soft: '#334155',
  muted: '#5B6B82',
  faint: '#94a3b8',
  zero: '#c3cad6',
  blue: '#0A6CFF',
  blueDeep: '#0B4FB8',
  tabBg: '#EEF3FB',
  line: 'rgba(15,23,42,0.08)',
  lineStrong: 'rgba(15,23,42,0.14)',
  card: '#FFFFFF',
  page: '#F4F7FC',
  red: '#e11d1d',
  redDeep: '#9b1c1c',
  green: '#059669',
  amber: '#d97706',
};

const ICONS = {
  group: { ios: 'person.2', android: 'group' },
  cancel: { ios: 'xmark.circle', android: 'cancel' },
  fire: { ios: 'flame', android: 'local_fire_department' },
  calendarClock: { ios: 'calendar.badge.clock', android: 'event' },
  personCheck: { ios: 'person.crop.circle.badge.checkmark', android: 'person_check' },
  clipboard: { ios: 'list.clipboard', android: 'assignment' },
  personAdd: { ios: 'person.badge.plus', android: 'person_add' },
  trophy: { ios: 'trophy', android: 'emoji_events' },
  trendDown: { ios: 'chart.line.downtrend.xyaxis', android: 'trending_down' },
  taskAlt: { ios: 'checkmark.seal', android: 'task_alt' },
  search: { ios: 'magnifyingglass', android: 'search' },
  share: { ios: 'square.and.arrow.up', android: 'share' },
  up: { ios: 'chevron.up', android: 'expand_less' },
  down: { ios: 'chevron.down', android: 'expand_more' },
  tune: { ios: 'slider.horizontal.3', android: 'tune' },
  back: { ios: 'chevron.left', android: 'arrow_back' },
  logout: { ios: 'rectangle.portrait.and.arrow.right', android: 'logout' },
  right: { ios: 'chevron.right', android: 'chevron_right' },
  warning: { ios: 'exclamationmark.triangle', android: 'warning' },
  close: { ios: 'xmark', android: 'close' },
  check: { ios: 'checkmark', android: 'check' },
  calendar: { ios: 'calendar', android: 'calendar_month' },
  sort: { ios: 'arrow.up.arrow.down', android: 'swap_vert' },
  dashboard: { ios: 'square.grid.2x2', android: 'dashboard' },
  checklist: { ios: 'checklist', android: 'checklist' },
  kanban: { ios: 'rectangle.split.3x1', android: 'view_kanban' },
  flag: { ios: 'flag', android: 'flag' },
  archive: { ios: 'archivebox', android: 'archive' },
  openNew: { ios: 'arrow.up.right.square', android: 'open_in_new' },
  info: { ios: 'info.circle', android: 'info' },
  plus: { ios: 'plus', android: 'add' },
  more: { ios: 'ellipsis', android: 'more_horiz' },
  layers: { ios: 'square.3.layers.3d', android: 'layers' },
  send: { ios: 'paperplane', android: 'send' },
  columns: { ios: 'rectangle.split.3x1', android: 'view_column' },
  filter: { ios: 'line.3.horizontal.decrease', android: 'filter_list' },
  person: { ios: 'person', android: 'person' },
  inbox: { ios: 'tray', android: 'inbox' },
  target: { ios: 'scope', android: 'track_changes' },
  list: { ios: 'list.bullet', android: 'format_list_bulleted' },
  undo: { ios: 'arrow.uturn.backward', android: 'undo' },
  moveTo: { ios: 'arrow.right', android: 'arrow_forward' },
} as const;
export type IconName = keyof typeof ICONS;

export function Icon({ name, size = 18, color = C.navy }: { name: IconName; size?: number; color?: string }) {
  const n = ICONS[name];
  return <SymbolView name={{ ios: n.ios, android: n.android, web: n.android }} size={size} tintColor={color} fallback={<View style={{ width: size, height: size }} />} />;
}

/** A section card with the web's header controls: icon, title, share, search and collapse. */
export function SectionCard({
  title,
  icon,
  info,
  onShare,
  search,
  onSearch,
  extra,
  children,
}: {
  title: string;
  icon: IconName;
  info?: string;
  onShare?: () => string;
  search?: string;
  onSearch?: (q: string) => void;
  extra?: ReactNode;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const [searching, setSearching] = useState(false);
  const share = async () => {
    if (!onShare) return;
    try {
      await Share.share({ message: onShare(), title });
    } catch {
      // The person closed the share sheet.
    }
  };
  return (
    <View style={s.section}>
      <View style={s.head}>
        <View style={s.iconBubble}>
          <Icon name={icon} size={18} color={C.blue} />
        </View>
        <Text style={s.title} accessibilityRole="header" numberOfLines={2}>
          {title}
        </Text>
        {onShare && <IconButton name="share" label={`Share ${title}`} onPress={share} />}
        {onSearch && <IconButton name="search" label="Search employees" active={searching || !!search} onPress={() => setSearching((v) => !v)} />}
        <IconButton name={collapsed ? 'down' : 'up'} label={collapsed ? `Show ${title}` : `Hide ${title}`} onPress={() => setCollapsed((v) => !v)} />
      </View>
      {info ? (
        <View style={s.info}>
          <Icon name="info" size={14} color={C.muted} />
          <Text style={s.infoText}>{info}</Text>
        </View>
      ) : null}
      {!collapsed && (
        <>
          {onSearch && (searching || !!search) && <SearchField value={search ?? ''} onChange={onSearch} />}
          {extra}
          <View style={s.body}>{children}</View>
        </>
      )}
    </View>
  );
}

export function IconButton({ name, label, onPress, active }: { name: IconName; label: string; onPress: () => void; active?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => [s.iconBtn, active && s.iconBtnOn, pressed && { opacity: 0.7 }]}>
      <Icon name={name} size={17} color={active ? C.blue : C.soft} />
    </Pressable>
  );
}

export function SearchField({ value, onChange, placeholder = 'Search employees' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <View style={s.search}>
      <Icon name="search" size={16} color={C.muted} />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={C.faint}
        style={s.searchInput}
        autoCapitalize="none"
        autoCorrect={false}
        accessibilityLabel={placeholder}
        returnKeyType="search"
      />
      {value ? <IconButton name="close" label="Clear search" onPress={() => onChange('')} /> : null}
    </View>
  );
}

/** "All Employees 5 | MD 1 | Purchase 2 …" — the web's team tabs. */
export function TeamTabs({ total, teams, value, onChange }: { total: number; teams: [string, number][]; value: string | null; onChange: (t: string | null) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabs} style={s.tabsWrap}>
      <Tab label="All Employees" count={total} active={value === null} onPress={() => onChange(null)} />
      {teams.map(([name, count]) => (
        <Tab key={name} label={name} count={count} active={value === name} onPress={() => onChange(value === name ? null : name)} />
      ))}
    </ScrollView>
  );
}
function Tab({ label, count, active, onPress }: { label: string; count: number; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: active }} style={[s.tab, active && s.tabOn]}>
      <Text style={[s.tabText, active && s.tabTextOn]}>{label}</Text>
      <Text style={s.tabCount}>{count}</Text>
    </Pressable>
  );
}

/** Sort control: the web's sortable column headers, as chips. Tapping the active chip flips the direction. */
export function SortChips<K extends string>({ options, sort, onSort }: { options: { key: K; label: string }[]; sort: Sort<K>; onSort: (k: K) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.sortRow}>
      <Icon name="sort" size={14} color={C.muted} />
      {options.map((o) => {
        const on = sort.key === o.key;
        return (
          <Pressable
            key={o.key}
            onPress={() => onSort(o.key)}
            accessibilityRole="button"
            accessibilityLabel={`Sort by ${o.label}`}
            accessibilityState={{ selected: on }}
            style={[s.sortChip, on && s.sortChipOn]}>
            <Text style={[s.sortText, on && s.sortTextOn]}>
              {o.label}
              {on ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function Avatar({ name, size = 34 }: { name: string; size?: number }) {
  return (
    <View style={[s.avatar, { width: size, height: size, borderRadius: size / 2 }]}>
      <Text style={[s.avatarText, { fontSize: size * 0.36 }]}>{initials(name)}</Text>
    </View>
  );
}

/** A labelled figure; zero is shown faint, as on the web. */
export function Figure({ label, value, color, of, strong }: { label: string; value: number | string; color?: string; of?: number; strong?: boolean }) {
  const zero = value === 0;
  return (
    <View style={s.figure}>
      <Text style={s.figureLabel} numberOfLines={2}>
        {label}
      </Text>
      <Text style={[s.figureValue, { color: zero ? C.zero : (color ?? C.ink) }, strong && !zero && { fontWeight: '800' }]}>
        {typeof value === 'number' ? value.toLocaleString('en-IN') : value}
        {of !== undefined ? <Text style={s.figureOf}>/{of}</Text> : null}
      </Text>
    </View>
  );
}

/** A tappable employee card: avatar, name, a line under it, then a grid of figures. */
export function PersonCard({ name, sub, onPress, right, children }: { name: string; sub?: string; onPress?: () => void; right?: ReactNode; children?: ReactNode }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={onPress ? `Open ${name}'s tasks in WMS` : undefined}
      style={({ pressed }) => [s.person, pressed && onPress && { backgroundColor: '#F7F9FD' }]}>
      <View style={s.personHead}>
        <Avatar name={name} />
        <View style={s.personMain}>
          <Text style={s.personName} numberOfLines={1}>
            {name}
          </Text>
          {sub ? (
            <Text style={s.personSub} numberOfLines={1}>
              {sub}
            </Text>
          ) : null}
        </View>
        {right}
        {onPress && <Icon name="right" size={16} color={C.faint} />}
      </View>
      {children ? <View style={s.figures}>{children}</View> : null}
    </Pressable>
  );
}

export function Empty({ title, text, icon }: { title?: string; text: string; icon?: IconName }) {
  return (
    <View style={s.empty}>
      {icon && (
        <View style={s.emptyIcon}>
          <Icon name={icon} size={22} color={C.muted} />
        </View>
      )}
      {title ? <Text style={s.emptyTitle}>{title}</Text> : null}
      <Text style={s.emptyText}>{text}</Text>
    </View>
  );
}

/** A thin horizontal bar, as the web's progress tracks. */
export function Bar({ pct, color, height = 8, outline }: { pct: number; color: string; height?: number; outline?: boolean }) {
  return (
    <View style={[s.track, { height, borderRadius: height / 2 }, outline && { borderWidth: 1, borderColor: '#d6dbe4' }]}>
      <View style={{ width: `${Math.max(0, Math.min(100, pct))}%`, height: '100%', backgroundColor: color, borderRadius: height / 2, borderWidth: outline ? 1 : 0, borderColor: '#c3cad6' }} />
    </View>
  );
}

export const s = StyleSheet.create({
  section: { backgroundColor: C.card, borderRadius: 18, borderWidth: 1, borderColor: C.line, padding: 12, gap: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  iconBubble: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#EAF2FF', alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: C.ink, fontSize: 16, fontWeight: '800', marginLeft: 2 },
  info: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  infoText: { flex: 1, color: C.muted, fontSize: 12.5, lineHeight: 18 },
  body: { gap: 8 },
  iconBtn: { width: 36, height: 36, borderRadius: 10, borderWidth: 1, borderColor: C.lineStrong, alignItems: 'center', justifyContent: 'center', backgroundColor: C.card },
  iconBtnOn: { borderColor: C.blue, backgroundColor: '#EAF2FF' },
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderColor: C.lineStrong, borderRadius: 12, paddingLeft: 12, paddingRight: 4, minHeight: 44 },
  searchInput: { flex: 1, fontSize: 15, color: C.ink, paddingVertical: 8 },
  tabsWrap: { flexGrow: 0 },
  tabs: { backgroundColor: C.tabBg, borderRadius: 12, padding: 4, gap: 2 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 7, borderRadius: 9 },
  tabOn: { backgroundColor: C.card, shadowColor: '#0f172a', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  tabText: { color: C.soft, fontSize: 13, fontWeight: '600' },
  tabTextOn: { color: C.ink, fontWeight: '800' },
  tabCount: { color: C.soft, fontSize: 11.5, fontWeight: '700', backgroundColor: 'rgba(15,23,42,0.07)', borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden' },
  sortRow: { alignItems: 'center', gap: 6, paddingVertical: 2 },
  sortChip: { borderWidth: 1, borderColor: C.lineStrong, borderRadius: 999, paddingHorizontal: 11, paddingVertical: 6, backgroundColor: C.card },
  sortChipOn: { borderColor: C.blue, backgroundColor: '#EAF2FF' },
  sortText: { color: C.soft, fontSize: 12.5, fontWeight: '600' },
  sortTextOn: { color: C.blueDeep, fontWeight: '800' },
  avatar: { backgroundColor: '#1e293b', alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontWeight: '800' },
  figure: { minWidth: 64, flexGrow: 1, flexBasis: '22%', backgroundColor: '#F7F9FC', borderRadius: 10, paddingVertical: 7, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'space-between' },
  figureLabel: { color: C.muted, fontSize: 11, fontWeight: '600', textAlign: 'center', lineHeight: 14 },
  figureValue: { fontSize: 16, fontWeight: '700', marginTop: 2, fontVariant: ['tabular-nums'] },
  figureOf: { color: C.faint, fontSize: 11.5, fontWeight: '500' },
  person: { borderWidth: 1, borderColor: C.line, borderRadius: 14, padding: 10, gap: 8, backgroundColor: C.card },
  personHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  personMain: { flex: 1, minWidth: 0 },
  personName: { color: C.ink, fontSize: 15, fontWeight: '700' },
  personSub: { color: C.muted, fontSize: 12.5, marginTop: 1 },
  figures: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  empty: { alignItems: 'center', paddingVertical: 24, paddingHorizontal: 12, gap: 6 },
  emptyIcon: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: C.ink, fontSize: 16, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: C.muted, fontSize: 13.5, lineHeight: 19, textAlign: 'center' },
  track: { flex: 1, backgroundColor: '#F1F3F7', overflow: 'hidden' },
});
