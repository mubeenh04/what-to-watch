import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState, type ComponentType } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';

import { filteredOutNote, placeOf, type ElsewhereSection, type ElsewhereTitle } from '../lib/elsewhere';
import { yearLabel } from '../lib/format';
import { colors, fonts } from '../lib/theme';
import { useAppData } from '../state/app-data';
import { BookmarkIcon, ChevronRightIcon, ClockIcon, CompassIcon, HomeIcon } from './Icons';

type IconProps = { size?: number; color?: string; strokeWidth?: number };
const PLACES: Record<ElsewhereSection, { label: string; Icon: ComponentType<IconProps>; bg: string; text: string }> = {
  home: { label: 'Home', Icon: HomeIcon, bg: 'rgba(227,48,60,0.18)', text: colors.redSoftText },
  watchlist: { label: 'Watchlist', Icon: BookmarkIcon, bg: 'rgba(79,191,122,0.16)', text: colors.okText },
  explore: { label: 'Explore', Icon: CompassIcon, bg: 'rgba(95,168,255,0.17)', text: '#a9cfff' },
  history: { label: 'History', Icon: ClockIcon, bg: '#37373d', text: '#d5d5da' },
};

const PATHS = { home: '/', explore: '/explore', watchlist: '/watchlist' } as const;

/** Rows shown before "Show more", and the most it opens to. */
const FIRST = 3;
const MOST = 20;

export function SectionLabel({ children }: { children: string }) {
  return (
    <Text style={styles.label} accessibilityRole="header">
      {children.toUpperCase()}
    </Text>
  );
}

/** Search matches from other lists, each with where it is. Tapping one goes to it. */
export function ElsewhereList({ matches, search, label }: { matches: ElsewhereTitle[]; search: string; label: string }) {
  const [open, setOpen] = useState(false);
  const { filters, showTitle } = useAppData();
  const router = useRouter();
  const shown = matches.slice(0, open ? MOST : FIRST);
  const more = Math.min(matches.length, MOST) - shown.length;

  const go = (t: ElsewhereTitle) => {
    Keyboard.dismiss();
    showTitle(t, search);
    router.navigate(PATHS[placeOf(t).page]);
  };

  return (
    <View style={styles.group}>
      <SectionLabel>{label}</SectionLabel>
      <View style={styles.box}>
        {shown.map((t, i) => {
          const place = PLACES[t.section];
          const year = yearLabel(t.year, t.endYear, t.type);
          const note = t.filteredOut
            ? filteredOutNote(filters[placeOf(t).page])
            : `${t.type === 'movie' ? 'Movie' : 'Series'}${t.imdb !== null ? ` · IMDb ${t.imdb.toFixed(1)}` : ''}`;
          return (
            <Pressable
              key={t.id}
              accessibilityRole="button"
              accessibilityLabel={`${t.name}, ${year}, ${note}. Go to ${place.label}`}
              onPress={() => go(t)}
              style={({ pressed }) => [styles.row, i > 0 && styles.line, pressed && { opacity: 0.7 }]}
            >
              <View style={styles.thumb}>
                {t.posterUrl ? (
                  <Image source={{ uri: t.posterUrl }} style={StyleSheet.absoluteFill} contentFit="cover" />
                ) : (
                  <Text style={styles.letter}>{t.name.replace(/^the\s+/i, '').charAt(0).toUpperCase()}</Text>
                )}
              </View>
              <View style={styles.words}>
                <Text style={styles.name} numberOfLines={2}>
                  {t.name}
                  <Text style={styles.year}>  {year}</Text>
                </Text>
                <Text style={[styles.note, t.filteredOut && { color: colors.redSoftText }]}>{note}</Text>
              </View>
              <View style={[styles.place, { backgroundColor: place.bg }]}>
                <place.Icon size={13} color={place.text} strokeWidth={2.3} />
                <Text style={[styles.placeText, { color: place.text }]}>{place.label}</Text>
              </View>
              <ChevronRightIcon color={colors.muted} />
            </Pressable>
          );
        })}
        {more > 0 && (
          <Pressable
            accessibilityRole="button"
            onPress={() => setOpen(true)}
            style={({ pressed }) => [styles.more, styles.line, pressed && { opacity: 0.7 }]}
          >
            <Text style={styles.moreText}>Show {more} more</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 8 },
  label: {
    marginHorizontal: 4,
    color: colors.muted,
    fontFamily: fonts.display,
    fontSize: 13,
    lineHeight: 16,
    letterSpacing: 1.3,
  },
  box: { backgroundColor: colors.surface, borderRadius: 16, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 9, paddingLeft: 10, paddingRight: 9 },
  line: { borderTopWidth: 1, borderTopColor: colors.line },
  thumb: {
    width: 36,
    height: 54,
    borderRadius: 6,
    overflow: 'hidden',
    backgroundColor: colors.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  letter: { color: colors.text, fontFamily: fonts.display, fontSize: 18 },
  words: { flex: 1, minWidth: 0, gap: 4 },
  name: { color: colors.text, fontFamily: fonts.display, fontSize: 16.5, lineHeight: 19 },
  year: { color: colors.muted, fontFamily: fonts.bodyMedium, fontSize: 12 },
  note: { color: colors.muted, fontFamily: fonts.body, fontSize: 12, lineHeight: 16 },
  place: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 7,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  placeText: { fontFamily: fonts.bodyBold, fontSize: 12, lineHeight: 14 },
  more: { alignItems: 'center', paddingVertical: 13 },
  moreText: { color: colors.redSoftText, fontFamily: fonts.bodyBold, fontSize: 13 },
});
