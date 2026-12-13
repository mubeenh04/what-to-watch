-- Speeds up loading lists in the app (Explore most of all).
-- Safe to run more than once. Run in the Supabase SQL editor.

-- Every card loads its availability (Netflix / drive) by title_id. The existing indexes either
-- start with source_type or are partial, so each lookup scanned a whole index.
create index if not exists ix_avail_title on public.title_availability (title_id);

-- user_title has not been analysed since the first import on 2026-11-26, so the planner still
-- thinks a user has ~6k titles per section instead of ~25k in Explore. Refresh its statistics.
analyze public.user_title;
analyze public.title_availability;
