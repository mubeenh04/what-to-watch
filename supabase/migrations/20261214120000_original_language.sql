-- Original language per title (TMDB original_language, ISO 639-1 such as 'en', 'hi', 'ko'),
-- for the app's language filter. Safe to run more than once. Run in the Supabase SQL editor
-- AFTER the tmdb-sync Edge Function with the "languages" mode is deployed.
--
-- New and refreshed titles get their language from tmdb-sync. Titles already in the database
-- are filled in by a one-off job: tmdb-sync mode "languages" every 2 minutes, which removes
-- itself once every title has a language (about 30 to 60 minutes for ~33k titles).

alter table public.title add column if not exists original_language text;

create index if not exists ix_title_original_language on public.title (original_language);

-- Stores languages fetched by tmdb-sync: p = [{"title_id": 1, "original_language": "en"}, ...].
-- TMDB uses 'xx' for "no language"; it is stored as is so the title isn't fetched again.
create or replace function public.set_title_languages(p jsonb)
returns integer
language sql
security definer
set search_path = public
as $$
    with upd as (
        update title t
           set original_language = lower(x.original_language)
          from jsonb_to_recordset(p) as x(title_id bigint, original_language text)
         where t.title_id = x.title_id
           and x.original_language is not null
           and x.original_language <> ''
        returning 1
    )
    select count(*)::int from upd;
$$;

-- Languages in the catalogue with how many titles each, most common first (for the filter list).
create or replace function public.title_languages()
returns table (original_language text, titles bigint)
language sql
stable
security definer
set search_path = public
as $$
    select original_language, count(*) as titles
      from title
     where original_language is not null and original_language <> 'xx'
     group by original_language
     order by count(*) desc, original_language;
$$;

create or replace function public.finish_language_backfill()
returns void
language sql
security definer
set search_path = public
as $$
    select cron.unschedule(jobid) from cron.job where jobname = 'tmdb-language-backfill';
$$;

revoke all on function public.set_title_languages(jsonb)    from public, anon, authenticated;
revoke all on function public.finish_language_backfill()    from public, anon, authenticated;
grant execute on function public.set_title_languages(jsonb) to service_role;
grant execute on function public.finish_language_backfill() to service_role;
revoke all on function public.title_languages()             from public, anon;
grant execute on function public.title_languages()          to authenticated;

-- One-off backfill, every 2 minutes until done (the job unschedules itself).
select cron.unschedule(jobid) from cron.job where jobname = 'tmdb-language-backfill';
select cron.schedule('tmdb-language-backfill', '*/2 * * * *',
                     $$select public.run_tmdb_sync('{"mode":"languages","limit":3000}')$$);

-- Make the app see the new column and function straight away.
notify pgrst, 'reload schema';
