import assert from 'node:assert/strict';
import { test } from 'node:test';

import { barHeights, nearerThumb, snap, valueAt, yearBins } from '../src/lib/slider';

test('snap keeps values on the step and inside the range', () => {
  assert.equal(snap(6.74, 0, 9, 0.5), 6.5);
  assert.equal(snap(6.76, 0, 9, 0.5), 7);
  assert.equal(snap(-3, 0, 9, 0.5), 0);
  assert.equal(snap(12, 0, 100, 5), 10);
  assert.equal(snap(140, 0, 100, 5), 100);
  assert.equal(snap(1991.4, 1950, 2026, 1), 1991);
});

test('valueAt maps a finger position across the inset track', () => {
  assert.equal(valueAt(16, 332, 16, 0, 100, 5), 0);
  assert.equal(valueAt(316, 332, 16, 0, 100, 5), 100);
  assert.equal(valueAt(166, 332, 16, 0, 100, 5), 50);
  assert.equal(valueAt(0, 332, 16, 1950, 2026, 1), 1950);
  assert.equal(valueAt(999, 332, 16, 1950, 2026, 1), 2026);
});

test('nearerThumb picks the closer thumb, and splits ties by side', () => {
  assert.equal(nearerThumb(1960, 1990, 2026), 'lo');
  assert.equal(nearerThumb(2020, 1990, 2026), 'hi');
  assert.equal(nearerThumb(2026, 2026, 2026, 2026), 'lo');
  assert.equal(nearerThumb(2000, 2026, 2026), 'lo');
  assert.equal(nearerThumb(1950, 1950, 1950, 2026), 'hi');
  assert.equal(nearerThumb(2010, 2010, 2010, 2026), 'hi');
});

test('yearBins covers the whole range with at most maxBins bins', () => {
  const bins = yearBins(1900, 2026, 36);
  assert.ok(bins.length <= 36);
  assert.equal(bins[0].from, 1900);
  assert.equal(bins[bins.length - 1].to, 2026);
  for (let i = 1; i < bins.length; i++) assert.equal(bins[i].from, bins[i - 1].to + 1);
  assert.deepEqual(yearBins(2020, 2022, 36), [
    { from: 2020, to: 2020 },
    { from: 2021, to: 2021 },
    { from: 2022, to: 2022 },
  ]);
  assert.deepEqual(yearBins(2026, 2020), []);
});

test('barHeights scales to the tallest bar', () => {
  assert.deepEqual(barHeights([0, 25, 100]), [0, 0.5, 1]);
  assert.deepEqual(barHeights([0, 0]), [0, 0]);
});
