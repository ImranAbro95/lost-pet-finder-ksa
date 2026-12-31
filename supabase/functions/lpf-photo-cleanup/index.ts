// Supabase Edge Function "lpf-photo-cleanup" (v1.14). Called once a day by the database job 'lpf-photo-cleanup'
// (supabase/schema.sql section 15). Deploy with "Verify JWT" OFF (since v1.51 it refuses any call without the database's secret header x-lpf-key): it takes no input, only removes files the database
// lists as unused, and the database lets it run at most once every 10 minutes. The service key it needs is provided
// by Supabase inside the function (never put it in this file or anywhere in the repository).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { cleanup } from "./cleanup.js";
// v1.54: Supabase is retiring the legacy service_role key (early 2027). Prefer the new secret key, fall back to the legacy one.
function serverKey(): string {
  try { const k = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default; if (k) return k; } catch (_) { /* fall back */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, serverKey(), { auth: { persistSession: false } });
  // v1.51 (B20261231165402): only the database may call this; it sends its own secret in x-lpf-key (schema.sql section 32).
  const ok = await sb.rpc("fn_key_ok", { p_key: req.headers.get("x-lpf-key") || "" });
  if (ok.error || ok.data !== true) return Response.json({ error: "not_allowed" }, { status: 401 });
  try {
    const result = await cleanup(sb);
    console.log("lpf-photo-cleanup", JSON.stringify(result));
    return Response.json(result);
  } catch (e) {
    console.error("lpf-photo-cleanup failed", e);
    return Response.json({ error: "cleanup_failed" }, { status: 500 });
  }
});
