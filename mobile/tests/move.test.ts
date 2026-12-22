import assert from 'node:assert/strict';
import { test } from 'node:test';

import { moveTitle } from '../src/lib/api';

/** A stand-in Supabase client that records what each table is asked to save. */
function fakeClient() {
  const saved: { table: string; values: Record<string, unknown> }[] = [];
  const client = {
    from: (table: string) => ({
      update: (values: Record<string, unknown>) => {
        saved.push({ table, values });
        const q = { eq: () => q, select: async () => ({ data: [{ title_id: 7 }], error: null }) };
        return q;
      },
      insert: async (values: Record<string, unknown>) => {
        saved.push({ table, values });
        return { error: null };
      },
    }),
  };
  return { client: client as never, saved };
}

test('Watched with a rating saves both in one update', async () => {
  const { client, saved } = fakeClient();
  await moveTitle(client, 'u', 7, 'home', 'history', 'watched', 3.5);
  const update = saved.filter((s) => s.table === 'user_title');
  assert.equal(update.length, 1);
  assert.equal(update[0].values.status, 'history');
  assert.equal(update[0].values.user_rating, 3.5);
  assert.ok(update[0].values.watched_at);
});

test('skipping the rating leaves any rating alone', async () => {
  const { client, saved } = fakeClient();
  await moveTitle(client, 'u', 7, 'home', 'history', 'watched');
  assert.equal(saved[0].values.status, 'history');
  assert.ok(!('user_rating' in saved[0].values));
});

test('undoing a rated move clears the rating and the watched date', async () => {
  const { client, saved } = fakeClient();
  await moveTitle(client, 'u', 7, 'history', 'home', 'undo', null);
  assert.deepEqual([saved[0].values.status, saved[0].values.user_rating, saved[0].values.watched_at], ['home', null, null]);
});
