// How far each drive file has been watched, as VLC reports it when it closes. Kept on this TV.
import AsyncStorage from '@react-native-async-storage/async-storage';

export type Progress = { position: number; duration: number; at: number; done: boolean };
export type ProgressMap = Record<string, Progress>;

const KEY = 'drive-progress';
/** The last 5% is credits. */
const DONE_FROM = 0.95;
/** Stopping in the first minute isn't worth resuming. */
const RESUME_FROM = 60_000;

/**
 * The new progress after VLC closes, or null to leave it as it was. `startedAt` is where playback
 * began and `away` how long VLC was open: VLC can report 0 for a film that ran to the end, and only
 * the time spent tells that apart from backing straight out.
 */
export function afterPlaying(
  result: { position: number | null; duration: number | null },
  startedAt: number,
  away: number,
  now: number,
): Progress | null {
  const { position, duration } = result;
  if (position === null || !duration || duration <= 0) return null;
  const done = position > 0 ? position >= duration * DONE_FROM : away >= (duration - startedAt) / 2;
  if (!done && position < RESUME_FROM) return null;
  return { position: done ? 0 : position, duration, at: now, done };
}

/** Where to continue: the file watched last if it's unfinished, else the one after it, else the first. */
export function upNext(paths: string[], progress: ProgressMap): number {
  let last = -1;
  paths.forEach((p, i) => {
    if (progress[p] && (last < 0 || progress[p].at > progress[paths[last]].at)) last = i;
  });
  if (last < 0) return 0;
  return progress[paths[last]].done ? Math.min(last + 1, paths.length - 1) : last;
}

export async function loadProgress(): Promise<ProgressMap> {
  try {
    return JSON.parse((await AsyncStorage.getItem(KEY)) ?? '{}');
  } catch {
    return {};
  }
}

export async function saveProgress(path: string, p: Progress): Promise<void> {
  const all = await loadProgress();
  await AsyncStorage.setItem(KEY, JSON.stringify({ ...all, [path]: p })).catch(() => {});
}

/** 3725000 ms → "1:02:05". */
export function clock(ms: number): string {
  const s = Math.floor(ms / 1000);
  const two = (n: number) => String(n).padStart(2, '0');
  const h = Math.floor(s / 3600);
  const m = Math.floor(s / 60) % 60;
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`;
}
