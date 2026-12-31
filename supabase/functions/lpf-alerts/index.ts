// Supabase Edge Function "lpf-alerts" (v1.48, B006 + B20261227215406). The database calls it when a post opens
// (supabase/schema.sql, v1.48 section, trigger cases_alerts_v148). Deploy with "Verify JWT" OFF (since v1.51 it refuses any call without the database's secret header x-lpf-key): it takes only a post id,
// and the database lets each post be checked once (alert_claim), so calling it again sends nothing.
// The alert key pair (VAPID) is made here the first time ({"setup": true}) and kept only in the database schema
// lpf_private, which only this function (service role) can read; nothing secret is in this repository or any setting.
// VAPID_SUBJECT (the site's https address) may be set as a function setting; the service key is provided by Supabase.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { runAlerts } from "./alerts.js";
import { sendPush, makeVapidKeys } from "./webpush.js";
// v1.54: Supabase is retiring the legacy service_role key (early 2027). Prefer the new secret key, fall back to the legacy one.
function serverKey(): string {
  try { const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default; if (k) return k; } catch (_) { /* fall back */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

async function keys(sb: any) {
  const { data, error } = await sb.rpc("alert_keys");
  if (error) throw error;
  const row = Array.isArray(data) ? data[0] : data;
  if (row && row.public_key) return { publicKey: row.public_key, privateKey: row.private_key };
  const k = await makeVapidKeys(); // first run only; a second maker loses the race harmlessly (insert does nothing)
  const set = await sb.rpc("alert_keys_set", { p_public: k.publicKey, p_private: k.privateKey });
  if (set.error) throw set.error;
  const again = await sb.rpc("alert_keys"); const r = Array.isArray(again.data) ? again.data[0] : again.data;
  return { publicKey: r.public_key, privateKey: r.private_key };
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  let body: any = {};
  try { body = await req.json(); } catch (_) { return Response.json({ error: "bad_request" }, { status: 400 }); }
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, serverKey(), { auth: { persistSession: false } });
  // v1.51 (B20261231165402): only the database may call this; it sends its own secret in x-lpf-key (schema.sql section 32).
  const ok = await sb.rpc("fn_key_ok", { p_key: req.headers.get("x-lpf-key") || "" });
  if (ok.error || ok.data !== true) return Response.json({ error: "not_allowed" }, { status: 401 });
  try {
    const { publicKey, privateKey } = await keys(sb);
    if (body.setup === true) return Response.json({ ready: true });
    const subject = Deno.env.get("VAPID_SUBJECT") || Deno.env.get("SUPABASE_URL")!;
    const result = await runAlerts(sb, String(body.case_id || ""), (s: any, m: any) => sendPush(s, m, { publicKey, privateKey, subject }));
    console.log("lpf-alerts", JSON.stringify(result)); // counts only, no addresses
    return Response.json(result);
  } catch (e) {
    console.error("lpf-alerts failed", e instanceof Error ? e.message : "error");
    return Response.json({ error: "alerts_failed" }, { status: 500 });
  }
});
