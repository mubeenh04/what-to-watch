// All reads and writes the app makes. Everything goes through PostgREST with the signed-in
// user's token, so row-level security limits it to the user's own rows.
import type { SupabaseClient, User } from '@supabase/supabase-js';

import { PAGE_SIZE } from './config';
import { matchTier, type ElsewhereSection, type ElsewhereTitle } from './elsewhere';
import { activeFilterCount, posterAtSize, sortCards, toCard, toScore } from './format';
import type { RatedMovie } from './letterboxd';
import { displayNameFor } from './oauth-redirect';
import type {
  Action,
  CardTitle,
  Genre,
  HomeFilters,
  Language,
  SortKey,
  Status,
  TitleRow,
  TitleSort,
  TitleType,
} from './types';

/** A section is a user_title status: Home, Explore, Watchlist, History, Hidden or Removed. */
export type Section = Status;

const BASE_TITLE_FIELDS = `title_id,title_type,name,release_year,end_year,synopsis,poster_url,imdb_rating,metacritic_score,letterboxd_url,tmdb_id,
  title_genre(rank,genre(name)),
  title_cast(billing_order,person(name)),
  title_availability(source_type,watch_url,streaming_service(name,logo_url,display_order),local_drive(name))`;

/**
 * Release status columns arrive with the release_status migration. Until the database has them
 * the app leaves them out of every query, so it works before and after that migration runs.
 */
let releaseEnabled = false;
export const isReleaseEnabled = () => releaseEnabled;
const RELEASE_FIELDS = `,release_status,next_release_type,next_release_date,title_release(release_type,release_date)`;
const titleFields = () => BASE_TITLE_FIELDS + (releaseEnabled ? RELEASE_FIELDS : '');

/**
 * title.avg_score (mean of IMDb and Metacritic/10, missing scores left out) and title.low_rated
 * (avg below 5.5) arrive with the avg_score migration. Until then Explore keeps its old order and
 * Home shows everything.
 */
let avgScoreEnabled = false;
/** Home hides titles whose average rating is below this. Titles with no score stay. */
export const HOME_MIN_AVG = 5.5;

/**
 * title.original_language arrives with the original_language migration. Until then the language
 * filter is hidden and ignored.
 */
let languageEnabled = false;
export const isLanguageEnabled = () => languageEnabled;

/** Extra embeds used only to filter Home by genre or location. */
function filterEmbeds(f: HomeFilters | undefined): string {
  if (!f) return '';
  let s = '';
  if (f.genreIds.length) s += ',gf:title_genre!inner(genre_id)';
  if (f.location === 'streaming') s += ',sf:title_availability!inner(source_type)';
  if (f.location === 'local') s += ',lf:title_availability(source_type),sf:title_availability(source_type)';
  return s;
}

// Loose builder type: the query builder's generics get in the way of reuse here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Q = any;

function applyFilters(q: Q, f: HomeFilters | undefined): Q {
  if (!f) return q;
  if (f.yearFrom !== null) q = q.gte('title.release_year', f.yearFrom);
  if (f.yearTo !== null) q = q.lte('title.release_year', f.yearTo);
  if (f.imdbMin > 0) q = q.gte('title.imdb_rating', f.imdbMin);
  if (f.metacriticMin > 0) q = q.gte('title.metacritic_score', f.metacriticMin);
  if (f.genreIds.length) q = q.in('title.gf.genre_id', f.genreIds);
  if (languageEnabled && f.languages.length) q = q.in('title.original_language', f.languages);
  if (releaseEnabled && f.releaseStatuses.length) {
    const known = f.releaseStatuses.filter((s) => s !== 'unknown');
    const parts = [];
    if (known.length) parts.push(`release_status.in.(${known.join(',')})`);
    if (f.releaseStatuses.includes('unknown')) parts.push('release_status.is.null');
    q = q.or(parts.join(','), { referencedTable: 'title' });
  }
  if (f.location === 'streaming') q = q.eq('title.sf.source_type', 'streaming');
  if (f.location === 'local') {
    // On a drive, or marked downloaded (Home with no streaming row).
    q = q
      .eq('title.lf.source_type', 'local')
      .eq('title.sf.source_type', 'streaming')
      .or('lf.not.is.null,sf.is.null', { referencedTable: 'title' });
  }
  return q;
}

function sectionQuery(
  client: SupabaseClient,
  section: Section,
  type: TitleType | null,
  filters: HomeFilters | undefined,
  select: 'rows' | 'brief' | 'ids' | 'count',
  titleIds?: number[],
): Q {
  const f = filters;
  const fields =
    select === 'rows'
      ? `title_id,status,status_changed_at,watched_at,user_rating,recommendation_reason,title!inner(${titleFields()}${filterEmbeds(f)})`
      : select === 'brief'
        ? `title_id,title!inner(title_type,name,release_year,end_year,poster_url,imdb_rating${filterEmbeds(f)})`
        : select === 'ids'
          ? // Only what ordering and filtering need: no genre, cast or availability lists.
            `title_id,title!inner(title_type,release_year,imdb_rating,metacritic_score${avgScoreEnabled ? ',avg_score' : ''}${filterEmbeds(f)})`
          : `title_id,title!inner(title_type${filterEmbeds(f)})`;
  let q: Q = client
    .from('user_title')
    .select(fields, select === 'count' ? { count: 'exact', head: true } : undefined)
    .eq('status', section);
  if (type) q = q.eq('title.title_type', type);
  // Home leaves out weak titles (average below HOME_MIN_AVG), in lists, counts and search alike.
  if (section === 'home' && avgScoreEnabled) q = q.eq('title.low_rated', false);
  if (titleIds) q = q.in('title_id', titleIds.length ? titleIds : [-1]);
  return applyFilters(q, f);
}

const SORT_COLUMN: Record<SortKey, string> = {
  year: 'title(release_year)',
  imdb: 'title(imdb_rating)',
  metacritic: 'title(metacritic_score)',
};

function orderFor(q: Q, section: Section, sort?: TitleSort): Q {
  if (sort) {
    // Chosen sort from the chips. Titles without that score go last either way.
    const ascending = sort.dir === 'asc';
    q = q.order(SORT_COLUMN[sort.key], { ascending, nullsFirst: false });
    if (sort.key !== 'year') q = q.order('title(release_year)', { ascending: false });
    return q.order('title_id');
  }
  switch (section) {
    case 'history':
      return q.order('watched_at', { ascending: false, nullsFirst: false }).order('title_id');
    case 'watchlist':
    case 'hidden':
    case 'removed':
      return q.order('status_changed_at', { ascending: false }).order('title_id');
    case 'explore':
      // Best rated first; titles with no score at all go last.
      if (avgScoreEnabled) {
        return q
          .order('title(avg_score)', { ascending: false, nullsFirst: false })
          .order('title(release_year)', { ascending: false })
          .order('title_id');
      }
      return q
        .order('recommended_at', { ascending: false, nullsFirst: false })
        .order('title(release_year)', { ascending: false })
        .order('title_id');
    default:
      return q.order('title(release_year)', { ascending: false }).order('title_id');
  }
}

/**
 * Most matches one search returns; search_my_titles allows no more than 200. Filters apply after
 * this cut, so it's as high as it goes: Explore is large and opens filtered to English.
 */
export const SEARCH_LIMIT = 200;

/** Searches still running, so callers that ask for the same one at the same time share it. */
const runningSearches = new WeakMap<SupabaseClient, Map<string, Promise<number[]>>>();

/**
 * Fuzzy search through the database function search_my_titles (typos and partial words match).
 * Returns title ids, best match first. Falls back to a plain "name contains" match if the
 * function isn't available.
 *
 * Each pause in typing asks twice per tab, once for the list and once for its count, so searches
 * in flight are shared. Finished ones aren't kept: titles move between sections.
 */
export function searchTitleIds(
  client: SupabaseClient,
  query: string,
  section: Section,
  type: TitleType | null,
): Promise<number[]> {
  let running = runningSearches.get(client);
  if (!running) runningSearches.set(client, (running = new Map()));
  const searches = running;
  const key = JSON.stringify([query, section, type]);
  const existing = searches.get(key);
  if (existing) return existing;
  const search = runSearch(client, query, section, type).finally(() => searches.delete(key));
  searches.set(key, search);
  return search;
}

async function runSearch(
  client: SupabaseClient,
  query: string,
  section: Section,
  type: TitleType | null,
): Promise<number[]> {
  const { data, error } = await client.rpc('search_my_titles', {
    p_query: query,
    p_status: section,
    p_type: type,
    p_limit: SEARCH_LIMIT,
  });
  if (!error) {
    const rows = (data ?? []) as { title_id: number; score: number }[];
    // Drop the long tail of weak matches when there are strong ones.
    const best = rows[0]?.score ?? 0;
    return rows.filter((r) => r.score >= best * 0.5).map((r) => r.title_id);
  }
  // Function missing or failing: fall back to a plain substring match so search still works.
  console.warn('search_my_titles failed, using a simple match instead:', error.message);

  let q: Q = client
    .from('user_title')
    .select('title_id,title!inner(title_type,name)')
    .eq('status', section)
    .ilike('title.name', `%${query.replace(/[%_,()]/g, ' ').trim()}%`)
    .limit(SEARCH_LIMIT);
  if (type) q = q.eq('title.title_type', type);
  const res = await q;
  if (res.error) throw res.error;
  return ((res.data ?? []) as { title_id: number }[]).map((r) => r.title_id);
}

export type ListOpts = {
  section: Section;
  type: TitleType | null;
  filters?: HomeFilters;
  search?: string;
  /** Chosen sort; leave out for the section's own order. */
  sort?: TitleSort;
  offset?: number;
  limit?: number;
};

export async function listTitles(
  client: SupabaseClient,
  opts: ListOpts,
): Promise<{ items: CardTitle[]; hasMore: boolean }> {
  const search = opts.search?.trim();
  if (search) {
    // Search results come back in one go, best match first.
    if (opts.offset) return { items: [], hasMore: false };
    const ids = await searchTitleIds(client, search, opts.section, opts.type);
    if (!ids.length) return { items: [], hasMore: false };
    const { data, error } = await sectionQuery(client, opts.section, opts.type, opts.filters, 'rows', ids);
    if (error) throw error;
    const rank = new Map(ids.map((id, i) => [id, i]));
    const rows = ((data ?? []) as TitleRow[]).sort((a, b) => rank.get(a.title_id)! - rank.get(b.title_id)!);
    const items = rows.map(toCard);
    // Best match first, unless a sort is chosen: then sort the matches (stable, so ties keep match order).
    return { items: opts.sort ? sortCards(items, opts.sort) : items, hasMore: false };
  }
  const offset = opts.offset ?? 0;
  const limit = opts.limit ?? PAGE_SIZE;
  // Two steps. Sorting by a title column (release year) in the same request as the genre, cast
  // and availability embeds makes PostgREST build those embeds for every title in the section
  // before it can sort and keep one page: about 10 seconds for Explore's ~25k titles. So first
  // pick the page's ids with a slim query, then load the full cards for just those ids.
  const idQuery = orderFor(sectionQuery(client, opts.section, opts.type, opts.filters, 'ids'), opts.section, opts.sort);
  const { data: idRows, error: idErr } = await idQuery.range(offset, offset + limit - 1);
  if (idErr) throw idErr;
  const ids = ((idRows ?? []) as { title_id: number }[]).map((r) => r.title_id);
  const hasMore = ids.length === limit;
  if (!ids.length) return { items: [], hasMore };
  // Filters already picked these ids, so the second request only needs the type and ids.
  const { data, error } = await sectionQuery(client, opts.section, opts.type, undefined, 'rows', ids);
  if (error) throw error;
  const rank = new Map(ids.map((id, i) => [id, i]));
  const rows = ((data ?? []) as TitleRow[]).sort((a, b) => rank.get(a.title_id)! - rank.get(b.title_id)!);
  return { items: rows.map(toCard), hasMore };
}

export async function countTitles(
  client: SupabaseClient,
  section: Section,
  type: TitleType | null,
  filters?: HomeFilters,
  search?: string,
): Promise<number> {
  let ids: number[] | undefined;
  if (search?.trim()) {
    ids = await searchTitleIds(client, search.trim(), section, type);
    if (!ids.length) return 0;
  }
  const { count, error } = await sectionQuery(client, section, type, filters, 'count', ids);
  if (error) throw error;
  return count ?? 0;
}

export class StaleMoveError extends Error {
  constructor() {
    super('This title has already moved to another section.');
  }
}

/**
 * Moves one title to another section. The update only applies while the title is still in
 * `from`, so a title can never be moved out of a section it has already left. A `rating` is saved
 * in the same update (null clears it); leave it out to keep whatever rating the title has.
 */
export async function moveTitle(
  client: SupabaseClient,
  userId: string,
  titleId: number,
  from: Status,
  to: Status,
  action: Action,
  rating?: number | null,
): Promise<void> {
  const now = new Date().toISOString();
  const patch: Record<string, unknown> = { status: to, status_changed_at: now };
  if (to === 'history') patch.watched_at = now;
  else if (from === 'history') patch.watched_at = null;
  if (rating !== undefined) patch.user_rating = rating;

  const { data, error } = await client
    .from('user_title')
    .update(patch)
    .eq('user_id', userId)
    .eq('title_id', titleId)
    .eq('status', from)
    .select('title_id');
  if (error) throw error;
  if (!data?.length) throw new StaleMoveError();

  const { error: evErr } = await client
    .from('title_status_event')
    .insert({ user_id: userId, title_id: titleId, from_status: from, to_status: to, action });
  // The move itself succeeded; a missing audit row is not worth failing the action over.
  if (evErr) console.warn('title_status_event insert failed', evErr.message);
}

/** Puts every hidden title back on Home. Returns how many moved. */
export async function unhideAll(client: SupabaseClient, userId: string): Promise<number> {
  const { data, error } = await client
    .from('user_title')
    .update({ status: 'home', status_changed_at: new Date().toISOString() })
    .eq('user_id', userId)
    .eq('status', 'hidden')
    .select('title_id');
  if (error) throw error;
  const ids = (data ?? []).map((r: { title_id: number }) => r.title_id);
  if (ids.length) {
    const { error: evErr } = await client
      .from('title_status_event')
      .insert(
        ids.map((title_id) => ({
          user_id: userId,
          title_id,
          from_status: 'hidden',
          to_status: 'home',
          action: 'unhide',
        })),
      );
    if (evErr) console.warn('title_status_event insert failed', evErr.message);
  }
  return ids.length;
}

export async function hiddenCount(client: SupabaseClient): Promise<number> {
  const { count, error } = await client
    .from('user_title')
    .select('title_id', { count: 'exact', head: true })
    .eq('status', 'hidden');
  if (error) throw error;
  return count ?? 0;
}

export async function listGenres(client: SupabaseClient): Promise<Genre[]> {
  const { data, error } = await client.from('genre').select('genre_id,name').order('name');
  if (error) throw error;
  return (data ?? []) as Genre[];
}

/** Languages in the catalogue, most titles first. Empty if the database doesn't have them yet. */
export async function listLanguages(client: SupabaseClient): Promise<Language[]> {
  if (!languageEnabled) return [];
  const { data, error } = await client.rpc('title_languages');
  if (error) {
    console.warn('title_languages failed:', error.message);
    return [];
  }
  return ((data ?? []) as { original_language: string; titles: number }[]).map((r) => ({
    code: r.original_language,
    titles: Number(r.titles),
  }));
}

export type CatalogueInfo = {
  minYear: number;
  maxYear: number;
  hasImdb: boolean;
  hasMetacritic: boolean;
  hasReleaseStatus: boolean;
  hasLanguage: boolean;
};

/** Year range and whether any scores exist yet (they are empty until a score source is added). */
export async function catalogueInfo(client: SupabaseClient): Promise<CatalogueInfo> {
  const [lo, hi, imdb, meta, rel, avg, lang] = await Promise.all([
    client.from('title').select('release_year').order('release_year').limit(1),
    client.from('title').select('release_year').order('release_year', { ascending: false }).limit(1),
    client.from('title').select('title_id').not('imdb_rating', 'is', null).limit(1),
    client.from('title').select('title_id').not('metacritic_score', 'is', null).limit(1),
    // Fails until the release_status migration has run.
    client.from('title').select('release_status').limit(1),
    // Fails until the avg_score migration has run.
    client.from('title').select('avg_score,low_rated').limit(1),
    // Fails until the original_language migration has run.
    client.from('title').select('original_language').limit(1),
  ]);
  languageEnabled = !lang.error;
  releaseEnabled = !rel.error;
  avgScoreEnabled = !avg.error;
  for (const r of [lo, hi, imdb, meta]) if (r.error) throw r.error;
  const thisYear = new Date().getFullYear();
  return {
    minYear: lo.data?.[0]?.release_year ?? 1900,
    maxYear: hi.data?.[0]?.release_year ?? thisYear,
    hasImdb: !!imdb.data?.length,
    hasMetacritic: !!meta.data?.length,
    hasReleaseStatus: releaseEnabled,
    hasLanguage: languageEnabled,
  };
}

export type Profile = { user_id: string; display_name: string; region_code: string };

/**
 * The first sign-in creates the profile. A database trigger then places every synced title in
 * Home (on Netflix ZA or a drive) or Explore (everything else).
 */
export async function ensureProfile(client: SupabaseClient, user: User): Promise<Profile> {
  const { data, error } = await client
    .from('app_user')
    .select('user_id,display_name,region_code')
    .eq('user_id', user.id)
    .maybeSingle();
  if (error) throw error;
  if (data) return data as Profile;

  const displayName = displayNameFor(user);
  const { data: created, error: insErr } = await client
    .from('app_user')
    .insert({ user_id: user.id, display_name: displayName, region_code: 'ZA' })
    .select('user_id,display_name,region_code')
    .single();
  if (insErr) {
    // Someone else (another device) created it in the meantime.
    if (insErr.code === '23505') return ensureProfile(client, user);
    throw insErr;
  }
  return created as Profile;
}

/** Saves (or clears, with null) the user's rating for a title, in Letterboxd stars. */
export async function setRating(
  client: SupabaseClient,
  userId: string,
  titleId: number,
  rating: number | null,
): Promise<void> {
  const { data, error } = await client
    .from('user_title')
    .update({ user_rating: rating })
    .eq('user_id', userId)
    .eq('title_id', titleId)
    .select('title_id');
  if (error) throw error;
  if (!data?.length) throw new Error('That title is no longer in your list.');
}

/** Every rated movie in History, as rows ready for the Letterboxd CSV. */
export async function listRatedMovies(client: SupabaseClient): Promise<RatedMovie[]> {
  const out: RatedMovie[] = [];
  const size = 500;
  for (let from = 0; ; from += size) {
    const { data, error } = await client
      .from('user_title')
      .select('user_rating,title!inner(title_type,name,release_year,tmdb_id,imdb_id)')
      .eq('status', 'history')
      .eq('title.title_type', 'movie')
      .not('user_rating', 'is', null)
      .order('title_id')
      .range(from, from + size - 1);
    if (error) throw error;
    // PostgREST types an embedded to-one relation loosely, so read it as unknown.
    const rows = (data ?? []) as unknown as {
      user_rating: number | string;
      title: { name: string; release_year: number; tmdb_id: number | null; imdb_id: string | null };
    }[];
    for (const r of rows) {
      out.push({
        name: r.title.name,
        year: r.title.release_year,
        tmdbId: r.title.tmdb_id,
        imdbId: r.title.imdb_id,
        rating: Number(r.user_rating),
      });
    }
    if (rows.length < size) break;
  }
  return out;
}

/**
 * How many titles in a section fall in each year bin, with every other filter applied (the
 * year filter itself is ignored). Feeds the bars above the year slider. One count request per
 * bin, a few at a time.
 */
export async function yearHistogram(
  client: SupabaseClient,
  section: Section,
  type: TitleType | null,
  filters: HomeFilters,
  bins: { from: number; to: number }[],
  search?: string,
): Promise<number[]> {
  let ids: number[] | undefined;
  if (search?.trim()) {
    ids = await searchTitleIds(client, search.trim(), section, type);
    if (!ids.length) return bins.map(() => 0);
  }
  const counts: number[] = new Array(bins.length).fill(0);
  const BATCH = 8;
  for (let i = 0; i < bins.length; i += BATCH) {
    await Promise.all(
      bins.slice(i, i + BATCH).map(async (b, j) => {
        const f = { ...filters, yearFrom: b.from, yearTo: b.to };
        const { count, error } = await sectionQuery(client, section, type, f, 'count', ids);
        if (error) throw error;
        counts[i + j] = count ?? 0;
      }),
    );
  }
  return counts;
}

type EverywhereHit = { title_id: number; status: ElsewhereSection; score: number };
type BriefRow = {
  title_id: number;
  title: {
    title_type: TitleType;
    name: string;
    release_year: number;
    end_year: number | null;
    poster_url: string | null;
    imdb_rating: number | string | null;
  };
};

const ELSEWHERE_SECTIONS: ElsewhereSection[] = ['home', 'watchlist', 'explore', 'history'];
/** Best matches looked at in each section. */
const EVERYWHERE_LIMIT = 30;

/**
 * search_my_titles_everywhere arrives with the search_everywhere migration. Until then each
 * section is searched on its own, which finds the same titles but takes longer.
 */
let everywhereMissing = false;

async function everywhereHits(client: SupabaseClient, query: string): Promise<EverywhereHit[]> {
  if (!everywhereMissing) {
    const { data, error } = await client.rpc('search_my_titles_everywhere', {
      p_query: query,
      p_limit: EVERYWHERE_LIMIT,
    });
    if (!error) return (data ?? []) as EverywhereHit[];
    // PGRST202: no such function. Anything else is a real failure.
    if (error.code !== 'PGRST202') throw error;
    everywhereMissing = true;
  }
  const perSection = await Promise.all(
    ELSEWHERE_SECTIONS.map(async (status) => {
      const { data, error } = await client.rpc('search_my_titles', {
        p_query: query,
        p_status: status,
        p_type: null,
        p_limit: EVERYWHERE_LIMIT * 2,
      });
      if (error) throw error;
      return ((data ?? []) as { title_id: number; score: number }[]).map((r) => ({ ...r, status }));
    }),
  );
  return perSection.flat();
}

/**
 * Searches Home, Watchlist, Explore and History at once, best match first. Titles that a
 * section's filters leave out are included and marked, so a title never looks missing.
 * Hidden, removed and (in Home) low rated titles are left out.
 */
export async function searchEverywhere(
  client: SupabaseClient,
  query: string,
  filters: Record<'home' | 'explore' | 'watchlist', HomeFilters>,
): Promise<ElsewhereTitle[]> {
  const all = await everywhereHits(client, query);
  // Drop the long tail of weak matches when there are strong ones, as the lists do.
  const best = all.reduce((m, h) => Math.max(m, h.score), 0);
  const hits = all.filter((h) => h.score >= best * 0.5);

  const perSection = await Promise.all(
    ELSEWHERE_SECTIONS.map(async (section) => {
      const scores = new Map(hits.filter((h) => h.status === section).map((h) => [h.title_id, h.score]));
      if (!scores.size) return [];
      const ids = [...scores.keys()];
      const f = section === 'history' ? undefined : filters[section];
      const [rows, shown] = await Promise.all([
        sectionQuery(client, section, null, undefined, 'brief', ids),
        f && activeFilterCount(f) ? sectionQuery(client, section, null, f, 'ids', ids) : null,
      ]);
      if (rows.error) throw rows.error;
      if (shown?.error) throw shown.error;
      const shownIds = shown && new Set((shown.data as { title_id: number }[]).map((r) => r.title_id));
      return (rows.data as BriefRow[]).map(({ title_id, title: t }) => ({
        id: title_id,
        section,
        type: t.title_type,
        name: t.name,
        year: t.release_year,
        endYear: t.end_year,
        posterUrl: posterAtSize(t.poster_url, 'w185'),
        imdb: toScore(t.imdb_rating),
        filteredOut: !!shownIds && !shownIds.has(title_id),
        score: scores.get(title_id)!,
      }));
    }),
  );
  return perSection
    .flat()
    .sort(
      (a, b) =>
        matchTier(b.name, query) - matchTier(a.name, query) || b.score - a.score || a.name.length - b.name.length,
    );
}
