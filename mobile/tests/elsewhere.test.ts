import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { SupabaseClient } from '@supabase/supabase-js';

import { searchEverywhere } from '../src/lib/api';
import {
  elsewhereFirst,
  elsewhereFor,
  filteredOutNote,
  matchTier,
  placeOf,
  type ElsewhereTitle,
} from '../src/lib/elsewhere';
import { emptyFilters } from '../src/lib/types';

const title = (o: Partial<ElsewhereTitle>): ElsewhereTitle => ({
  id: 1, section: 'home', type: 'movie', name: 'Air', year: 2023, endYear: null, posterUrl: null, imdb: 7.4,
  filteredOut: false, score: 1, ...o,
});

test('whole names beat starts, which beat words inside', () => {
  assert.equal(matchTier('Air', 'air'), 3);
  assert.equal(matchTier('The Shining', 'shining'), 3);
  assert.equal(matchTier('Amélie', 'amelie'), 3);
  assert.equal(matchTier('Airplane!', 'air'), 2);
  assert.equal(matchTier('Con Air', 'air'), 1);
  assert.equal(matchTier('Dune', 'dnue'), 0);
  assert.equal(matchTier('The', 'the'), 3);
});

test('closer matches elsewhere go on top, equal ones stay below', () => {
  assert.equal(elsewhereFirst([{ name: 'Air' }], [{ name: 'Con Air' }], 'air'), true);
  assert.equal(elsewhereFirst([{ name: 'Gladiator' }], [{ name: 'Gladiator' }], 'gladiator'), false);
  assert.equal(elsewhereFirst([{ name: 'Sicario' }], [{ name: 'Edge of Tomorrow' }], 'emily'), false);
});

test('leaves out what the list already shows, but not what its filters hide', () => {
  const all = [
    title({ id: 1 }),
    title({ id: 2, type: 'series' }),
    title({ id: 3, filteredOut: true }),
    title({ id: 4, section: 'history' }),
  ];
  assert.deepEqual(elsewhereFor(all, 'home', 'movie').map((t) => t.id), [2, 3, 4]);
  assert.deepEqual(elsewhereFor(all, 'history', null).map((t) => t.id), [1, 2, 3]);
});

test('history is a tab on the Watchlist page', () => {
  assert.deepEqual(placeOf({ section: 'history', type: 'movie' }), { page: 'watchlist', tab: 'history' });
  assert.deepEqual(placeOf({ section: 'explore', type: 'series' }), { page: 'explore', tab: 'series' });
});

test('names the filter when there is only one', () => {
  assert.equal(filteredOutNote({ ...emptyFilters, languages: ['en'] }), 'Hidden by your English filter');
  assert.equal(filteredOutNote({ ...emptyFilters, languages: ['en'], imdbMin: 7 }), 'Hidden by your filters');
});

const NAMES: Record<number, [string, string]> = {
  1: ['Con Air', 'home'], 2: ['Air', 'watchlist'], 3: ['Airplane!', 'history'], 4: ['Air Doll', 'explore'],
};

/** Answers searches and title lookups. Title 4 isn't in English. */
function fakeClient(everywhere: boolean) {
  const calls: string[] = [];
  const query = () => {
    let ids: number[] = [];
    let english = false;
    const q: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'gte', 'lte', 'or', 'order']) q[m] = () => q;
    q.in = (col: string, v: number[]) => {
      if (col === 'title_id') ids = v;
      return q;
    };
    q.gte = () => ((english = true), q);
    q.then = (ok: (v: unknown) => void) =>
      ok({
        error: null,
        data: ids
          .filter((id) => !english || id !== 4)
          .map((id) => ({
            title_id: id,
            title: { title_type: 'movie', name: NAMES[id][0], release_year: 2000, end_year: null, poster_url: null, imdb_rating: '7.4' },
          })),
      });
    return q;
  };
  const client = {
    from: query,
    rpc: async (name: string, args: { p_status?: string }) => {
      calls.push(name);
      const hits = Object.entries(NAMES).map(([id, [, status]]) => ({ title_id: Number(id), status, score: 1 }));
      if (name === 'search_my_titles') return { error: null, data: hits.filter((h) => h.status === args.p_status) };
      return everywhere ? { error: null, data: hits } : { data: null, error: { code: 'PGRST202', message: 'missing' } };
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}
// A year filter stands in for any filter: the language one waits for the catalogue check.
const filters = { home: emptyFilters, explore: { ...emptyFilters, yearFrom: 2010 }, watchlist: emptyFilters };

test('one search covers every section, closest first, and marks filtered titles', async () => {
  const { client, calls } = fakeClient(true);
  const found = await searchEverywhere(client, 'air', filters);
  assert.deepEqual(calls, ['search_my_titles_everywhere']);
  assert.deepEqual(found.map((t) => t.name), ['Air', 'Air Doll', 'Airplane!', 'Con Air']);
  assert.deepEqual(found.filter((t) => t.filteredOut).map((t) => t.name), ['Air Doll']);
  assert.equal(found[0].imdb, 7.4);
});

test('without the new database function, each section is searched instead', async () => {
  const { client, calls } = fakeClient(false);
  const found = await searchEverywhere(client, 'air', filters);
  assert.equal(calls.filter((c) => c === 'search_my_titles').length, 4);
  assert.deepEqual(found.map((t) => t.name), ['Air', 'Air Doll', 'Airplane!', 'Con Air']);
  // It doesn't ask for the missing function again.
  await searchEverywhere(client, 'air', filters);
  assert.equal(calls.filter((c) => c === 'search_my_titles_everywhere').length, 1);
});
