import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { SupabaseClient } from '@supabase/supabase-js';

import { whereToStream } from '../src/lib/where-to-watch';

type Reply = { data: unknown; error: unknown };

/** A client that answers where-to-watch with each reply in turn. */
function fakeClient(...replies: Reply[]) {
  const calls: unknown[] = [];
  const client = {
    functions: {
      invoke: async (name: string, options: { body: unknown }) => {
        calls.push([name, options.body]);
        return replies[calls.length - 1];
      },
    },
  } as unknown as SupabaseClient;
  return { client, calls };
}

const prime = { id: 119, name: 'Prime Video', logo: null };

test('asks for the title once, then reuses the answer', async () => {
  const { client, calls } = fakeClient({ data: { services: [prime] }, error: null });
  assert.deepEqual(await whereToStream(client, 1), [prime]);
  assert.deepEqual(await whereToStream(client, 1), [prime]);
  assert.deepEqual(calls, [['where-to-watch', { title_id: 1 }]]);
});

test('asks again once the answer is old', async () => {
  const { client, calls } = fakeClient(
    { data: { services: [] }, error: null },
    { data: { services: [prime] }, error: null },
  );
  assert.deepEqual(await whereToStream(client, 2, () => 0), []);
  assert.deepEqual(await whereToStream(client, 2, () => 7 * 60 * 60 * 1000), [prime]);
  assert.equal(calls.length, 2);
});

test('no service is an answer, not a failure', async () => {
  const { client } = fakeClient({ data: { services: [] }, error: null });
  assert.deepEqual(await whereToStream(client, 3), []);
});

test('a failure is thrown and not remembered, so Try again works', async () => {
  const { client } = fakeClient(
    { data: null, error: new Error('offline') },
    { data: { services: [prime] }, error: null },
  );
  await assert.rejects(whereToStream(client, 4), /offline/);
  assert.deepEqual(await whereToStream(client, 4), [prime]);
});

test('an unexpected answer counts as a failure', async () => {
  const { client } = fakeClient({ data: {}, error: null });
  await assert.rejects(whereToStream(client, 5));
});
