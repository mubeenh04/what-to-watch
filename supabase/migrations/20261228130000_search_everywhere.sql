-- Search every section at once, for the "Elsewhere" list under the app's search results.
-- Same matching as search_my_titles, but one pass over the titles covers Home, Explore, Watchlist
-- and History, instead of one pass per section. Hidden and removed titles are left out.
-- Safe to run more than once. The app works without it, only slower.

-- Loads pg_trgm into this session. Until it's loaded, Postgres doesn't know the two pg_trgm settings
-- below, and only a superuser may set unknown ones (error 42501 in the Supabase SQL editor).
SELECT extensions.similarity('a', 'a');

-- Returns the signed-in user's best p_limit movies and series in each section, best match first.
-- SECURITY INVOKER: row-level security still limits it to the caller's own user_title rows.
CREATE OR REPLACE FUNCTION search_my_titles_everywhere(
    p_query  TEXT,
    p_limit  INTEGER DEFAULT 30
)
RETURNS TABLE (title_id BIGINT, status title_status, title_type title_type, score REAL)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = public, extensions
SET pg_trgm.word_similarity_threshold = 0.2
SET pg_trgm.similarity_threshold = 0.3
AS $$
    WITH q AS (SELECT lower(btrim(p_query)) AS q),
    hits AS (
        -- Title names: substring matches rank highest, then fuzzy word matches.
        SELECT t.title_id,
               GREATEST(
                   CASE WHEN lower(t.name) LIKE q.q || '%' THEN 1.0
                        WHEN lower(t.name) LIKE '%' || q.q || '%' THEN 0.9
                        ELSE 0 END,
                   word_similarity(q.q, lower(t.name)),
                   similarity(q.q, lower(t.name)),
                   -- One-word typos such as swapped letters ("dnue"), which trigrams score low.
                   CASE WHEN length(q.q) >= 4 AND q.q !~ '\s' THEN
                        (SELECT CASE WHEN min(levenshtein(q.q, w)) <= 1 THEN 0.8
                                     WHEN min(levenshtein(q.q, w)) <= 2 THEN 0.6
                                     ELSE 0 END
                           FROM regexp_split_to_table(lower(t.name), '[^[:alnum:]]+') w
                          WHERE w <> '')
                        ELSE 0 END
               )::real AS score
          FROM title t, q
         WHERE q.q <> ''
           AND (q.q <% lower(t.name) OR q.q % lower(t.name) OR lower(t.name) LIKE '%' || q.q || '%')
        UNION ALL
        -- Actors in the top five billed, ranked a little below a name match.
        SELECT tc.title_id, (word_similarity(q.q, lower(p.name)) * 0.8)::real
          FROM person p
          JOIN title_cast tc ON tc.person_id = p.person_id AND tc.billing_order <= 5
         CROSS JOIN q
         WHERE length(q.q) >= 3
           AND q.q <% lower(p.name)
    ),
    best AS (
        SELECT h.title_id, max(h.score) AS score
          FROM hits h
         GROUP BY h.title_id
    ),
    ranked AS (
        -- Any title with the searched word in it scores 1, so ties go to the shortest name:
        -- "Air" before "Air Force One" and "Con Air".
        SELECT b.title_id, ut.status, t.title_type, b.score, length(t.name) AS len,
               row_number() OVER (PARTITION BY ut.status, t.title_type
                                  ORDER BY b.score DESC, length(t.name), b.title_id) AS n
          FROM best b
          JOIN user_title ut ON ut.title_id = b.title_id
                            AND ut.user_id = auth.uid()
                            AND ut.status IN ('home', 'explore', 'watchlist', 'history')
          JOIN title t ON t.title_id = b.title_id
    )
    SELECT r.title_id, r.status, r.title_type, r.score
      FROM ranked r
     WHERE r.n <= LEAST(GREATEST(p_limit, 1), 50)
     ORDER BY r.score DESC, r.len, r.title_id;
$$;

REVOKE ALL ON FUNCTION search_my_titles_everywhere(TEXT, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION search_my_titles_everywhere(TEXT, INTEGER) TO authenticated;
