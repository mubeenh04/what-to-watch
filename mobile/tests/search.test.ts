import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { SupabaseClient } from '@supabase/supabase-js';

import { searchTitleIds } from '../src/lib/api';

/** A client that only answers search_my_titles, and counts how often it's asked. */
function fakeClient(rows: { title_id: number; score: number }[]) {
  const calls: Record<string, unknown>[] = [];
  const client = {
    rpc: async (_name: string, args: Record<string, unknown>) => {
      calls.push(args);
      await new Promise((r) => setTimeout(r, 5));
      return { data: rows, error: null };
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

test('the list and its count share one Explore search', async () => {
  const { client, calls } = fakeClient([{ title_id: 1, score: 1 }]);
  const [a, b] = await Promise.all([
    searchTitleIds(client, 'dune', 'explore', 'movie'),
    searchTitleIds(client, 'dune', 'explore', 'movie'),
  ]);
  assert.deepEqual(a, [1]);
  assert.deepEqual(b, [1]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].p_status, 'explore');
});

test('different sections, tabs and words are searched separately', async () => {
  const { client, calls } = fakeClient([{ title_id: 1, score: 1 }]);
  await Promise.all([
    searchTitleIds(client, 'dune', 'explore', 'movie'),
    searchTitleIds(client, 'dune', 'explore', 'series'),
    searchTitleIds(client, 'dune', 'home', 'movie'),
    searchTitleIds(client, 'arrival', 'explore', 'movie'),
  ]);
  assert.equal(calls.length, 4);
});

test('a finished search runs again, so moved titles are picked up', async () => {
  const { client, calls } = fakeClient([{ title_id: 1, score: 1 }]);
  await searchTitleIds(client, 'dune', 'explore', 'movie');
  await searchTitleIds(client, 'dune', 'explore', 'movie');
  assert.equal(calls.length, 2);
});

test('weak matches are dropped when there are strong ones', async () => {
  const { client } = fakeClient([
    { title_id: 1, score: 1 },
    { title_id: 2, score: 0.5 },
    { title_id: 3, score: 0.3 },
  ]);
  assert.deepEqual(await searchTitleIds(client, 'dune', 'explore', 'movie'), [1, 2]);
});
