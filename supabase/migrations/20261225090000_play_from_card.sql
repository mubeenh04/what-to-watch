-- Playing titles straight from their card on the TV.
--  1. title.netflix_id: Netflix's own id, so a card opens that title in the Netflix app. Filled
--     weekly from Wikidata (CC0) by the Edge Function netflix-ids.
--  2. drive_scan_user: the accounts that may scan the hard drive from the TV app.

ALTER TABLE title ADD COLUMN IF NOT EXISTS netflix_id BIGINT NULL;

-- p: [{"n": 80057281, "t": 66732, "k": "series"}, ...]
CREATE OR REPLACE FUNCTION set_netflix_ids(p JSONB)
RETURNS INTEGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_count INTEGER;
BEGIN
    UPDATE title t
       SET netflix_id = (x->>'n')::bigint
      FROM jsonb_array_elements(p) x
     WHERE t.tmdb_id = (x->>'t')::integer
       AND t.title_type = (x->>'k')::title_type
       AND t.netflix_id IS DISTINCT FROM (x->>'n')::bigint;
    GET DIAGNOSTICS v_count = ROW_COUNT;
    RETURN v_count;
END;
$$;
REVOKE ALL ON FUNCTION set_netflix_ids(JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION set_netflix_ids(JSONB) TO service_role;

-- No policies: only the Edge Function (service role) reads it.
CREATE TABLE IF NOT EXISTS drive_scan_user (
    user_id UUID PRIMARY KEY REFERENCES app_user (user_id) ON DELETE CASCADE
);
ALTER TABLE drive_scan_user ENABLE ROW LEVEL SECURITY;
-- The first account is the owner's.
INSERT INTO drive_scan_user (user_id)
SELECT user_id FROM app_user ORDER BY created_at LIMIT 1
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION run_netflix_ids(p_body JSONB DEFAULT '{}')
RETURNS BIGINT
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT net.http_post(
        url     := 'https://ezedrdpzhgtwrfjmupvf.supabase.co/functions/v1/netflix-ids',
        body    := p_body,
        headers := jsonb_build_object(
                     'content-type', 'application/json',
                     'x-sync-secret', (SELECT decrypted_secret FROM vault.decrypted_secrets
                                        WHERE name = 'tmdb_sync_secret')),
        timeout_milliseconds := 150000);
$$;
REVOKE ALL ON FUNCTION run_netflix_ids(JSONB) FROM PUBLIC, anon, authenticated;

-- Mondays 05:00 SAST, plus a first run now.
SELECT cron.schedule('netflix-ids', '0 3 * * 1', $$SELECT public.run_netflix_ids()$$);
SELECT public.run_netflix_ids();
