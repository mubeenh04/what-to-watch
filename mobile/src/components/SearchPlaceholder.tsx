import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, Text, View, type DimensionValue } from 'react-native';

import { colors, fonts } from '../lib/theme';

/** A search slower than this says so, so it doesn't look stuck. */
const SLOW_MS = 4000;

/** Pulsing card shapes shown in place of the list while a search runs. */
export function SearchPlaceholder({ query }: { query: string }) {
  const pulse = useRef(new Animated.Value(1)).current;
  const [slow, setSlow] = useState(false);

  useEffect(() => {
    setSlow(false);
    const t = setTimeout(() => setSlow(true), SLOW_MS);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    let stopped = false;
    const step = (toValue: number) =>
      Animated.timing(pulse, { toValue, duration: 650, easing: Easing.inOut(Easing.ease), useNativeDriver: true });
    const loop = Animated.loop(Animated.sequence([step(0.6), step(1)]));
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduce) => {
        if (!reduce && !stopped) loop.start();
      });
    return () => {
      stopped = true;
      loop.stop();
    };
  }, [pulse]);

  return (
    <View style={styles.list}>
      {slow && (
        <Text style={styles.slow} numberOfLines={1} accessibilityLiveRegion="polite">
          {query ? `Still searching for “${query}”…` : 'Still loading…'}
        </Text>
      )}
      {[0, 1, 2].map((i) => (
        <View key={i} style={styles.card} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Animated.View style={[styles.poster, { opacity: pulse }]} />
          <Animated.View style={[styles.body, { opacity: pulse }]}>
            <Bone width="70%" height={18} />
            <View style={styles.genres}>
              <Bone width={52} height={16} />
              <Bone width={64} height={16} />
            </View>
            <Bone width="100%" height={11} />
            <Bone width="96%" height={11} />
            <Bone width="60%" height={11} />
            <Bone width="80%" height={14} />
            <Bone width="100%" height={34} />
            <Bone width="100%" height={34} />
          </Animated.View>
        </View>
      ))}
    </View>
  );
}

const Bone = ({ width, height }: { width: DimensionValue; height: number }) => (
  <View style={[styles.bone, { width, height }]} />
);

const BONE = '#3c3c43';

const styles = StyleSheet.create({
  // Same insets and card shape as TitleList and TitleCard, so results land where the shapes were.
  list: { flex: 1, overflow: 'hidden', paddingHorizontal: 14, paddingTop: 12, gap: 14 },
  slow: { color: colors.synopsis, fontFamily: fonts.bodySemi, fontSize: 13, lineHeight: 18, textAlign: 'center' },
  card: {
    flexShrink: 0,
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderRadius: 16,
    overflow: 'hidden',
  },
  poster: { width: 112, minHeight: 168, backgroundColor: BONE },
  body: { flex: 1, paddingVertical: 14, paddingHorizontal: 12, gap: 10 },
  genres: { flexDirection: 'row', gap: 6 },
  bone: { borderRadius: 6, backgroundColor: BONE },
});
