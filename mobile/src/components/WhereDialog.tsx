import { Image } from 'expo-image';
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { yearLabel } from '../lib/format';
import { supabase } from '../lib/supabase';
import { colors, fonts } from '../lib/theme';
import type { CardTitle } from '../lib/types';
import { whereToStream, type StreamingService } from '../lib/where-to-watch';

type State = { kind: 'loading' } | { kind: 'failed' } | { kind: 'done'; services: StreamingService[] };

/** Explore's Where to watch: the South African streaming services that have the title. */
export function WhereDialog({ item, onClose }: { item: CardTitle; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    whereToStream(supabase, item.id).then(
      (services) => !cancelled && setState({ kind: 'done', services }),
      () => !cancelled && setState({ kind: 'failed' }),
    );
    return () => {
      cancelled = true;
    };
  }, [item.id, attempt]);

  const retry = useCallback(() => {
    setState({ kind: 'loading' });
    setAttempt((n) => n + 1);
  }, []);

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={styles.centre} pointerEvents="box-none">
        <View style={[styles.dialog, { maxHeight: height - insets.top - insets.bottom - 24 }]} accessibilityViewIsModal>
          <View style={styles.head}>
            {item.posterUrl && <Image source={{ uri: item.posterUrl }} style={styles.poster} contentFit="cover" />}
            <View style={styles.headText}>
              <Text style={styles.heading} accessibilityRole="header">
                WHERE TO WATCH
              </Text>
              <Text style={styles.name} numberOfLines={2}>
                {item.name} <Text style={styles.year}>{yearLabel(item.year, item.endYear, item.type)}</Text>
              </Text>
            </View>
          </View>
          <ScrollView bounces={false} style={styles.scroll} contentContainerStyle={styles.body}>
            <View accessibilityLiveRegion="polite">
              <Answer state={state} />
            </View>
            <View style={styles.buttons}>
              <Pressable
                accessibilityRole="button"
                onPress={onClose}
                style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
              >
                <Text style={styles.btnText}>Close</Text>
              </Pressable>
              {state.kind === 'failed' && (
                <Pressable
                  accessibilityRole="button"
                  onPress={retry}
                  style={({ pressed }) => [styles.btn, styles.btnRetry, pressed && styles.pressed]}
                >
                  <Text style={[styles.btnText, styles.btnTextRetry]}>Try again</Text>
                </Pressable>
              )}
            </View>
            {/* TMDB requires this credit wherever its where-to-watch data is shown. */}
            <Text style={styles.credit}>Streaming data from JustWatch</Text>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function Answer({ state }: { state: State }) {
  if (state.kind === 'loading') {
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={colors.red} />
        <Text style={styles.loadingText}>Checking South African services</Text>
      </View>
    );
  }
  if (state.kind === 'failed') {
    return <Message title="Couldn’t check right now" text="Check your connection, then try again." />;
  }
  if (!state.services.length) {
    return (
      <Message
        title="Not listed on a streaming service in South Africa"
        text="It may still be on DStv, which isn’t covered, or Disney+, where listings can be incomplete."
      />
    );
  }
  return (
    <>
      <Text style={styles.label}>STREAMING IN SOUTH AFRICA</Text>
      <View style={styles.services}>
        {state.services.map((s) => (
          <View key={s.id} style={styles.service} accessible accessibilityLabel={s.likely ? `${s.name}, likely` : s.name}>
            {s.logo ? (
              <Image source={{ uri: s.logo }} style={styles.logo} contentFit="cover" />
            ) : (
              <View style={[styles.logo, styles.noLogo]}>
                <Text style={styles.noLogoText}>{s.name.charAt(0).toUpperCase()}</Text>
              </View>
            )}
            <View>
              <Text style={styles.serviceName} numberOfLines={2}>
                {s.name}
              </Text>
              {s.likely && <Text style={styles.likely}>Likely</Text>}
            </View>
          </View>
        ))}
      </View>
      {state.services.some((s) => s.likely) && (
        <Text style={styles.note}>Likely: it’s on Disney+ in the UK, Australia and New Zealand.</Text>
      )}
    </>
  );
}

function Message({ title, text }: { title: string; text: string }) {
  return (
    <>
      <Text style={styles.msgTitle}>{title}</Text>
      <Text style={styles.msgText}>{text}</Text>
    </>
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
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  headText: { flex: 1, minWidth: 0 },
  poster: { width: 48, height: 72, borderRadius: 8 },
  heading: { color: colors.text, fontFamily: fonts.display, fontSize: 21, lineHeight: 24, letterSpacing: 0.8 },
  name: { color: colors.synopsis, fontFamily: fonts.bodySemi, fontSize: 14, lineHeight: 19, marginTop: 4 },
  year: { color: colors.muted, fontFamily: fonts.bodyMedium },
  scroll: { flexGrow: 0 },
  body: { paddingHorizontal: 14, paddingTop: 16, paddingBottom: 14 },
  loading: { height: 116, alignItems: 'center', justifyContent: 'center', gap: 12 },
  loadingText: { color: colors.muted, fontFamily: fonts.bodySemi, fontSize: 13 },
  label: { color: colors.muted, fontFamily: fonts.bodyBold, fontSize: 11, lineHeight: 14, letterSpacing: 1.3 },
  services: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 14, marginTop: 14 },
  service: { width: 76, alignItems: 'center', gap: 8 },
  logo: { width: 64, height: 64, borderRadius: 14 },
  noLogo: { backgroundColor: colors.surface2, alignItems: 'center', justifyContent: 'center' },
  noLogoText: { color: colors.text, fontFamily: fonts.display, fontSize: 28 },
  serviceName: { color: colors.text, fontFamily: fonts.bodySemi, fontSize: 12.5, lineHeight: 16, textAlign: 'center' },
  likely: { color: colors.muted, fontFamily: fonts.body, fontSize: 11.5, lineHeight: 15, textAlign: 'center' },
  note: { color: colors.muted, fontFamily: fonts.body, fontSize: 12, lineHeight: 17, marginTop: 12 },
  msgTitle: { color: colors.text, fontFamily: fonts.bodyBold, fontSize: 15, lineHeight: 21 },
  msgText: { color: colors.synopsis, fontFamily: fonts.body, fontSize: 13, lineHeight: 19, marginTop: 6 },
  buttons: { flexDirection: 'row', gap: 8, marginTop: 18 },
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
  btnRetry: { backgroundColor: colors.red, borderColor: colors.red },
  btnText: { color: colors.text, fontFamily: fonts.bodyBold, fontSize: 14 },
  btnTextRetry: { color: '#fff' },
  pressed: { opacity: 0.7 },
  credit: { color: colors.muted, fontFamily: fonts.body, fontSize: 11.5, lineHeight: 15, textAlign: 'center', marginTop: 12 },
});
