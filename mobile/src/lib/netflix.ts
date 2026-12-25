// Opening a title in the Netflix app. TMDB doesn't give Netflix's own title ids, so they come from
// Wikidata once a week (supabase/functions/netflix-ids) into title.netflix_id. Titles Wikidata
// doesn't know open Netflix's search for the name instead.
import type { SupabaseClient } from '@supabase/supabase-js';

export const netflixUrl = (id: number | null, name: string) =>
  id ? `https://www.netflix.com/title/${id}` : `https://www.netflix.com/search?q=${encodeURIComponent(name)}`;

/** Null when it isn't known, the look-up fails, or the netflix_id column isn't there yet. */
export async function netflixId(client: SupabaseClient, titleId: number): Promise<number | null> {
  try {
    const { data } = await client.from('title').select('netflix_id').eq('title_id', titleId).maybeSingle();
    return (data as { netflix_id: number | null } | null)?.netflix_id ?? null;
  } catch {
    return null;
  }
}
