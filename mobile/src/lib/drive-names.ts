// Reads title, year, season and episode from a video's path on the drive, for scans from the TV.
// The Mac scanner (scripts/local-drive/scan.py) uses guessit for the same job. This covers the
// usual naming styles; a name it reads wrongly ends up on the review list, because the server only
// accepts exact TMDB title matches.

export const VIDEO_EXTENSIONS = [
  'mkv', 'mp4', 'm4v', 'avi', 'mov', 'wmv', 'mpg', 'mpeg', 'ts', 'm2ts', 'webm', 'flv', 'divx', 'vob', 'ogm', '3gp',
];
export const MIN_SIZE = 50 * 1024 * 1024;

// The same bonus-material and system folders the Mac scanner skips.
export const SKIP_FOLDERS = [
  'sample', 'samples', 'extras', 'extra', 'featurettes', 'featurette', 'behind the scenes', 'deleted scenes',
  'interviews', 'interview', 'trailers', 'trailer', 'shorts', 'scenes', 'other', 'bonus', 'bonus features',
  'special features', 'making of', '$recycle.bin', 'system volume information', '@eadir', '#recycle',
];
const SKIP_NAME =
  /(^|[\s._\-[(])(sample|trailer|teaser|featurette|behindthescenes|deleted[\s._-]?scenes?|interview|making[\s._-]?of|extras?|bonus|short)([\s._\-\])]|$)/i;

const TMDB_HINT = /[[{(]tmdb(?:id)?[-=\s:]?(\d+)[\]})]/i;
const IMDB_HINT = /\b(tt\d{7,10})\b/;

const QUALITY =
  /(?<![a-z0-9])(480p|576p|720p|1080[pi]|2160p|4k|uhd|hdr(10)?\+?|blu-?ray|b[dr]rip|web-?(dl|rip)|web(?=[ .-]?([hx]\.?26|hevc))|hdtv|dvd-?rip|remux|[hx][ .]?26[45]|hevc|xvid|divx|repack|proper|unrated|remastered)(?![a-z0-9])/i;
const YEAR = /(?<![a-z0-9])(19\d\d|20\d\d)(?![a-z0-9])/gi;
const YEAR_RANGE = /(19|20)\d\d\s*-\s*(19|20)\d\d/;

const EPISODE = [
  /(?<![a-z0-9])s(\d{1,4})[ ._-]*e(\d{1,4})(?!\d)/i,
  /(?<![a-z0-9])season[ ._-]*(\d{1,2})[ ._-]*episode[ ._-]*(\d{1,4})(?!\d)/i,
  /(?<![a-z0-9])(\d{1,2})x(\d{2,3})(?![a-z0-9])/i,
];
const SEASON_FOLDER = /(?<![a-z0-9])(?:season[ ._-]*|s)(\d{1,4})(?!\d)/i;
const EPISODE_ONLY = /^(?:(?:episode|ep|e)[ ._-]*)?(\d{1,3})(?![a-z0-9])/i;

export type ParsedName = {
  title: string | null;
  year: number | null;
  kind: 'movie' | 'episode';
  season: number | null;
  episode: number | null;
  tmdb_hint: number | null;
  imdb_hint: string | null;
};

const baseName = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const stem = (path: string) => baseName(path).replace(/\.[a-z0-9]{2,5}$/i, '');

export const isBonus = (path: string) => SKIP_NAME.test(stem(path));

/** Dots and underscores are spaces in "The.Bear.S04E03" but not in "DTF St. Louis (2026)". */
function spaced(s: string): string {
  return s.includes(' ') ? s.replace(/_/g, ' ') : s.replace(/[._]/g, ' ');
}

function tidy(s: string): string | null {
  const out = spaced(s)
    .replace(/꞉/g, ':') // the look-alike colon used because real ones aren't allowed in file names
    .replace(/\[[^\]]*\]|\((us|uk|au|nz)\)/gi, ' ')
    .replace(/[([{]\s*[)\]}]?/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–:,]+|[\s\-–:,]+$/g, '');
  return out || null;
}

/** Splits "Blade Runner 2049 2017 1080p" into title and year. A year can also be the title ("1917"). */
function titleAndYear(s: string, thisYear: number): { title: string | null; year: number | null } {
  const q = s.search(QUALITY);
  const head = q > 0 ? s.slice(0, q) : s;
  if (YEAR_RANGE.test(head)) return { title: tidy(head.slice(0, head.search(YEAR_RANGE))), year: null };
  const years = [...head.matchAll(YEAR)].filter((m) => m.index > 0 && Number(m[1]) <= thisYear + 1);
  const pick = years.find((m) => head[m.index - 1] === '(') ?? years[years.length - 1];
  if (!pick) return { title: tidy(head), year: null };
  // "Pressure.2026.2026": the same year twice is a typo, not part of the title.
  const first = years.find((m) => m[1] === pick[1]) ?? pick;
  return { title: tidy(head.slice(0, first.index)), year: Number(pick[1]) };
}

const loose = (s: string | null) => (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function parsePath(path: string, thisYear = new Date().getFullYear()): ParsedName {
  const tmdb = TMDB_HINT.exec(path);
  const hints = { tmdb_hint: tmdb ? Number(tmdb[1]) : null, imdb_hint: IMDB_HINT.exec(path)?.[1] ?? null };
  const name = stem(path).replace(TMDB_HINT, ' ');
  const folders = path.split('/').slice(0, -1).reverse().map((f) => f.replace(TMDB_HINT, ' '));

  // A series folder's own name and year: "Fallout (2024) Season 2 S02 (2160p ...)".
  const show = (folder: string) => {
    const s = folder.search(SEASON_FOLDER);
    const f = titleAndYear(s >= 0 ? folder.slice(0, s) : folder, thisYear);
    // "Carrie S01 (2026)": the year can follow the season.
    return { title: f.title, year: f.year ?? titleAndYear(folder, thisYear).year };
  };

  let season: number | null = null;
  let episode: number | null = null;
  let before: string | null = null;
  for (const re of EPISODE) {
    const m = re.exec(name);
    if (m) {
      [season, episode, before] = [Number(m[1]), Number(m[2]), name.slice(0, m.index)];
      break;
    }
  }
  if (before === null) {
    // "Show/Season 1/01 - Pilot.mkv"
    const s = SEASON_FOLDER.exec(folders[0] ?? '');
    const e = EPISODE_ONLY.exec(name);
    if (s && e) [season, episode, before] = [Number(s[1]), Number(e[1]), ''];
  }

  if (before !== null) {
    let { title, year } = titleAndYear(before, thisYear);
    for (const folder of folders.slice(0, 2)) {
      if (title && year) break;
      const f = show(folder);
      if (!f.title) continue;
      if (!title) ({ title, year } = f);
      else if (f.year && loose(f.title) === loose(title)) year = f.year;
    }
    return { title, year, kind: 'episode', season, episode, ...hints };
  }

  let film = titleAndYear(name, thisYear);
  if (!film.year && folders[0]) {
    // "Sightseers (2012) DVDrip/Sightseers.avi", or a file with a meaningless name.
    const f = titleAndYear(folders[0], thisYear);
    if (f.title && f.year) film = f;
  }
  return { ...film, kind: 'movie', season: null, episode: null, ...hints };
}

/** The episode's own name, when the file has it: "The Golden Rule" in "Fallout.S02E02.The.Golden.Rule.2160p". */
export function episodeName(path: string): string | null {
  const name = stem(path);
  const m = EPISODE.map((re) => re.exec(name)).find(Boolean);
  if (!m) return null;
  let rest = name.slice(m.index + m[0].length);
  const q = rest.search(QUALITY);
  if (q >= 0) rest = rest.slice(0, q);
  const out = tidy(rest);
  return out && /\p{L}/u.test(out) ? out : null;
}
