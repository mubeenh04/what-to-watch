/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sortCards } from '../src/lib/format';
import type { CardTitle } from '../src/lib/types';

const card = (name: string, year: number, imdb: number | null, metacritic: number | null) =>
  ({ id: name.length, name, year, imdb, metacritic }) as CardTitle;

const list = [
  card('Barbie', 2023, 6.8, 80),
  card('No Scores', 2025, null, null),
  card('Dune: Part Two', 2024, 8.5, 79),
  card('Red Notice', 2021, 6.3, 37),
];
const names = (cs: CardTitle[]) => cs.map((c) => c.name);

test('sorts by year, newest or oldest first', () => {
  assert.deepEqual(names(sortCards(list, { key: 'year', dir: 'desc' })), ['No Scores', 'Dune: Part Two', 'Barbie', 'Red Notice']);
  assert.deepEqual(names(sortCards(list, { key: 'year', dir: 'asc' })), ['Red Notice', 'Barbie', 'Dune: Part Two', 'No Scores']);
});

test('titles without the score go last in both directions', () => {
  assert.deepEqual(names(sortCards(list, { key: 'imdb', dir: 'desc' })), ['Dune: Part Two', 'Barbie', 'Red Notice', 'No Scores']);
  assert.deepEqual(names(sortCards(list, { key: 'imdb', dir: 'asc' })), ['Red Notice', 'Barbie', 'Dune: Part Two', 'No Scores']);
  assert.deepEqual(names(sortCards(list, { key: 'metacritic', dir: 'desc' })), ['Barbie', 'Dune: Part Two', 'Red Notice', 'No Scores']);
});

test('does not change the list it was given', () => {
  const before = names(list);
  sortCards(list, { key: 'imdb', dir: 'asc' });
  assert.deepEqual(names(list), before);
});
