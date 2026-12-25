import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import DrivePlayer from '../../modules/drive-player';
import { scanDrives, ScanNotAllowedError, type ScanResult } from '../lib/drive-scan';
import { supabase } from '../lib/supabase';
import { useAppData } from './app-data';

const LAST_KEY = 'drive-last-scan';
const EVERY = 6 * 60 * 60 * 1000;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function scanNote(r: ScanResult): string {
  if (r.kind === 'no-drive') return 'No drive found. Plug it into the TV box and try again.';
  if (r.warning) return 'Far fewer files than last time, so nothing was removed from your lists.';
  const parts = [`${plural(r.files, 'video')} on the drive`];
  if (r.added) parts.push(`${r.added} new`);
  if (r.removed) parts.push(`${r.removed} gone`);
  const review = r.review ? ` ${plural(r.review, 'file')} couldn't be matched to a title.` : '';
  const partial = r.partial ? " Some folders couldn't be read." : '';
  return `${parts.join(', ')}.${review}${partial}`;
}

export type DriveScan = { scanning: boolean; note: string | null; scan: () => void };

/** Scans when the TV app opens or comes back, at most every 6 hours, and when asked. */
export function useDriveScan(): DriveScan {
  const { bump } = useAppData();
  const [scanning, setScanning] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const busy = useRef(false);

  const run = useCallback(
    async (asked: boolean) => {
      if (busy.current || !DrivePlayer) return;
      if (!asked) {
        if (!DrivePlayer.hasAccess()) return;
        const last = Number(await AsyncStorage.getItem(LAST_KEY).catch(() => null));
        if (Date.now() - last < EVERY || busy.current) return;
      }
      busy.current = true;
      setScanning(true);
      setNote(null);
      try {
        const newId = () =>
          'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => Math.floor(Math.random() * 16).toString(16));
        const r = await scanDrives(supabase, DrivePlayer, { newDrives: asked, newId });
        if (r.kind === 'done') {
          await AsyncStorage.setItem(LAST_KEY, String(Date.now())).catch(() => {});
          if (r.added || r.removed) bump();
        }
        if (asked || r.kind === 'done') setNote(scanNote(r));
      } catch (e) {
        if (asked)
          setNote(
            e instanceof ScanNotAllowedError
              ? "This account can't add drive files yet."
              : "The scan didn't finish. Check the TV's internet connection and try again.",
          );
      } finally {
        busy.current = false;
        setScanning(false);
      }
    },
    [bump],
  );

  useEffect(() => {
    run(false);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') run(false);
    });
    return () => sub.remove();
  }, [run]);

  const scan = useCallback(() => run(true), [run]);
  return { scanning, note, scan };
}
