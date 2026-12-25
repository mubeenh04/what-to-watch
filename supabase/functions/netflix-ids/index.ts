// netflix-ids: Netflix's own title ids, so the app can open a title in the Netflix app.
//
// TMDB doesn't have them. Wikidata does (property P1874, CC0), next to the TMDB movie (P4947) and
// series (P4983) ids, so one query covers every title.
//
// POST, JSON body (optional): { "dry_run": true } fetches and counts without writing.
// Auth: service role key, or x-sync-secret matching the Vault secret tmdb_sync_secret.
// Scheduled weekly by pg_cron job netflix-ids (migration play_from_card).

import { createClient } from "jsr:@supabase/supabase-js@2";

const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const BATCH = 5000;
const QUERY = (tmdbProperty: string) =>
  `SELECT ?t (MAX(xsd:integer(?nf)) AS ?n) WHERE {
     ?i wdt:P1874 ?nf ; wdt:${tmdbProperty} ?t .
     FILTER(REGEX(?nf, "^[0-9]+$") && REGEX(?t, "^[0-9]+$"))
   } GROUP BY ?t`;

const db = createClient(Deno.env.get("SUPABASE_URL")!, SERVICE_KEY, { auth: { persistSession: false } });

async function authorised(req: Request): Promise<boolean> {
  const bearer = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (SERVICE_KEY && bearer === SERVICE_KEY) return true;
  const given = req.headers.get("x-sync-secret");
  if (!given) return false;
  const { data, error } = await db.rpc("check_sync_secret", { p_secret: given });
  return !error && data === true;
}

async function wikidata(kind: "movie" | "series") {
  const url = new URL("https://query.wikidata.org/sparql");
  url.searchParams.set("query", QUERY(kind === "movie" ? "P4947" : "P4983"));
  const res = await fetch(url, {
    headers: { accept: "application/sparql-results+json", "user-agent": "netflix-id-sync/1.0" },
  });
  if (!res.ok) throw new Error(`Wikidata: HTTP ${res.status}`);
  const { results } = await res.json();
  return results.bindings.map((b: Record<string, { value: string }>) => ({
    n: Number(b.n.value), t: Number(b.t.value), k: kind,
  })).filter((r: { n: number; t: number }) => Number.isSafeInteger(r.n) && r.t > 0 && r.t < 2 ** 31);
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!(await authorised(req))) return json({ error: "unauthorised" }, 401);
  const body = await req.json().catch(() => ({}));
  try {
    const rows = [...await wikidata("movie"), ...await wikidata("series")];
    let updated = 0;
    if (body.dry_run !== true) {
      for (let i = 0; i < rows.length; i += BATCH) {
        const { data, error } = await db.rpc("set_netflix_ids", { p: rows.slice(i, i + BATCH) });
        if (error) throw new Error(error.message);
        updated += data as number;
      }
    }
    return json({ mode: "netflix_ids", found: rows.length, updated });
  } catch (e) {
    return json({ error: (e as Error).message }, 500);
  }
});
