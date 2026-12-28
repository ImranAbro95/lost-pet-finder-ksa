// Alert sender (v1.48, B006 + B20261227215406), run by the Edge Function "lpf-alerts" when a post opens.
// Plain JavaScript so the QA suite can test it in Node with a stand-in client and a stand-in push sender.
//  - Match alerts: owners who turned on "Alert me about 90%+ matches" on an open post hear about a new post of the other
//    kind that scores 90 or more (the same score as the site, match.js). Never the same pair twice, at most 3 a day a post.
//  - Neighbour helpers: people who chose up to 5 Riyadh districts and animal types hear about new lost posts there,
//    at most 5 a day. Nobody else sees their districts.
// The message carries no phone, exact place or photo (Compliance condition b): only the kind of alert and the post link.
import { scoreMatch, districtId } from "./match.js";
import { RIYADH_DISTRICTS } from "./districts.js";

export const MIN_SCORE = 90, MATCH_PER_DAY = 3, HELPER_PER_DAY = 5;
const FIELDS = "id, owner_id, kind, species, breed, sex, colors, eye_color, markings, city, district, lat, lng, event_date, status, held_for, created_at";
const SPECIES = { cat: ["cat", "قطة"], dog: ["dog", "كلب"], bird: ["bird", "طائر"], other: ["pet", "حيوان أليف"] };
const DAY = 864e5;

export function matchMessage(caseId) {
  return { title: "Possible match for your post (90%+) · تطابق محتمل لمنشورك (90٪ أو أكثر)", body: "Open the post to compare the photos. · افتح المنشور لمقارنة الصور.", url: "/#case-" + caseId, tag: "match-" + caseId };
}
export function helperMessage(c) {
  const id = districtId(c.district || ""), d = RIYADH_DISTRICTS.find(x => districtId(x[0]) === id) || [c.district, c.district];
  const [en, ar] = SPECIES[c.species] || SPECIES.other;
  return { title: `Lost ${en} in ${d[0]} · ${ar} مفقود في ${d[1]}`.replace("قطة مفقود", "قطة مفقودة"), body: "Have you seen it? Open the post. · هل رأيته؟ افتح المنشور.", url: "/#case-" + c.id, tag: "helper-" + c.id };
}

async function sendAll(sb, subs, message, push, out) {
  for (const s of subs) {
    let r; try { r = await push(s, message); } catch (e) { r = { ok: false, status: 0 }; }
    if (r && r.ok) out.sent++; else out.failed++;
    if (r && r.gone) { await sb.from("push_subscriptions").delete().eq("id", s.id); out.removed++; } // condition d
  }
}

export async function runAlerts(sb, caseId, push, now = Date.now()) {
  const out = { checked: false, matches: 0, helpers: 0, sent: 0, failed: 0, removed: 0 };
  if (!/^[0-9a-f-]{36}$/.test(String(caseId || ""))) return { ...out, skipped: "bad id" };
  const { data: claimed, error } = await sb.rpc("alert_claim", { p_case: caseId });
  if (error) throw error;
  const c = Array.isArray(claimed) ? claimed[0] : claimed;
  if (!c) return { ...out, skipped: "not open, held, old or already checked" };
  out.checked = true;
  const since = new Date(now - DAY).toISOString(), nowIso = new Date(now).toISOString();

  // 1. Match alerts for subscribed posts of the other kind.
  const { data: subsAll } = await sb.from("push_subscriptions").select("id, user_id, case_id, endpoint, p256dh, auth, expires_at").eq("kind", "match").gt("expires_at", nowIso);
  const subCases = [...new Set((subsAll || []).map(s => s.case_id))];
  if (subCases.length) {
    const { data: others } = await sb.from("cases").select(FIELDS).in("id", subCases).eq("status", "open").is("held_for", null).eq("species", c.species).neq("kind", c.kind);
    for (const o of others || []) {
      if (o.owner_id === c.owner_id) continue;
      const r = c.kind === "lost" ? scoreMatch(c, o) : scoreMatch(o, c);
      if (!r || r.score < MIN_SCORE) continue;
      const { count } = await sb.from("match_alerts").select("case_id", { count: "exact", head: true }).eq("case_id", o.id).gte("sent_at", since);
      if ((count || 0) >= MATCH_PER_DAY) continue;
      const { data: logged } = await sb.from("match_alerts").upsert({ case_id: o.id, other_id: c.id, score: r.score }, { onConflict: "case_id,other_id", ignoreDuplicates: true }).select("case_id");
      if (!logged || !logged.length) continue; // told before about this pair
      out.matches++;
      await sendAll(sb, (subsAll || []).filter(s => s.case_id === o.id && s.user_id === o.owner_id), matchMessage(o.id), push, out);
    }
  }

  // 2. Neighbour helpers, for new lost posts in a Riyadh district they chose.
  const did = districtId(c.district || "");
  if (c.kind === "lost" && c.city === "riyadh" && did && RIYADH_DISTRICTS.some(x => districtId(x[0]) === did)) {
    const { data: helpers } = await sb.from("helper_choices").select("user_id, districts, species").contains("districts", [did]).contains("species", [c.species]).gt("expires_at", nowIso);
    for (const h of helpers || []) {
      if (h.user_id === c.owner_id) continue;
      const { count } = await sb.from("helper_alerts").select("case_id", { count: "exact", head: true }).eq("user_id", h.user_id).gte("sent_at", since);
      if ((count || 0) >= HELPER_PER_DAY) continue;
      const { data: logged } = await sb.from("helper_alerts").upsert({ user_id: h.user_id, case_id: c.id }, { onConflict: "user_id,case_id", ignoreDuplicates: true }).select("case_id");
      if (!logged || !logged.length) continue;
      const { data: subs } = await sb.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth").eq("kind", "helper").eq("user_id", h.user_id).gt("expires_at", nowIso);
      out.helpers++;
      await sendAll(sb, subs || [], helperMessage(c), push, out);
    }
  }
  return out;
}
