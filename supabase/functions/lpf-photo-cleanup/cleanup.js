// Photo clean-up (v1.14, backlog B20261125211824). Removes the photo files of deleted posts, photos taken off a post,
// and uploads no post uses after 2 days. The database decides WHICH files (supabase/schema.sql section 15, it never
// lists a file a post still uses); this code only removes them through the Storage API and reports back.
// Plain JavaScript so the QA suite can test it in Node with a stand-in client.
export const BUCKET = "pet-photos";
const SAFE_PATH = /^[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/; // "<user id>/<file>", as the upload rule allows

export async function cleanup(sb, { chunk = 100 } = {}) {
  const { data, error } = await sb.rpc("photo_cleanup_batch", { max_rows: 1000 });
  if (error) {
    if (/too_soon/.test(String(error.message || error))) return { skipped: "ran less than 10 minutes ago", listed: 0, removed: 0, failed: 0 };
    throw error;
  }
  const paths = (data || []).map(r => (typeof r === "string" ? r : r && (r.photo_cleanup_batch || r.path))).filter(p => SAFE_PATH.test(p || ""));
  let removed = 0, failed = 0;
  for (let i = 0; i < paths.length; i += chunk) {
    const part = paths.slice(i, i + chunk);
    const { error: e } = await sb.storage.from(BUCKET).remove(part);
    if (e) { failed += part.length; continue; } // stays on the list; tried again next day
    const { error: d } = await sb.rpc("photo_cleanup_done", { done: part });
    if (d) throw d;
    removed += part.length;
  }
  return { listed: paths.length, removed, failed };
}
