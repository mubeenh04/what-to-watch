import { useEffect, useRef, useState } from 'react';
import { AppState, FlatList, Linking, StyleSheet, Text, View } from 'react-native';

import DrivePlayer from '../../modules/drive-player';
import { fileLabel, type DriveFile } from '../lib/drive-files';
import { clock, upNext, type ProgressMap } from '../lib/progress';
import { fonts } from '../lib/theme';
import { SAFE_Y, px } from '../lib/tv';
import type { CardTitle } from '../lib/types';
import { CheckIcon } from '../components/Icons';
import { Focusable, tvColors as c } from './focus';
import { T, TvButton } from './ui';

const ROW = px(92);

/** A series' episodes on the drive, or a film's files when there are several. OK plays one. */
export function FilesPanel({
  item,
  files,
  progress,
  onPlay,
}: {
  item: CardTitle;
  files: DriveFile[];
  progress: ProgressMap;
  onPlay: (file: DriveFile, fromStart: boolean) => void;
}) {
  const next = upNext(files.map((f) => f.path), progress);
  // Focus starts on the episode to continue with, and moves there again after one is watched.
  const list = useRef<FlatList<DriveFile>>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else list.current?.scrollToIndex({ index: next, animated: false, viewPosition: 0.4 });
  }, [next]);

  return (
    <View style={StyleSheet.absoluteFill}>
      <View style={styles.dim} />
      <View style={styles.panel}>
        <View style={{ gap: px(8) }}>
          <Text style={[T.h1, { fontSize: px(56), lineHeight: px(58) }]} numberOfLines={2}>
            {item.name}
          </Text>
          <Text style={T.small}>
            {files.length} {item.type === 'series' ? 'episode' : 'file'}
            {files.length === 1 ? '' : 's'} on your drive
          </Text>
        </View>
        <FlatList
          ref={list}
          data={files}
          keyExtractor={(f) => f.path}
          initialScrollIndex={Math.max(0, next - 2)}
          getItemLayout={(_, index) => ({ length: ROW, offset: ROW * index, index })}
          initialNumToRender={14}
          removeClippedSubviews={false}
          showsVerticalScrollIndicator={false}
          style={{ marginHorizontal: px(-14) }}
          contentContainerStyle={{ paddingHorizontal: px(14), paddingVertical: px(10) }}
          renderItem={({ item: f, index }) => {
            const p = progress[f.path];
            return (
              <View style={{ height: ROW, justifyContent: 'center' }}>
                <Focusable
                  focusKey={`file:${f.path}`}
                  preferred={index === next}
                  onPress={() => onPlay(f, false)}
                  onHold={() => onPlay(f, true)}
                  accessibilityRole="button"
                  accessibilityLabel={`Play ${fileLabel(f)}`}
                  style={(on) => [styles.row, on && { backgroundColor: c.text }]}
                >
                  {(on) => (
                    <>
                      <Text style={[styles.name, on && { color: c.bg }]} numberOfLines={1}>
                        {fileLabel(f)}
                      </Text>
                      {p?.done ? (
                        <CheckIcon size={px(26)} color={on ? c.bg : c.dim} />
                      ) : p ? (
                        <Text style={[T.small, on && { color: c.bg }]}>{clock(p.position)}</Text>
                      ) : null}
                    </>
                  )}
                </Focusable>
              </View>
            );
          }}
        />
        <Text style={T.small}>
          <Text style={T.strong}>OK</Text> Play in VLC{'   '}
          <Text style={T.strong}>Hold OK</Text> From the start{'   '}
          <Text style={T.strong}>Back</Text> Close
        </Text>
      </View>
    </View>
  );
}

const SETUP = {
  vlc: {
    title: 'Get VLC first',
    text: 'Films and series on your drive play in VLC, which is free. Install it, open it once and let it read your files, then come back here.',
    button: 'Open the Play Store',
  },
  access: {
    title: 'Let the app read your drive',
    text: 'In the TV settings that open next, switch on file access for What to Watch, then press Back. The app only looks at file names and opens files in VLC. It never changes or deletes anything.',
    button: 'Open TV settings',
  },
};

/** One step to do before the drive works. Closes itself when it's done. */
export function SetupPanel({ need, onClose }: { need: 'vlc' | 'access'; onClose: () => void }) {
  const s = SETUP[need];
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || !DrivePlayer) return;
      if (need === 'vlc' ? DrivePlayer.isVlcInstalled() : DrivePlayer.hasAccess()) onClose();
    });
    return () => sub.remove();
  }, [need, onClose]);

  const go = async () => {
    try {
      if (need === 'vlc') await Linking.openURL('market://details?id=org.videolan.vlc');
      else if (!DrivePlayer?.requestAccess()) setFailed(true);
    } catch {
      setFailed(true);
    }
  };
  return (
    <View style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center' }]}>
      <View style={styles.dim} />
      <View style={styles.box}>
        <Text style={[T.h1, { fontSize: px(56), lineHeight: px(58) }]}>{s.title}</Text>
        <Text style={T.body}>{s.text}</Text>
        {failed && (
          <Text style={[T.small, { color: c.redSoftText }]}>
            {need === 'vlc'
              ? "The Play Store didn't open. Search for VLC in the TV's apps."
              : 'That page didn\'t open. In the TV settings, go to Apps, then Special app access, then All files access.'}
          </Text>
        )}
        <View style={{ flexDirection: 'row', gap: px(16) }}>
          <TvButton label={s.button} primary preferred onPress={go} />
          <TvButton label="Not now" onPress={onClose} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(10,10,12,0.7)' },
  panel: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    width: px(900),
    backgroundColor: c.panel,
    paddingTop: SAFE_Y,
    paddingBottom: SAFE_Y,
    paddingRight: px(96),
    paddingLeft: px(64),
    gap: px(24),
  },
  row: {
    height: ROW - px(16),
    flexDirection: 'row',
    alignItems: 'center',
    gap: px(20),
    paddingHorizontal: px(26),
    borderRadius: px(14),
    backgroundColor: c.surface2,
  },
  name: { flex: 1, color: c.text, fontFamily: fonts.bodySemi, fontSize: px(26) },
  box: { width: px(1000), backgroundColor: c.panel, borderRadius: px(24), padding: px(56), gap: px(28) },
});
