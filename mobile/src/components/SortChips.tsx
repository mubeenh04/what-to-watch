import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { colors, fonts } from '../lib/theme';
import type { SortDir, SortKey, TitleSort } from '../lib/types';

const KEYS: { key: SortKey; label: string }[] = [
  { key: 'year', label: 'Year' },
  { key: 'imdb', label: 'IMDb' },
  { key: 'metacritic', label: 'Metacritic' },
];

const ORDER_NAMES: Record<SortKey, Record<SortDir, string>> = {
  year: { desc: 'newest first', asc: 'oldest first' },
  imdb: { desc: 'highest first', asc: 'lowest first' },
  metacritic: { desc: 'highest first', asc: 'lowest first' },
};

type Props = {
  sort: TitleSort;
  onChange: (s: TitleSort) => void;
  /** The page's own order, shown as chosen when nothing is: Home lists newest first. */
  fallback?: TitleSort;
};

/**
 * Sort chips under the tabs: Year, IMDb, Metacritic. Tapping a chip sorts high to low (newest
 * first for Year), tapping it again flips to low to high, and a third tap goes back to the page's
 * own order.
 */
export function SortChips({ sort, onChange, fallback = null }: Props) {
  const shown = sort ?? fallback;

  const press = (key: SortKey) => {
    Haptics.selectionAsync().catch(() => {});
    const current = shown?.key === key ? shown.dir : null;
    if (current === null) onChange({ key, dir: 'desc' });
    else if (current === 'desc') onChange({ key, dir: 'asc' });
    else onChange(null);
  };

  return (
    <View style={styles.bar}>
      <Text style={styles.label}>SORT</Text>
      {KEYS.map(({ key, label }) => {
        const dir = shown?.key === key ? shown.dir : null;
        return (
          <Pressable
            key={key}
            onPress={() => press(key)}
            hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
            accessibilityRole="button"
            accessibilityState={{ selected: dir !== null }}
            accessibilityLabel={dir ? `Sorted by ${label}, ${ORDER_NAMES[key][dir]}` : `Sort by ${label}`}
            accessibilityHint={dir ? 'Tap to change the order' : undefined}
            style={({ pressed }) => [styles.chip, dir && styles.chipOn, pressed && { opacity: 0.7 }]}
          >
            {dir && <Arrow up={dir === 'asc'} />}
            <Text style={[styles.chipText, dir && styles.chipTextOn]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function Arrow({ up }: { up: boolean }) {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke={colors.redSoftText} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
      <Path d={up ? 'M12 19V5M6 11l6-6 6 6' : 'M12 5v14M6 13l6 6 6-6'} />
    </Svg>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 12, paddingHorizontal: 18 },
  label: { color: colors.muted, fontFamily: fonts.bodyBold, fontSize: 11, letterSpacing: 1.3, marginRight: 2 },
  chip: {
    height: 34,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.line,
  },
  chipOn: { backgroundColor: colors.redTint, borderColor: colors.redTintBorder },
  chipText: { color: colors.synopsis, fontFamily: fonts.bodySemi, fontSize: 12.5 },
  chipTextOn: { color: colors.redSoftText },
});
