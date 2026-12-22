import * as Haptics from 'expo-haptics';
import { useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
  type LayoutChangeEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts } from '../lib/theme';
import type { CardTitle } from '../lib/types';
import { StarRating } from './StarRating';
import { TitleCard, type CardKind } from './TitleCard';

type Props = {
  item: CardTitle;
  kind: CardKind;
  /** Where the card sat in the window, so it can lift from there. */
  fromTop?: number;
  /** Called once the dialog has closed. No rating means it was skipped. */
  onDone: (item: CardTitle, rating?: number | null) => void;
};

/**
 * Shown after Watched: the card lifts out of the list and asks for a rating before the title moves
 * to History. Rating is optional: Skip, a tap outside or Android's back button move it unrated.
 */
export function RateDialog({ item, kind, fromTop, onDone }: Props) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [rating, setRating] = useState<number | null>(item.rating);
  const shown = useRef(new Animated.Value(0)).current; // 0 closed, 1 open: the dimming and the stars
  const fade = useRef(new Animated.Value(0)).current; // the whole dialog, hidden until it's measured
  const lift = useRef(new Animated.Value(0)).current;
  const opened = useRef(false);
  const closing = useRef(false);
  // A title rated before (then moved back) can have that rating cleared here too.
  const canSave = rating !== null || item.rating !== null;

  const open = (e: LayoutChangeEvent) => {
    if (opened.current) return;
    opened.current = true;
    if (fromTop !== undefined) lift.setValue(fromTop - e.nativeEvent.layout.y);
    fade.setValue(1);
    const timing = { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true };
    Animated.parallel([Animated.timing(shown, timing), Animated.timing(lift, { ...timing, toValue: 0 })]).start();
  };

  const close = (value?: number | null) => {
    if (closing.current) return;
    closing.current = true;
    const timing = { toValue: 0, duration: 180, useNativeDriver: true };
    Animated.parallel([Animated.timing(shown, timing), Animated.timing(fade, timing)]).start(() => onDone(item, value));
  };
  const skip = () => close();

  const pick = (v: number | null) => {
    Haptics.selectionAsync().catch(() => {});
    setRating(v);
  };

  return (
    <Modal visible transparent animationType="none" onRequestClose={skip} statusBarTranslucent>
      <Animated.View style={[styles.scrim, { opacity: shown }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={skip} accessibilityLabel="Close without rating" />
      </Animated.View>
      <View style={styles.centre} pointerEvents="box-none">
        <Animated.View
          onLayout={open}
          style={[
            styles.dialog,
            { maxHeight: height - insets.top - insets.bottom - 24, opacity: fade, transform: [{ translateY: lift }] },
          ]}
        >
          <ScrollView bounces={false} style={styles.scroll}>
            <TitleCard item={item} kind={kind} bare />
            <Animated.View style={[styles.rate, { opacity: shown }]}>
              <Text style={styles.heading} accessibilityRole="header">
                HOW WAS IT?
              </Text>
              <StarRating value={rating} onChange={pick} size={44} gap={6} />
              <Text style={[styles.hint, rating !== null && styles.hintRated]} accessibilityLiveRegion="polite">
                {rating !== null ? `${rating} out of 5` : 'Tap a star. The left side gives a half.'}
              </Text>
              <View style={styles.buttons}>
                <Pressable
                  accessibilityRole="button"
                  onPress={skip}
                  style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
                >
                  <Text style={styles.btnText}>Skip</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ disabled: !canSave }}
                  disabled={!canSave}
                  onPress={() => close(rating)}
                  style={({ pressed }) => [styles.btn, canSave && styles.btnSave, pressed && styles.pressed]}
                >
                  <Text style={[styles.btnText, canSave ? styles.btnTextSave : styles.btnTextOff]}>Save rating</Text>
                </Pressable>
              </View>
            </Animated.View>
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.55)' },
  centre: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14 },
  dialog: {
    width: '100%',
    maxWidth: 520,
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.line,
    overflow: 'hidden',
  },
  scroll: { flexGrow: 0 },
  rate: { borderTopWidth: 1, borderTopColor: colors.line, padding: 14, paddingTop: 16, alignItems: 'center' },
  heading: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 21,
    lineHeight: 24,
    letterSpacing: 0.8,
    marginBottom: 12,
  },
  hint: { color: colors.muted, fontFamily: fonts.bodySemi, fontSize: 13, lineHeight: 18, marginTop: 8 },
  hintRated: { color: colors.letterboxdText },
  buttons: { flexDirection: 'row', gap: 8, alignSelf: 'stretch', marginTop: 16 },
  btn: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 9,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
  },
  btnSave: { backgroundColor: colors.red, borderColor: colors.red },
  btnText: { color: colors.text, fontFamily: fonts.bodyBold, fontSize: 14 },
  btnTextSave: { color: '#fff' },
  btnTextOff: { color: colors.muted },
  pressed: { opacity: 0.7 },
});
