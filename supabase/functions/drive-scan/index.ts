// drive-scan: lets the TV app scan the hard drive with the person's own sign-in.
//
// It checks the person, then passes the scan on to tmdb-sync, which does the work (modes
// local_scan and local_match). Only accounts in drive_scan_user may scan: anyone can create an
// account, and a scan can remove files from the list.
//
// POST, JSON body: the tmdb-sync body for local_scan or local_match. Auth: the user's access token.

import { createClient } from "jsr:@supabase/supabase-js@2";

const URL_BASE = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const MODES = ["local_scan", "local_match"];

const db = createClient(URL_BASE, SERVICE_KEY, { auth: { persistSession: false } });

async function mayScan(req: Request): Promise<boolean> {
  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const { data: { user }, error } = await db.auth.getUser(token);
  if (error || !user) return false;
  const { data, error: e } = await db.from("drive_scan_user").select("user_id").eq("user_id", user.id).maybeSingle();
  return !e && !!data;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  if (!(await mayScan(req))) return json({ error: "unauthorised" }, 401);
  const body = await req.json().catch(() => ({}));
  if (!MODES.includes(body.mode)) return json({ error: "unknown mode" }, 400);
  delete body.allow_shrink; // only the Mac scanner may accept a drive that lost most of its files
  try {
    const res = await fetch(`${URL_BASE}/functions/v1/tmdb-sync`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${SERVICE_KEY}` },
      body: JSON.stringify(body),
    });
    // tmdb-sync refusing us is our fault, not the person's: don't pass its 401 on.
    return json(await res.json(), res.status === 401 ? 502 : res.status);
  } catch (e) {
    return json({ error: (e as Error).message }, 502);
  }
});
