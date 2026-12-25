import assert from 'node:assert/strict';
import { test } from 'node:test';

import { netflixUrl } from '../src/lib/netflix';
import { afterPlaying, clock, upNext } from '../src/lib/progress';

const H = 3_600_000;
const after = (position: number | null, away: number, startedAt = 0, duration: number | null = H) =>
  afterPlaying({ position, duration }, startedAt, away, 5);

test('after VLC closes', () => {
  assert.deepEqual(after(H / 2, H / 2), { position: H / 2, duration: H, at: 5, done: false });
  assert.equal(after(H * 0.96, H)?.done, true);
  assert.equal(after(0, H)?.done, true); // ran to the end
  assert.equal(after(0, 5000), null); // backed straight out
  assert.equal(after(20_000, 20_000), null);
  assert.equal(after(null, H), null); // VLC said nothing
});

test('up next', () => {
  const p = (at: number, done: boolean) => ({ position: 0, duration: H, at, done });
  const eps = ['a', 'b', 'c'];
  assert.equal(upNext(eps, {}), 0);
  assert.equal(upNext(eps, { a: p(1, true) }), 1);
  assert.equal(upNext(eps, { a: p(1, true), b: p(2, false) }), 1);
  assert.equal(upNext(eps, { c: p(3, true) }), 2);
});

test('clock and Netflix addresses', () => {
  assert.equal(clock(3_725_000), '1:02:05');
  assert.equal(clock(65_000), '1:05');
  assert.equal(netflixUrl(80057281, 'x'), 'https://www.netflix.com/title/80057281');
  assert.equal(netflixUrl(null, 'Now & Then'), 'https://www.netflix.com/search?q=Now%20%26%20Then');
});
