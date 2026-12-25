// Scanning the hard drive from the TV. Same job as the Mac scanner (scripts/local-drive), for when
// the drive lives on the TV box: list the video files and send the list to drive-scan, which matches new
// files to TMDB and puts their titles in Home.
import type { SupabaseClient } from '@supabase/supabase-js';

import type { Drive, ListedFile } from '../../modules/drive-player';
import { isBonus, MIN_SIZE, parsePath, SKIP_FOLDERS, VIDEO_EXTENSIONS, type ParsedName } from './drive-names';

export type DriveReader = {
  drives(): Promise<Drive[]>;
  find(root: string, paths: string[]): Promise<(string | null)[]>;
  list(
    root: string,
    folders: string[],
    extensions: string[],
    skipFolders: string[],
    minSize: number,
  ): Promise<{ files: ListedFile[]; unreadable: string[] }>;
};

type KnownFile = {
  file_path: string;
  match_status: string;
  parsed_title: string | null;
  parsed_year: number | null;
  parsed_kind: 'movie' | 'episode' | null;
  season: number | null;
  episode: number | null;
  tmdb_hint: number | null;
  imdb_hint: string | null;
};
type KnownDrive = { name: string; volume: string | null; files: KnownFile[] };
type SentFile = Omit<ParsedName, 'kind'> & { kind: ParsedName['kind'] | null; path: string; size: number; mtime: string };

export type ScanResult =
  | { kind: 'no-drive' }
  /** `partial`: some folders couldn't be read, so nothing was removed. */
  | { kind: 'done'; files: number; added: number; removed: number; review: number; partial: boolean; warning: string | null };

export class ScanNotAllowedError extends Error {}

const CHUNK = 1000;
const PAGE = 1000;

async function knownDrives(client: SupabaseClient): Promise<KnownDrive[]> {
  const { data: drives, error } = await client.from('local_drive').select('drive_id,name,volume_label');
  if (error) throw error;
  const out: KnownDrive[] = [];
  for (const d of drives ?? []) {
    const files: KnownFile[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error: e } = await client
        .from('local_file')
        .select('file_path,match_status,parsed_title,parsed_year,parsed_kind,season,episode,tmdb_hint,imdb_hint')
        .eq('drive_id', d.drive_id)
        .order('file_id')
        .range(from, from + PAGE - 1);
      if (e) throw e;
      files.push(...((data ?? []) as KnownFile[]));
      if ((data ?? []).length < PAGE) break;
    }
    out.push({ name: d.name, volume: d.volume_label, files });
  }
  return out;
}

/** Up to n paths spread over the list, enough to recognise a drive by its files. */
export function sample(files: { file_path: string }[], n = 30): string[] {
  const step = Math.max(1, Math.floor(files.length / n));
  return files.filter((_, i) => i % step === 0).slice(0, n).map((f) => f.file_path);
}

/** The top folders a drive's known files are in, e.g. ["Movies"]. [""] is the whole drive. */
export function scanFolders(files: { file_path: string }[]): string[] {
  if (!files.length || files.some((f) => !f.file_path.includes('/'))) return [''];
  return [...new Set(files.map((f) => f.file_path.slice(0, f.file_path.indexOf('/'))))];
}

/**
 * What to send. A file the server already has keeps the title, year and episode it was read as: the
 * Mac scanner reads names a little differently, and a different reading would match it again.
 */
export function toSend(listed: ListedFile[], known: KnownFile[]): { files: SentFile[]; added: number; gone: number } {
  const byPath = new Map(known.map((k) => [k.file_path, k]));
  let added = 0;
  const files = listed
    .filter((f) => byPath.has(f.path) || !isBonus(f.path))
    .map((f): SentFile => {
      const k = byPath.get(f.path);
      if (!k) added++;
      const read = k
        ? {
            title: k.parsed_title,
            year: k.parsed_year,
            kind: k.parsed_kind,
            season: k.season,
            episode: k.episode,
            tmdb_hint: k.tmdb_hint,
            imdb_hint: k.imdb_hint,
          }
        : parsePath(f.path);
      return { path: f.path, size: f.size, mtime: new Date(f.modified).toISOString(), ...read };
    });
  return { files, added, gone: known.length - (files.length - added) };
}

/** Which of our drives this is: by its files first, since labels like "USB drive" repeat, then its label. */
async function recognise(reader: DriveReader, drive: Drive, known: KnownDrive[]): Promise<KnownDrive | null> {
  for (const k of known) {
    if (!k.files.length) continue;
    const paths = sample(k.files);
    const hits = (await reader.find(drive.path, paths)).filter(Boolean).length;
    if (hits >= Math.max(1, paths.length * 0.2)) return k;
  }
  const label = drive.label.trim().toLowerCase();
  return known.find((k) => k.volume?.trim().toLowerCase() === label) ?? null;
}

async function call(client: SupabaseClient, body: Record<string, unknown>) {
  const { data, error } = await client.functions.invoke('drive-scan', { body, timeout: 160_000 });
  if (error) {
    if ((error as { context?: { status?: number } }).context?.status === 401) throw new ScanNotAllowedError();
    throw error;
  }
  return data;
}

/**
 * Scans every plugged-in drive we know, and with `newDrives` also ones we don't (only when the
 * person asks for a scan, so a borrowed USB stick doesn't end up in Home by itself).
 */
export async function scanDrives(
  client: SupabaseClient,
  reader: DriveReader,
  { newDrives, newId }: { newDrives: boolean; newId: () => string },
): Promise<ScanResult> {
  const plugged = await reader.drives();
  if (!plugged.length) return { kind: 'no-drive' };
  const known = await knownDrives(client);

  const total = { kind: 'done' as const, files: 0, added: 0, removed: 0, review: 0, partial: false, warning: null as string | null };
  let scanned = 0;
  let match = false;
  for (const drive of plugged) {
    const ours = await recognise(reader, drive, known);
    if (!ours && !newDrives) continue;
    scanned++;
    const { files: listed, unreadable } = await reader.list(
      drive.path,
      scanFolders(ours?.files ?? []),
      VIDEO_EXTENSIONS,
      SKIP_FOLDERS,
      MIN_SIZE,
    );
    const { files, added, gone } = toSend(listed, ours?.files ?? []);
    // A known drive with nothing on it is more likely half mounted than emptied.
    const partial = unreadable.length > 0 || (!listed.length && !!ours?.files.length);
    total.files += files.length;
    total.added += added;
    total.partial ||= partial;
    match ||= added > 0 || !!ours?.files.some((f) => f.match_status === 'pending');
    if (!added && (partial || !gone)) continue; // nothing new to tell the server

    const taken = known.some((k) => k.name === drive.label);
    const name = ours?.name ?? (taken ? `${drive.label} ${drive.path.slice(drive.path.lastIndexOf('/') + 1)}` : drive.label);
    const scanId = newId();
    for (let i = 0; i === 0 || i < files.length; i += CHUNK) {
      const r = await call(client, {
        mode: 'local_scan',
        drive: name,
        volume: ours?.volume ?? drive.label,
        scan_id: scanId,
        files: files.slice(i, i + CHUNK),
        // The last chunk drops files that weren't found, so never when part of the drive was unreadable.
        final: !partial && i + CHUNK >= files.length,
      });
      total.removed += r?.removed_files ?? 0;
      total.warning ??= r?.warning ?? null;
    }
  }
  if (!scanned) return { kind: 'no-drive' };

  // Each call matches for up to about 100 seconds; go on while it makes progress.
  for (let i = 0; match && i < 20; i++) {
    const r = await call(client, { mode: 'local_match', limit: 300 });
    total.review = r?.review_total ?? 0;
    if (!r?.still_pending || !((r.matched_files ?? 0) + (r.review_files ?? 0))) break;
  }
  return total;
}
