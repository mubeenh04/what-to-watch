export type TitleType = 'movie' | 'series';
export type Status = 'home' | 'explore' | 'watchlist' | 'history' | 'hidden' | 'removed';
export type Action =
  | 'watched'
  | 'hide'
  | 'unhide'
  | 'watchlist'
  | 'remove'
  | 'downloaded'
  | 'undo'
  /** Removed back to Explore (TV Removed page). */
  | 'restore'
  /** History back to Home (TV History page). */
  | 'unwatched';

/** Shape returned by the user_title query in api.ts. */
export type TitleRow = {
  title_id: number;
  status: Status;
  status_changed_at: string;
  watched_at: string | null;
  user_rating?: number | string | null;
  recommendation_reason?: string | null;
  title: {
    title_id: number;
    title_type: TitleType;
    name: string;
    release_year: number;
    end_year: number | null;
    synopsis: string;
    poster_url: string | null;
    imdb_rating: number | string | null;
    metacritic_score: number | null;
    letterboxd_url: string | null;
    tmdb_id?: number | null;
    release_status?: ReleaseStatus | null;
    next_release_type?: ReleaseType | null;
    next_release_date?: string | null;
    title_release?: { release_type: ReleaseType; release_date: string }[] | null;
    title_genre: { rank: number; genre: { name: string } | null }[] | null;
    title_cast: { billing_order: number; person: { name: string } | null }[] | null;
    title_availability:
      | {
          source_type: 'streaming' | 'local';
          watch_url: string | null;
          streaming_service: { name: string; logo_url: string | null; display_order: number } | null;
          local_drive: { name: string } | null;
        }[]
      | null;
  };
};

export type ReleaseStatus = 'upcoming' | 'premiered' | 'in_cinemas' | 'digital' | 'physical' | 'on_tv';
export type ReleaseType = 'premiere' | 'theatrical_limited' | 'theatrical' | 'digital' | 'physical' | 'tv';
/** Filter values: a release status, or 'unknown' for titles TMDB has no release dates for. */
export type ReleaseFilter = ReleaseStatus | 'unknown';

/** What a card says about release, e.g. "In cinemas only" with "Since 14 Nov · Digital on 3 Dec". */
export type ReleaseInfo = { status: ReleaseStatus; label: string; detail: string | null };

export type WhereToWatch =
  | { kind: 'streaming'; name: string; logoUrl: string | null; url: string | null }
  | { kind: 'local'; name: string };

/** What a card shows. Built from a TitleRow by toCard(). */
export type CardTitle = {
  id: number;
  type: TitleType;
  status: Status;
  name: string;
  year: number;
  endYear: number | null;
  synopsis: string;
  posterUrl: string | null;
  imdb: number | null;
  /** Metacritic Metascore, 0 to 100. */
  metacritic: number | null;
  genres: string[];
  cast: string[];
  where: WhereToWatch[];
  letterboxdUrl: string;
  /** The user's own rating in Letterboxd stars (0.5 to 5), or null. */
  rating: number | null;
  watchedAt: string | null;
  /** When it entered its current section, e.g. added to the Watchlist. */
  statusChangedAt: string | null;
  /** Why Explore suggests it, e.g. "Because you watched Dune". */
  reason: string | null;
  release: ReleaseInfo | null;
};

export type LocationFilter = 'all' | 'streaming' | 'local';

export type HomeFilters = {
  yearFrom: number | null;
  yearTo: number | null;
  genreIds: number[];
  location: LocationFilter;
  imdbMin: number;
  metacriticMin: number;
  releaseStatuses: ReleaseFilter[];
  /** Original languages (ISO 639-1, e.g. 'en'). Empty means all languages. */
  languages: string[];
};

export const emptyFilters: HomeFilters = {
  yearFrom: null,
  yearTo: null,
  genreIds: [],
  location: 'all',
  imdbMin: 0,
  metacriticMin: 0,
  releaseStatuses: [],
  languages: [],
};

/** What a list can be sorted by, from the sort chips under the tabs. */
export type SortKey = 'year' | 'imdb' | 'metacritic';
export type SortDir = 'desc' | 'asc';
/** null means the page's own order (Home: newest; Explore: best average; Watchlist: last added). */
export type TitleSort = { key: SortKey; dir: SortDir } | null;

/** Home and Explore start on English every time the app opens. */
export const DEFAULT_LANGUAGES = ['en'];

export type Language = { code: string; titles: number };

export type Genre = { genre_id: number; name: string };
