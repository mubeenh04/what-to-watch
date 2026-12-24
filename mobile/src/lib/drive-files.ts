// The files on the hard drive that belong to a title (table local_file, filled by the scanners).
import type { SupabaseClient } from '@supabase/supabase-js';

import { episodeName } from './drive-names';

export type DriveFile = { path: string; season: number | null; episode: number | null; size: number | null };

export async function driveFiles(client: SupabaseClient, titleId: number): Promise<DriveFile[]> {
  const { data, error } = await client
    .from('local_file')
    .select('file_path,season,episode,file_size')
    .eq('title_id', titleId)
    .eq('match_status', 'matched')
    .limit(1000);
  if (error) throw error;
  return (data ?? [])
    .map((r) => ({ path: r.file_path, season: r.season, episode: r.episode, size: r.file_size }))
    .sort(
      (a, b) =>
        (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0) || a.path.localeCompare(b.path),
    );
}

/** "S1 E3 · The Order" for an episode, the file's name for a film with several files. */
export function fileLabel(f: DriveFile): string {
  if (f.episode === null) return f.path.slice(f.path.lastIndexOf('/') + 1).replace(/\.[^.]+$/, '');
  const name = episodeName(f.path);
  return `${f.season === null ? '' : `S${f.season} `}E${f.episode}${name ? ` · ${name}` : ''}`;
}
