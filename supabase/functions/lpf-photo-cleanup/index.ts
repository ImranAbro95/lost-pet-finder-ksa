// Supabase Edge Function "lpf-photo-cleanup" (v1.14). Called once a day by the database job 'lpf-photo-cleanup'
// (supabase/schema.sql section 15). Deploy with "Verify JWT" OFF: it takes no input, only removes files the database
// lists as unused, and the database lets it run at most once every 10 minutes. The service key it needs is provided
// by Supabase inside the function (never put it in this file or anywhere in the repository).
import { createClient } from "jsr:@supabase/supabase-js@2";
import { cleanup } from "./cleanup.js";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  try {
    const result = await cleanup(sb);
    console.log("lpf-photo-cleanup", JSON.stringify(result));
    return Response.json(result);
  } catch (e) {
    console.error("lpf-photo-cleanup failed", e);
    return Response.json({ error: "cleanup_failed" }, { status: 500 });
  }
});
