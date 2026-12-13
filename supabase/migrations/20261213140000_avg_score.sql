-- Average rating per title, used to sort Explore (best first) and to hide weak titles on Home.
-- Safe to run more than once. Run in the Supabase SQL editor.
--
-- avg_score: mean of the scores a title has, on a 0-10 scale (IMDb as is, Metacritic / 10).
-- A missing score is left out, so it never pulls the average down. NULL when there is no score.
-- low_rated: true when avg_score is below 5.5. Never NULL: unscored titles count as not low rated,
-- so they stay on Home.

alter table public.title
  add column if not exists avg_score numeric(4,2) generated always as (
    case
      when imdb_rating is null and metacritic_score is null then null
      else round(
        (coalesce(imdb_rating, 0) + coalesce(metacritic_score / 10.0, 0))
        / ((imdb_rating is not null)::int + (metacritic_score is not null)::int),
        2)
    end
  ) stored;

alter table public.title
  add column if not exists low_rated boolean generated always as (
    coalesce(
      (coalesce(imdb_rating, 0) + coalesce(metacritic_score / 10.0, 0))
      / nullif((imdb_rating is not null)::int + (metacritic_score is not null)::int, 0) < 5.5,
      false)
  ) stored;

create index if not exists ix_title_avg_score on public.title (avg_score desc nulls last);

-- Make the app see the new columns straight away.
notify pgrst, 'reload schema';
