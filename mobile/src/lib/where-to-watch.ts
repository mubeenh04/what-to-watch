// Streaming services that have a title in South Africa, looked up when the person asks.
// Server side: supabase/functions/where-to-watch. Nothing is stored and nothing moves to Home.
import type { SupabaseClient } from '@supabase/supabase-js';

export type StreamingService = {
  id: number;
  name: string;
  logo: string | null;
  /** A best guess: Disney+, which has no South African listings in TMDB's data. */
  likely?: boolean;
};

const TIMEOUT_MS = 15_000;
/** Answers are reused for this long, so opening a title again is instant. */
const KEEP_MS = 6 * 60 * 60 * 1000;
const answers = new Map<number, { at: number; services: StreamingService[] }>();

/** Only failed look-ups throw; a title no service has is an empty list. */
export async function whereToStream(
  client: SupabaseClient,
  titleId: number,
  now: () => number = Date.now,
): Promise<StreamingService[]> {
  const known = answers.get(titleId);
  if (known && now() - known.at < KEEP_MS) return known.services;

  const { data, error } = await client.functions.invoke('where-to-watch', {
    body: { title_id: titleId },
    timeout: TIMEOUT_MS,
  });
  if (error) throw error;
  if (!Array.isArray(data?.services)) throw new Error('Unexpected answer from where-to-watch.');
  const services = data.services as StreamingService[];
  answers.set(titleId, { at: now(), services });
  return services;
}
