import { useCallback, useRef, useState } from 'react';
import { Linking } from 'react-native';

import DrivePlayer from '../../modules/drive-player';
import { driveFiles, fileLabel, type DriveFile } from '../lib/drive-files';
import { netflixId, netflixUrl } from '../lib/netflix';
import { afterPlaying, loadProgress, saveProgress, type ProgressMap } from '../lib/progress';
import { supabase } from '../lib/supabase';
import type { CardTitle } from '../lib/types';
import { useToast } from '../state/toast';
import type { OpenDetails } from './TvApp';

export type PlayPanel =
  | { kind: 'files'; item: CardTitle; files: DriveFile[]; progress: ProgressMap }
  /** Something to set up first. */
  | { kind: 'setup'; need: 'vlc' | 'access' };

export async function openInNetflix(item: CardTitle): Promise<boolean> {
  const url = netflixUrl(await netflixId(supabase, item.id), item.name);
  if (DrivePlayer) return DrivePlayer.openNetflix(url);
  try {
    await Linking.openURL(url);
    return true;
  } catch {
    return false;
  }
}

/** What OK on a card does: a drive title plays in VLC (series list their episodes), others open in Netflix. */
export function usePlay(openDetails: OpenDetails) {
  const toast = useToast();
  const [panel, setPanel] = useState<PlayPanel | null>(null);
  const busy = useRef(false);

  const playFile = useCallback(
    async (item: CardTitle, file: DriveFile, fromStart = false) => {
      if (!DrivePlayer) return;
      if (!DrivePlayer.isVlcInstalled()) return setPanel({ kind: 'setup', need: 'vlc' });
      if (!DrivePlayer.hasAccess()) return setPanel({ kind: 'setup', need: 'access' });

      const drives = await DrivePlayer.drives();
      let found: string | null = null;
      for (const d of drives) found ??= (await DrivePlayer.find(d.path, [file.path]))[0];
      if (!found) {
        toast(
          drives.length
            ? `“${item.name}” isn't on the drive any more. If you moved it, scan the drive from Account.`
            : 'Plug the hard drive into the TV box to play this.',
          { error: true },
        );
        return;
      }

      const saved = (await loadProgress())[file.path];
      const resume = saved && !saved.done ? saved.position : 0;
      // Nothing saved here: VLC may still remember its own place, so leave it to VLC (-1).
      const position = fromStart || saved?.done ? 0 : resume || -1;
      const title = file.episode === null ? item.name : `${item.name} ${fileLabel(file)}`;
      const started = Date.now();
      try {
        const result = await DrivePlayer.play(found, title, position);
        const now = Date.now();
        const p = afterPlaying(result, Math.max(0, position), now - started, now);
        if (p) await saveProgress(file.path, p);
      } catch {
        toast(`VLC couldn't open “${item.name}”.`, { error: true });
      }
      const progress = await loadProgress();
      setPanel((cur) => (cur?.kind === 'files' ? { ...cur, progress } : cur));
    },
    [toast],
  );

  const start = useCallback(
    async (item: CardTitle, move: Parameters<OpenDetails>[1], fromStart: boolean) => {
      if (busy.current) return;
      busy.current = true;
      try {
        if (item.where.some((w) => w.kind === 'local')) {
          const files = await driveFiles(supabase, item.id);
          if (files.length === 1 && item.type === 'movie') {
            // Not awaited: this settles only when VLC closes.
            void playFile(item, files[0], fromStart);
            return;
          }
          if (files.length) return setPanel({ kind: 'files', item, files, progress: await loadProgress() });
        }
        if (item.where.some((w) => w.kind === 'streaming' && /netflix/i.test(w.name))) {
          if (!(await openInNetflix(item))) toast("Netflix isn't installed on this TV.", { error: true });
          return;
        }
        // Marked as downloaded by hand: there's no file to play.
        openDetails(item, move);
      } catch {
        toast(`Couldn't open “${item.name}”. Check the TV's internet connection.`, { error: true });
      } finally {
        // A second press while the other app is opening shouldn't open it twice.
        setTimeout(() => (busy.current = false), 1000);
      }
    },
    [playFile, openDetails, toast],
  );

  const play = useCallback<OpenDetails>((item, move) => void start(item, move, false), [start]);
  const playFromStart = useCallback<OpenDetails>((item, move) => void start(item, move, true), [start]);
  const askAccess = useCallback(() => setPanel({ kind: 'setup', need: 'access' }), []);
  const closePanel = useCallback(() => setPanel(null), []);
  return { panel, closePanel, play, playFromStart, playFile, askAccess };
}
