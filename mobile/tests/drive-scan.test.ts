import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { SupabaseClient } from '@supabase/supabase-js';

import { scanDrives, ScanNotAllowedError, scanFolders, type DriveReader } from '../src/lib/drive-scan';

const known = (path: string, extra = {}) => ({
  file_path: path, match_status: 'matched', parsed_title: 'As the Mac read it', parsed_year: null, parsed_kind: 'episode',
  season: 1, episode: 1, tmdb_hint: null, imdb_hint: null, ...extra,
});

type Body = { mode: string; drive: string; files: { path: string; title: string }[]; final: boolean };

function fakeClient(files: ReturnType<typeof known>[], reply: (b: Body) => unknown = () => ({ still_pending: 0 })) {
  const sent: Body[] = [];
  const client = {
    from: (table: string) => {
      if (table === 'local_drive')
        return { select: async () => ({ data: [{ drive_id: 1, name: 'My HDD', volume_label: 'Expansion' }], error: null }) };
      const q = { select: () => q, eq: () => q, order: () => q, range: async (a: number, b: number) => ({ data: files.slice(a, b + 1), error: null }) };
      return q;
    },
    functions: {
      invoke: async (_: string, { body }: { body: Body }) => {
        sent.push(body);
        const r = reply(body);
        return r instanceof Error ? { data: null, error: r } : { data: r, error: null };
      },
    },
  } as unknown as SupabaseClient;
  return { client, sent };
}

const reader = (paths: string[], label = 'Expansion', unreadable: string[] = []): DriveReader => ({
  drives: async () => [{ path: '/storage/1234-ABCD', label }],
  find: async (_, ps) => ps.map((p) => (paths.includes(p) ? p : null)),
  list: async () => ({ files: paths.map((path) => ({ path, size: 1e9, modified: 0 })), unreadable }),
});
const opts = { newDrives: false, newId: () => 'id' };

test('sends new files, and keeps how known files were read', async () => {
  const { client, sent } = fakeClient([known('Movies/a.mkv')]);
  const r = await scanDrives(client, reader(['Movies/a.mkv', 'Movies/Heat.1995.1080p.mkv']), opts);
  assert.equal(r.kind === 'done' && r.added, 1);
  assert.deepEqual(sent.map((s) => s.mode), ['local_scan', 'local_match']);
  assert.equal(sent[0].drive, 'My HDD');
  assert.equal(sent[0].final, true);
  assert.deepEqual(sent[0].files.map((f) => f.title), ['As the Mac read it', 'Heat']);
});

test('nothing changed: nothing is sent', async () => {
  const { client, sent } = fakeClient([known('Movies/a.mkv')]);
  await scanDrives(client, reader(['Movies/a.mkv']), opts);
  assert.equal(sent.length, 0);
});

test('a partly unreadable drive never removes files', async () => {
  const old = ['Movies/a.mkv', 'Movies/b.mkv'].map((p) => known(p));
  const some = fakeClient(old);
  await scanDrives(some.client, reader(['Movies/a.mkv', 'Movies/New.2020.mkv'], 'Expansion', ['Movies/x']), opts);
  assert.equal(some.sent[0].final, false);
  const none = fakeClient(old);
  await scanDrives(none.client, reader([], 'Expansion', ['Movies']), opts);
  assert.equal(none.sent.length, 0);
  const empty = fakeClient(old);
  await scanDrives(empty.client, reader([]), opts);
  assert.equal(empty.sent.length, 0);
});

test('a drive we have not seen is only scanned when asked', async () => {
  const strange = reader(['clip.mkv'], 'USB drive');
  const { client, sent } = fakeClient([known('Movies/a.mkv')]);
  assert.equal((await scanDrives(client, strange, opts)).kind, 'no-drive');
  assert.equal(sent.length, 0);
  await scanDrives(client, strange, { ...opts, newDrives: true });
  assert.equal(sent[0].drive, 'USB drive');
});

test('sends big drives in chunks, with only the last one final', async () => {
  const { client, sent } = fakeClient([known('Movies/0.mkv')]);
  await scanDrives(client, reader(Array.from({ length: 2300 }, (_, i) => `Movies/${i}.mkv`)), opts);
  assert.deepEqual(sent.filter((s) => s.mode === 'local_scan').map((s) => [s.files.length, s.final]), [[1000, false], [1000, false], [300, true]]);
});

test('an account that may not scan gets its own error', async () => {
  const denied = Object.assign(new Error('401'), { context: { status: 401 } });
  const { client } = fakeClient([known('Movies/a.mkv')], () => denied);
  await assert.rejects(scanDrives(client, reader(['Movies/a.mkv', 'Movies/b.mkv']), opts), ScanNotAllowedError);
});

test('scan folders', () => {
  assert.deepEqual(scanFolders([{ file_path: 'Movies/a/b.mkv' }, { file_path: 'Series/c.mkv' }]), ['Movies', 'Series']);
  assert.deepEqual(scanFolders([{ file_path: 'a.mkv' }]), ['']);
  assert.deepEqual(scanFolders([]), ['']);
});
