-- Spend the OMDb quota (900 calls a night) only where a Metacritic score can appear.
--
-- Found 2026-12-13:
--  * Series were queued like movies. OMDb never has a Metascore for series, and IMDb ratings
--    now come from IMDb's dataset, so ~6,500 calls (about a week of quota) went on series.
--  * Only titles on Netflix were moved up the queue, so Home titles that are only on the hard
--    drive waited behind ~18,000 Explore titles.
--  * Every title was re-checked after 30 days, which would have started re-spending the quota
--    on the same titles from late December, even though old films' Metascores don't change.
--
-- New queue (movies only):
--  1. never checked, before re-checks
--  2. titles in someone's Home, Watchlist or History, or available anywhere (Netflix or drive)
--  3. most IMDb votes first (the films most likely to have been reviewed by critics)
-- Re-checks: films from this year or last year after 30 days (reviews still coming in);
-- older films without a score after 180 days; older films with a score after a year.

CREATE OR REPLACE FUNCTION next_titles_for_scores(p_limit INTEGER)
RETURNS TABLE (title_id BIGINT, imdb_id VARCHAR)
LANGUAGE sql
STABLE
SET search_path = public
AS $$
    SELECT t.title_id, t.imdb_id
      FROM title t
     WHERE t.imdb_id IS NOT NULL
       AND t.title_type = 'movie'
       AND (t.scores_updated_at IS NULL
            OR (t.release_year >= extract(year FROM now())::int - 1
                AND t.scores_updated_at < now() - interval '30 days')
            OR (t.metacritic_score IS NULL AND t.scores_updated_at < now() - interval '180 days')
            OR t.scores_updated_at < now() - interval '365 days')
     ORDER BY (t.scores_updated_at IS NULL) DESC,
              (EXISTS (SELECT 1 FROM user_title ut
                        WHERE ut.title_id = t.title_id
                          AND ut.status IN ('home', 'watchlist', 'history'))
               OR EXISTS (SELECT 1 FROM title_availability a WHERE a.title_id = t.title_id)) DESC,
              t.imdb_votes DESC NULLS LAST,
              t.tmdb_popularity DESC NULLS LAST,
              t.scores_updated_at ASC NULLS FIRST
     LIMIT p_limit;
$$;

REVOKE ALL ON FUNCTION next_titles_for_scores(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION next_titles_for_scores(INTEGER) TO service_role;

-- Queue index for the new filter (movies with an IMDb id, unchecked first, by votes).
DROP INDEX IF EXISTS ix_title_scores_queue;
CREATE INDEX ix_title_scores_queue ON title (scores_updated_at NULLS FIRST, imdb_votes DESC NULLS LAST)
    WHERE imdb_id IS NOT NULL AND title_type = 'movie';
