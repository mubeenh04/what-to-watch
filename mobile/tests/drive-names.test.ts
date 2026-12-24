import assert from 'node:assert/strict';
import { test } from 'node:test';

import { episodeName, isBonus, parsePath } from '../src/lib/drive-names';

const read = (path: string) => {
  const p = parsePath(path, 2026);
  return [p.title, p.year, p.kind === 'movie' ? 'movie' : `S${p.season}E${p.episode}`];
};

test('films', () => {
  const cases: [string, unknown[]][] = [
    ['Movies/The.Machinist.2004.1080p.WEBRip.10Bit.x265-GRP.mkv', ['The Machinist', 2004, 'movie']],
    ['Movies/Green Room (2016) (1080p BluRay x265)/Green Room (2016) (1080p BluRay x265 GRP).mkv', ['Green Room', 2016, 'movie']],
    ['Movies/Blade.Runner.2049.2017.2160p.mkv', ['Blade Runner 2049', 2017, 'movie']],
    ['Movies/1917.2019.1080p.mkv', ['1917', 2019, 'movie']],
    ['Movies/2012.1080p.BluRay.mkv', ['2012', null, 'movie']],
    ['Movies/Some.Film.2026.2026.1080p.mkv', ['Some Film', 2026, 'movie']],
    ['Movies/Sightseers (2012) DVDrip/Sightseers.avi', ['Sightseers', 2012, 'movie']],
    ['Movies/No.Other.Choice.2025.1080p.WEB-DL-GRP/file2.mkv', ['No Other Choice', 2025, 'movie']],
    ['Movies/Scary Movie 1-5 Collection 2000-2013 1080p/Scary Movie 5 2013 1080p.mkv', ['Scary Movie 5', 2013, 'movie']],
    ['Movies/Spider-Man.No.Way.Home.2021.2160p.mkv', ['Spider-Man No Way Home', 2021, 'movie']],
  ];
  for (const [path, want] of cases) assert.deepEqual(read(path), want, path);
});

test('episodes', () => {
  const cases: [string, unknown[]][] = [
    ['Series/The.Bear.S04.2160p-GRP/The.Bear.S04E03.2160p.WEB-DL-GRP.mkv', ['The Bear', null, 'S4E3']],
    ['Series/DTF St. Louis (2026) S01/DTF St. Louis (2026) - S01E02 - Snag It! (1080p).mkv', ['DTF St. Louis', 2026, 'S1E2']],
    ['Series/Fallout (2024) Season 2 S02 (2160p)/Fallout.S02E05.The.Wrangler.2160p.mkv', ['Fallout', 2024, 'S2E5']],
    ['Series/Euphoria (US) (2019) S03/Euphoria (US) (2019) - S03E01 - Andale.mkv', ['Euphoria', 2019, 'S3E1']],
    ['Series/Blade Runner 2099 - Season 1/Blade Runner 2099 - S01E04 - Memory.mkv', ['Blade Runner 2099', null, 'S1E4']],
    ['Series/Carrie S01 (2026) 1080p/Carrie S01 E05.mkv', ['Carrie', 2026, 'S1E5']],
    ['Series/IT - Welcome to Derry - Season 1/IT - Welcome to Derry - S01E01 - Pilot.mkv', ['IT - Welcome to Derry', null, 'S1E1']],
    ['Series/Ponies/Season 1/03 - Backstreets.mkv', ['Ponies', null, 'S1E3']],
    ['Series/Ponies/Season 1/S01E03.mkv', ['Ponies', null, 'S1E3']],
    ['Series/Friends/friends.2x07.dvdrip.avi', ['friends', null, 'S2E7']],
  ];
  for (const [path, want] of cases) assert.deepEqual(read(path), want, path);
});

test('ids in the name', () => {
  const p = parsePath('Movies/The Matrix (1999) {tmdb-603}/The Matrix tt0133093.mkv', 2026);
  assert.equal(p.tmdb_hint, 603);
  assert.equal(p.imdb_hint, 'tt0133093');
});

test('bonus material and episode names', () => {
  assert.ok(isBonus('Movies/Heat (1995)/Heat-trailer.mkv'));
  assert.ok(!isBonus('Movies/Heat (1995)/Heat.mkv'));
  assert.equal(episodeName('a/Fallout.S02E02.The.Golden.Rule.2160p.WEB-DL.mkv'), 'The Golden Rule');
  assert.equal(episodeName('a/The.Bear.S04E03.2160p.mkv'), null);
  assert.equal(episodeName('a/Severance (2021) - S02E07 - Chikhai Bardo (1080p).mkv'), 'Chikhai Bardo');
});
