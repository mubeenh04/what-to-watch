// where-to-watch: which streaming services have a title in South Africa, looked up on TMDB when
// the app asks (TMDB gets the data from JustWatch, which the app credits).
//
// Read only. It never writes title_availability, so a title found on Prime Video stays in
// Explore: only Netflix (tmdb-sync) and the hard drive scan move titles to Home.
//
// POST { "title_id": 123 }  with the signed-in user's token
//   -> { "services": [{ "id": 119, "name": "Prime Video", "logo": "https://image.tmdb.org/..." }] }
//   Subscription and free services only. Rent and buy are left out on purpose.
//   "likely": true marks Disney+ when it's a best guess (see likelyDisney).
// POST { "mode": "survey", "title_ids": [1, 2, ...] }  with x-sync-secret (at most 100 titles)
//   -> how many of those titles each service has, to check how complete the data is,
//      which countries have it on Disney+, and what TMDB lists for the region as a whole.
//
// Deploy with verify_jwt off; the function checks the caller itself:
//   npx supabase functions deploy where-to-watch --no-verify-jwt
// Secret: TMDB_API_KEY (shared with tmdb-sync). Optional: TMDB_REGION (default ZA).

import { createClient } from "jsr:@supabase/supabase-js@2";

const REGION = (Deno.env.get("TMDB_REGION") ?? "ZA").toUpperCase();
const TMDB_KEY = Deno.env.get("TMDB_API_KEY") ?? "";
const LOGO = "https://image.tmdb.org/t/p/w154";
const MAX_SURVEY = 100;

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

type Title = { title_id: number; tmdb_id: number | null; title_type: "movie" | "series"; name: string };
type Service = { id: number; name: string; logo: string | null; likely?: boolean };

/** TMDB lists plans of one service separately. Show each service once, under the name people know. */
const SAME_SERVICE: Record<number, { id: number; name: string }> = {
  8: { id: 8, name: "Netflix" },
  175: { id: 8, name: "Netflix" }, // Netflix Kids
  1796: { id: 8, name: "Netflix" }, // Netflix Standard with Ads
  9: { id: 119, name: "Prime Video" },
  119: { id: 119, name: "Prime Video" },
  2100: { id: 119, name: "Prime Video" }, // Prime Video with Ads
  337: { id: 337, name: "Disney+" },
  350: { id: 350, name: "Apple TV" }, // the subscription; the store (id 2) only rents and sells
};

async function tmdb(path: string, params: Record<string, string> = {}): Promise<any> {
  const url = new URL(`https://api.themoviedb.org/3${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const headers: Record<string, string> = { accept: "application/json" };
  // v4 read tokens are JWTs; v3 keys are 32 hex characters.
  if (TMDB_KEY.includes(".")) headers.authorization = `Bearer ${TMDB_KEY}`;
  else url.searchParams.set("api_key", TMDB_KEY);
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
    if (res.status === 404) return null; // TMDB dropped the title
    if (res.status === 429) {
      await res.body?.cancel();
      await new Promise((r) => setTimeout(r, Math.min(Number(res.headers.get("retry-after") ?? 1), 3) * 1000));
      continue;
    }
    if (!res.ok) throw new Error(`TMDB answered ${res.status}`);
    return await res.json();
  }
  throw new Error("TMDB is busy");
}

/** Every country's providers for a title, keyed by country code. */
async function providers(t: Title): Promise<Record<string, any>> {
  const kind = t.title_type === "movie" ? "movie" : "tv";
  return (await tmdb(`/${kind}/${t.tmdb_id}/watch/providers`))?.results ?? {};
}

/** The services TMDB knows in the region, and how many titles the big ones have there. */
async function catalogue() {
  const out: Record<string, unknown> = {};
  for (const kind of ["movie", "tv"]) {
    const list = await tmdb(`/watch/providers/${kind}`, { watch_region: REGION });
    const totals: Record<string, number> = {};
    for (const [name, ids] of [["Netflix", "8"], ["Prime Video", "9|119"], ["Disney+", "337"], ["Apple TV", "350"]]) {
      const found = await tmdb(`/discover/${kind}`, {
        watch_region: REGION, with_watch_providers: ids, with_watch_monetization_types: "flatrate",
      });
      totals[name] = found?.total_results ?? 0;
    }
    out[kind] = { totals, services: (list?.results ?? []).map((p: any) => `${p.provider_id} ${p.provider_name}`) };
  }
  return out;
}

const DISNEY = 337;
const DISNEY_LIKE = ["GB", "AU", "NZ"];
const onDisney = (region: any) => (region?.flatrate ?? []).find((p: any) => p.provider_id === DISNEY);

/**
 * TMDB lists no Disney+ titles at all for South Africa (checked 2026-12-22), though the service is
 * there. A title on Disney+ in the UK, Australia and New Zealand is very likely on it here too:
 * 7 of 8 such titles were on JustWatch's own South African pages. Shown as "Likely". Once TMDB
 * lists South Africa (survey: catalogue totals above 0), this guess can go.
 */
function likelyDisney(all: Record<string, any>): Service | null {
  if (onDisney(all[REGION]) || !DISNEY_LIKE.every((c) => onDisney(all[c]))) return null;
  const logo = onDisney(all[DISNEY_LIKE[0]]).logo_path;
  return { id: DISNEY, name: "Disney+", logo: logo ? LOGO + logo : null, likely: true };
}

/** Subscription services first, then free ones, each in TMDB's display order; then the guess. */
function streaming(all: Record<string, any>): Service[] {
  const region = all[REGION] ?? {};
  const out = new Map<number, Service>();
  for (const kind of ["flatrate", "free", "ads"]) {
    const list = [...(region[kind] ?? [])].sort((a, b) => (a.display_priority ?? 999) - (b.display_priority ?? 999));
    for (const p of list) {
      const known = SAME_SERVICE[p.provider_id];
      const id = known?.id ?? p.provider_id;
      if (!out.has(id)) {
        out.set(id, { id, name: known?.name ?? p.provider_name, logo: p.logo_path ? LOGO + p.logo_path : null });
      }
    }
  }
  const guess = likelyDisney(all);
  return guess ? [...out.values(), guess] : [...out.values()];
}

async function lookup(req: Request, titleId: unknown) {
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: who, error: authErr } = await db.auth.getUser(token);
  if (authErr || !who?.user) return json(401, { error: "Sign in first." });
  if (!Number.isInteger(titleId)) return json(400, { error: "title_id (integer) is required." });

  const { data: title, error } = await db.from("title")
    .select("title_id,tmdb_id,title_type,name").eq("title_id", titleId).maybeSingle();
  if (error) throw error;
  if (!title) return json(404, { error: "Unknown title." });
  if (!title.tmdb_id) return json(200, { services: [] });
  return json(200, { services: streaming(await providers(title as Title)) });
}

async function survey(req: Request, ids: unknown) {
  const { data: ok, error: secretErr } = await db.rpc("check_sync_secret", { p_secret: req.headers.get("x-sync-secret") ?? "" });
  if (secretErr || ok !== true) return json(401, { error: "unauthorised" });
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_SURVEY || !ids.every(Number.isInteger)) {
    return json(400, { error: `title_ids: 1 to ${MAX_SURVEY} integers` });
  }
  const { data, error } = await db.from("title").select("title_id,tmdb_id,title_type,name").in("title_id", ids)
    .not("tmdb_id", "is", null);
  if (error) throw error;

  const queue = [...(data as Title[])];
  const titles: { title_id: number; name: string; services: string[]; disney_in: string[] }[] = [];
  let failed = 0;
  await Promise.all(Array.from({ length: 10 }, async () => {
    for (let t = queue.shift(); t; t = queue.shift()) {
      try {
        const all = await providers(t);
        titles.push({
          title_id: t.title_id,
          name: t.name,
          services: streaming(all).map((s) => (s.likely ? `${s.name} (likely)` : s.name)),
          disney_in: Object.keys(all).filter((c) => onDisney(all[c])),
        });
      } catch {
        failed++;
      }
    }
  }));
  const counts: Record<string, number> = {};
  for (const t of titles) for (const s of t.services) counts[s] = (counts[s] ?? 0) + 1;
  return json(200, { region: REGION, checked: titles.length, failed, listed: titles.filter((t) => t.services.length).length, counts, titles, catalogue: await catalogue() });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "Use POST." });
  if (!TMDB_KEY) return json(500, { error: "TMDB_API_KEY secret is not set." });
  const body = await req.json().catch(() => ({}));
  try {
    return body.mode === "survey" ? await survey(req, body.title_ids) : await lookup(req, body.title_id);
  } catch (e) {
    console.error(e);
    return json(502, { error: "Couldn't check right now." });
  }
});
