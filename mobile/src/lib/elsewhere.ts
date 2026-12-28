// The "Elsewhere" list under search results: matches that aren't in the list being looked at.
import { activeFilterCount, languageName } from './format';
import type { HomeFilters, Status, TitleType } from './types';

export type ElsewhereSection = Extract<Status, 'home' | 'explore' | 'watchlist' | 'history'>;
export type ElsewherePage = 'home' | 'explore' | 'watchlist';

export type ElsewhereTitle = {
  id: number;
  section: ElsewhereSection;
  type: TitleType;
  name: string;
  year: number;
  endYear: number | null;
  posterUrl: string | null;
  imdb: number | null;
  /** Its own page's filters leave it out. */
  filteredOut: boolean;
  /** From the database search, 0 to 1. */
  score: number;
};

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .replace(/^the\s+(?=\S)/, '');

/**
 * How closely a name matches what was typed: 3 the whole name, 2 its start, 1 somewhere in it,
 * 0 a typo or an actor. The database scores all of the first three the same.
 */
export function matchTier(name: string, query: string): 0 | 1 | 2 | 3 {
  const n = plain(name);
  const q = plain(query);
  if (!q) return 0;
  if (n === q) return 3;
  if (n.startsWith(q)) return 2;
  return n.includes(q) ? 1 : 0;
}

/** Every match except the ones the current list already shows. */
export const elsewhereFor = (all: ElsewhereTitle[], section: Status, type: TitleType | null) =>
  all.filter((t) => t.filteredOut || t.section !== section || (type !== null && t.type !== type));

/** Whether the matches elsewhere are closer than anything in the current list, so they go on top. */
export function elsewhereFirst(elsewhere: { name: string }[], here: { name: string }[], query: string): boolean {
  const best = (l: { name: string }[]) => l.reduce((m, t) => Math.max(m, matchTier(t.name, query)), -1);
  return best(elsewhere) > best(here);
}

/** The page and tab a title is on. Tab keys are the ones the pages use. */
export const placeOf = (t: Pick<ElsewhereTitle, 'section' | 'type'>): { page: ElsewherePage; tab: string } =>
  t.section === 'history' ? { page: 'watchlist', tab: 'history' } : { page: t.section, tab: t.type };

/** "Hidden by your English filter", or "filters" when it could be any of several. */
export function filteredOutNote(f: HomeFilters): string {
  if (activeFilterCount(f) === 1) {
    return f.languages.length ? `Hidden by your ${languageName(f.languages[0])} filter` : 'Hidden by your filter';
  }
  return 'Hidden by your filters';
}
