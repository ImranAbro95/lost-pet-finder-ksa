import { LIMITS, limitError, roundRowPin, shortEndpoint } from "./guard.js";
// v1.25 reunion stories (B008): the consent wording version stored with each story (i18n storyConsent; schema.sql section 23).
export const STORY_CONSENT = "story-2026-12-09";
export const STORY_LIMITS = { min: 10, max: 400, perDay: 5 };
// Data layer. Two stores with the same methods:
//  - SupabaseStore: the real, shared database (when config.js has the Supabase keys)
//  - DemoStore (demo-store.js, loaded only without a database): saves everything in this browser only, so the site can be tried before going live.

// v1.51 (B20261231165401): the database library is served by the site itself (vendor/), never from an outside CDN.
const SUPABASE_ESM = new URL("vendor/supabase-js-2.45.4.esm.js", import.meta.url).href;

export async function openStore(cfg) {
  if (cfg && cfg.supabaseUrl && cfg.supabaseAnonKey) {
    const store = new SupabaseStore(cfg);
    await store.init();
    return store;
  }
  // v1.41 (B20261214195307): the demo store and its example posts load only when there is no database (never on the live site).
  const { DemoStore } = await import("./demo-store.js");
  const demo = new DemoStore();
  await demo.init();
  return demo;
}

/* ---------------- Supabase ---------------- */
class SupabaseStore {
  constructor(cfg) { this.cfg = cfg; this.demo = false; this.uid = null; }

  async init() {
    const { createClient } = await import(SUPABASE_ESM);
    // PKCE flow: Google sends people back with ?code=... in the query string, which does not clash with the
    // site's #page addresses (the older token-in-#hash flow did, and sign-in was silently lost).
    this.sb = createClient(this.cfg.supabaseUrl, this.cfg.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" }
    });
    const q = new URLSearchParams(location.search);
    this.authError = q.get("error_description") || q.get("error") || null;
    const returning = q.has("code") || !!this.authError;
    const { data } = await this.sb.auth.getSession();
    if (data && data.session) { this.uid = data.session.user.id; this.email = data.session.user.email || null; }
    this.justSignedIn = returning && !!this.uid;
    if (returning) { try { history.replaceState(null, "", location.pathname + (location.hash || "")); } catch (e) { /* optional */ } }
  }

  // Browsing is open to everyone; posting, messaging and marking need a signed-in account.
  async ensureUser() {
    if (this.uid) return this.uid;
    throw loginError();
  }

  async signInGoogle(returnHash) {
    const { error } = await this.sb.auth.signInWithOAuth({ provider: "google",
      options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: "select_account" } } });
    if (error) throw error;
  }
  async signOut() { await this.sb.auth.signOut(); this.uid = null; this.email = null; this._profile = null; }

  async getProfile(force) {
    if (!this.uid) return null;
    if (this._profile && !force) return this._profile;
    const { data } = await this.sb.from("profiles").select("*").eq("user_id", this.uid).maybeSingle();
    this._profile = data || null;
    return this._profile;
  }
  // v1.36: also records which country's notice was shown (schema.sql section 28).
  async acceptPrivacy(version, adult, country) {
    const { error } = await this.sb.rpc("accept_privacy", { notice_version: version, adult, country: country || null });
    if (error) throw error;
    return this.getProfile(true);
  }
  async myConsents() {
    const { data } = await this.sb.from("consents").select("purpose,version,given_at,withdrawn_at,ref_table,ref_id,notice_country").order("given_at", { ascending: false });
    return data || [];
  }
  async addConsent(purpose) {
    const { error } = await this.sb.from("consents").insert({ user_id: this.uid, purpose, version: "post" });
    if (error) throw error;
  }
  // Withdraw consent to show a WhatsApp number: removes it from all my posts and records the withdrawal (schema.sql section 13).
  async withdrawWhatsapp() {
    const { error } = await this.sb.rpc("withdraw_whatsapp");
    if (error) throw error;
  }
  async logPrivacy(action, detail) { try { await this.sb.rpc("log_privacy", { act: action, info: detail || null }); } catch (e) { /* best effort */ } }

  // PDPL right to a copy: everything we hold about this person, as one JSON file.
  async exportMyData() {
    const q = (tbl, sel = "*") => this.sb.from(tbl).select(sel);
    const [profile, consents, cases, messages, marks, reports, sightings] = await Promise.all([
      q("profiles").eq("user_id", this.uid).maybeSingle(), q("consents"), q("cases").eq("owner_id", this.uid), q("messages"), q("marks"),
      q("flags", "case_id, message_id, reason, created_at").eq("reporter_id", this.uid),
      q("sightings", "case_id, area, seen_at, note, lat, lng, hidden, created_at").eq("reporter_id", this.uid)]);
    // Photo fingerprints of my own posts (schema.sql section 7); reports I sent (section 17).
    const ids = (cases.data || []).map(c => c.id);
    const vectors = ids.length ? await q("photo_vectors", "case_id, photo_index, crop, model, v, created_at").in("case_id", ids) : { data: [] };
    const st = await q("reunion_stories", "case_id, story, show_photo, consent_version, created_at").eq("owner_id", this.uid); // v1.25
    const boost = await q("boost_marks", "case_id, tapped, answered"); // v1.39: only my own rows are readable
    const alerts = await this.exportAlerts(); // v1.48: alert choices, push address shortened (Compliance condition g)
    const more = await this.exportMore(); // v1.18: care requests and offers, adoption, chats, suggested places, ratings, item reports
    await this.logPrivacy("export");
    return { ...alerts, exported_at: new Date().toISOString(), account: { id: this.uid, email: this.email },
      profile: profile.data, consents: consents.data, posts: cases.data, messages: messages.data, match_marks: marks.data,
      reports_sent: reports.data || [], sightings_sent: sightings.data || [], photo_fingerprints: vectors.data || [], reunion_stories: st.data || [], boost_test: boost.data || [], ...more };
  }
  async _removeMyPhotos(urls) {
    const marker = "/pet-photos/";
    const paths = (urls || []).map(u => { const i = String(u).indexOf(marker); return i >= 0 ? decodeURIComponent(u.slice(i + marker.length)) : null; })
      .filter(p => p && p.startsWith(this.uid + "/"));
    if (paths.length) await this.sb.storage.from("pet-photos").remove(paths);
  }
  // PDPL right to destruction: photos first (files), then the account and everything linked to it.
  async deleteMyAccount() {
    const { data: files } = await this.sb.storage.from("pet-photos").list(this.uid, { limit: 1000 });
    if (files && files.length) await this.sb.storage.from("pet-photos").remove(files.map(f => `${this.uid}/${f.name}`));
    const { error } = await this.sb.rpc("delete_my_account");
    if (error) throw error;
    await this.signOut();
  }

  /* ---- admin (allowed only for profiles with is_admin = true, enforced by the database) ---- */
  /* ---- v1.47 verified partners (invite-only; the database checks who may do what) ---- */
  async partnerBadges() { const { data, error } = await this.sb.rpc("partner_badges"); if (error) throw error; return data || []; }
  async createPartnerInvite() { const { data, error } = await this.sb.rpc("create_partner_invite"); if (error) throw error; return data; }
  async acceptPartnerInvite(token, org) { await this.ensureUser(); const { error } = await this.sb.rpc("accept_partner_invite", { p_token: token, p_org: org || null }); if (error) throw error; this._profile = null; }
  async endPartner(uid) { const { error } = await this.sb.rpc("end_partner", { p_user: uid }); if (error) throw error; this._profile = null; }
  async listPartners() { const { data, error } = await this.sb.rpc("list_partners"); if (error) throw error; return data || []; }
  /* ---- v1.48 match alerts and neighbour helpers (schema.sql v1.48) ---- */
  async pushKey() { const { data, error } = await this.sb.rpc("push_public_key"); if (error) throw error; return data || ""; }
  async myPushSubs() { if (!this.uid) return []; const { data, error } = await this.sb.from("push_subscriptions").select("id, kind, case_id, created_at, expires_at").eq("user_id", this.uid); if (error) throw error; return data || []; }
  async addPushSub(kind, caseId, s) {
    await this.ensureUser();
    let d = this.sb.from("push_subscriptions").delete().eq("user_id", this.uid).eq("kind", kind).eq("endpoint", s.endpoint); d = caseId ? d.eq("case_id", caseId) : d.is("case_id", null);
    const r = await d; if (r.error) throw r.error;
    const { error } = await this.sb.from("push_subscriptions").insert({ user_id: this.uid, kind, case_id: caseId || null, endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth }); if (error) throw error;
  }
  async removePushSubs(kind, caseId) { let d = this.sb.from("push_subscriptions").delete().eq("user_id", this.uid).eq("kind", kind); if (caseId) d = d.eq("case_id", caseId); const { error } = await d; if (error) throw error; }
  async getHelper() { if (!this.uid) return null; const { data, error } = await this.sb.from("helper_choices").select("districts, species, created_at, expires_at").eq("user_id", this.uid).maybeSingle(); if (error) throw error; return data; }
  async saveHelper({ districts, species }) { await this.ensureUser(); const { error } = await this.sb.from("helper_choices").upsert({ user_id: this.uid, city: "riyadh", districts, species }, { onConflict: "user_id" }); if (error) throw error; }
  async removeHelper() { const a = await this.sb.from("helper_choices").delete().eq("user_id", this.uid); if (a.error) throw a.error; await this.removePushSubs("helper", null); }
  async renewAlerts() { const { error } = await this.sb.rpc("renew_alerts"); if (error) throw error; }
  async alertCounts() { const { data, error } = await this.sb.rpc("alert_counts"); if (error) throw error; return data || {}; }
  async listFlags() {
    // A reported private message comes with its text and sender (moderators may read reported messages only).
    const { data, error } = await this.sb.from("flags").select("*, message:messages(body, from_id, created_at)").order("created_at", { ascending: false }).limit(200);
    if (error) throw error;
    return data || [];
  }
  async clearFlag(id) { await this.sb.from("flags").delete().eq("id", id); }
  async listHidden() {
    const { data } = await this.sb.from("cases").select("*").eq("status", "hidden").order("created_at", { ascending: false }).limit(200);
    return data || [];
  }
  // Removal log (schema.sql section 16): the database writes a line whenever a moderator hides a post or shows it again.
  // Posts the database held for review (schema.sql section 18): only moderators and their owners can read them.
  async listHeld() {
    const { data, error } = await this.sb.from("cases").select("*").not("held_for", "is", null).neq("status", "hidden").order("created_at", { ascending: false }).limit(200);
    if (error) throw error;
    return data || [];
  }
  async listRemovalLog() {
    const { data, error } = await this.sb.from("moderation_log").select("at, case_id, action, reason").order("at", { ascending: false }).limit(200);
    if (error) throw error;
    return data || [];
  }
  async setBlocked(userId, blocked) {
    const { error } = await this.sb.from("profiles").update({ blocked }).eq("user_id", userId);
    if (error) throw error;
  }
  // v1.22 administrator dashboard (schema.sql section 21: each function refuses non-administrators; no message text).
  async adminOverview() { const { data, error } = await this.sb.rpc("admin_overview"); if (error) throw error; return data || {}; }
  async adminUsers() { return this._rows(this.sb.rpc("admin_users")); }
  async adminActivity(userId, max = 200) { return this._rows(this.sb.rpc("admin_activity", { p_user: userId || null, max_rows: max })); }

  async listCases({ kind, species, city, limit = 300 } = {}) {
    let q = this.sb.from("cases").select("*").eq("status", "open").is("held_for", null).order("created_at", { ascending: false }).limit(limit);
    if (kind) q = q.eq("kind", kind);
    if (species) q = q.eq("species", species);
    if (city) q = q.eq("city", city);
    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  }

  async countReunited() {
    const { count, error } = await this.sb.from("cases").select("id", { count: "exact", head: true }).eq("status", "reunited");
    return error ? 0 : (count || 0);
  }

  /* ---- v1.25 reunion stories (schema.sql section 23): public only while the post is reunited and not held ---- */
  async listStories(limit = 6) {
    const { data, error } = await this.sb.from("reunion_stories")
      .select("case_id, story, show_photo, created_at, case:cases(id, kind, species, pet_name, breed, city, district, photos, status, held_for)")
      .order("created_at", { ascending: false }).limit(limit + 10);
    if (error) return [];
    return (data || []).filter(s => s.case && s.case.status === "reunited" && !s.case.held_for).slice(0, limit);
  }
  async getStory(caseId) {
    const { data, error } = await this.sb.from("reunion_stories").select("case_id, owner_id, story, show_photo, consent_version, created_at").eq("case_id", caseId).maybeSingle();
    if (error) return null;
    return data || null;
  }
  async addStory(caseId, { story, show_photo, consent }) {
    await this.ensureUser();
    if (!consent) throw new Error("story_consent");
    const { error } = await this.sb.from("reunion_stories").insert({ case_id: caseId, story, show_photo: !!show_photo, consent_version: STORY_CONSENT });
    if (error) throw error;
  }
  async removeStory(caseId) { const { error } = await this.sb.from("reunion_stories").delete().eq("case_id", caseId); if (error) throw error; }

  // v1.39 "Boost (coming soon)" price test (schema.sql section 29). boostState is null while the test is off.
  async boostState(caseId) { const { data, error } = await this.sb.rpc("boost_state", { p_case: caseId }); if (error) throw error; return data || null; }
  async boostTap(caseId) { await this.ensureUser(); const { error } = await this.sb.rpc("boost_tap", { p_case: caseId }); if (error) throw error; }
  async boostAnswer(caseId, country, prices) {
    await this.ensureUser();
    const { error } = await this.sb.rpc("boost_answer", { p_case: caseId, p_country: country, p_prices: prices }); if (error) throw error;
  }

  async getCase(id) {
    const { data, error } = await this.sb.from("cases").select("*").eq("id", id).maybeSingle();
    if (error) throw error;
    return data;
  }

  async myCases() {
    if (!this.uid) return [];
    const { data, error } = await this.sb.from("cases").select("*").eq("owner_id", this.uid).order("created_at", { ascending: false });
    if (error) throw error;
    return data || [];
  }

  async uploadPhoto(blob) {
    const uid = await this.ensureUser();
    const path = `${uid}/${crypto.randomUUID()}.jpg`;
    const { error } = await this.sb.storage.from("pet-photos").upload(path, blob, { contentType: "image/jpeg", upsert: false });
    // v1.27: over 20 uploads a day or 80 files in all (schema.sql section 24) the storage row rule refuses: show the daily-limit text.
    if (error) throw /row-level security|violates row|unauthorized/i.test(String(error.message || error.error || "")) ? limitError("photos") : error;
    return this.sb.storage.from("pet-photos").getPublicUrl(path).data.publicUrl;
  }

  // How many posts I made today (the database allows LIMITS.posts): posts of the last 24 hours, or today's creation counter,
  // which also counts posts that were deleted again (schema.sql section 18).
  async postsToday() {
    if (!this.uid) return 0;
    const since = new Date(Date.now() - 864e5).toISOString();
    const { count } = await this.sb.from("cases").select("id", { count: "exact", head: true }).eq("owner_id", this.uid).gte("created_at", since);
    const p = await this.getProfile(true).catch(() => null);
    const made = p && p.quota_day === new Date().toISOString().slice(0, 10) ? (p.posts_quota || 0) : 0;
    return Math.max(count || 0, made);
  }
  async removePhotos(urls) { try { await this._removeMyPhotos(urls); } catch (e) { /* the monthly clean-up removes leftovers */ } }

  async createCase(row) {
    await this.ensureUser();
    const { data, error } = await this.sb.from("cases").insert(roundRowPin(row)).select("id").single();
    if (error) throw error;
    return data.id;
  }

  async updateCase(id, patch) {
    const { error } = await this.sb.from("cases").update(roundRowPin(patch)).eq("id", id);
    if (error) throw error;
  }

  async deleteCase(id) {
    const c = await this.getCase(id);
    if (c && c.owner_id === this.uid) { try { await this._removeMyPhotos(c.photos); } catch (e) { /* files are also cleaned by the admin tool */ } }
    const { error } = await this.sb.from("cases").delete().eq("id", id);
    if (error) throw error;
    await this.logPrivacy("delete_post", id);
  }

  async getMarks(caseId) {
    if (!this.uid) return {};
    const { data, error } = await this.sb.from("marks").select("other_id,state").eq("case_id", caseId);
    if (error) throw error;
    const out = {};
    (data || []).forEach(m => { out[m.other_id] = m.state; });
    return out;
  }

  async setMark(caseId, otherId, state) {
    const uid = await this.ensureUser();
    if (!state) {
      const { error } = await this.sb.from("marks").delete().match({ owner_id: uid, case_id: caseId, other_id: otherId });
      if (error) throw error;
      return;
    }
    const { error } = await this.sb.from("marks").upsert(
      { owner_id: uid, case_id: caseId, other_id: otherId, state, updated_at: new Date().toISOString() },
      { onConflict: "owner_id,case_id,other_id" });
    if (error) throw error;
  }

  async sendMessage(caseId, toId, body) {
    await this.ensureUser();
    const { error } = await this.sb.from("messages").insert({ case_id: caseId, to_id: toId, body });
    if (error) throw error;
  }

  async myMessages() {
    if (!this.uid) return [];
    const { data, error } = await this.sb.from("messages").select("*").order("created_at", { ascending: false }).limit(300);
    if (error) throw error;
    return data || [];
  }

  /* ---- photo fingerprints (AI matching) ---- */
  async getVectors(caseId) {
    const { data, error } = await this.sb.from("photo_vectors").select("photo_index,crop,model,v").eq("case_id", caseId).limit(200);
    if (error) return [];
    return (data || []).map(r => ({ ...r, v: typeof r.v === "string" ? JSON.parse(r.v) : r.v }));
  }

  async saveVectors(theCase, rows) {
    if (!rows.length) return;
    const body = rows.map(r => ({ case_id: theCase.id, kind: theCase.kind, species: theCase.species, photo_index: r.photo_index,
      crop: r.crop, model: r.model, v: "[" + r.v.join(",") + "]" }));
    const { error } = await this.sb.from("photo_vectors").upsert(body, { onConflict: "case_id,photo_index,crop,model" });
    if (error) throw error;
  }

  // Best similarity per case of the wanted kind, for fingerprints of one model.
  async searchVectors(vectors, wantKind, species, model) {
    const best = {};
    for (const r of vectors.slice(0, 8)) {
      const { data, error } = await this.sb.rpc("match_photos", { query: "[" + r.v.join(",") + "]", want_kind: wantKind, want_species: species, model_name: model, max_results: 25 });
      if (error) continue;
      (data || []).forEach(x => { if (!(best[x.case_id] >= x.similarity)) best[x.case_id] = x.similarity; });
    }
    return best;
  }

  /* ---- "I saw this pet" sightings (schema.sql section 18): read by the sender, the post owner and moderators only ---- */
  async addSighting(caseId, s) {
    await this.ensureUser();
    const { error } = await this.sb.from("sightings").insert({ case_id: caseId, area: s.area, seen_at: s.seen_at, note: s.note || null, lat: s.lat ?? null, lng: s.lng ?? null });
    if (error) throw error;
  }
  async listSightings(caseId) {
    if (!this.uid) return [];
    const { data, error } = await this.sb.from("sightings").select("*").eq("case_id", caseId).order("seen_at", { ascending: false }).limit(200);
    if (error) throw error;
    return data || [];
  }
  // v1.44 (B20261227215404): the owner shows one sighting's area, date and rounded point on the post (database checks it all).
  async useSighting(id) { const { error } = await this.sb.rpc("use_sighting", { p_sighting: id }); if (error) throw error; }
  async clearSeenAgain(caseId) { const { error } = await this.sb.rpc("clear_seen_again", { p_case: caseId }); if (error) throw error; }
  async hideSighting(id) { const { error } = await this.sb.from("sightings").update({ hidden: true }).eq("id", id); if (error) throw error; }
  async deleteSighting(id) { const { error } = await this.sb.from("sightings").delete().eq("id", id); if (error) throw error; }
  // Sightings other people sent about my posts (for the "new since your last visit" badge).
  async sightingsForMe(caseIds) {
    if (!this.uid || !caseIds.length) return [];
    const { data } = await this.sb.from("sightings").select("id, case_id, created_at").in("case_id", caseIds).eq("hidden", false).neq("reporter_id", this.uid).limit(500);
    return data || [];
  }

  async flag(caseId, reason, messageId) {
    await this.ensureUser();
    const row = { case_id: caseId, reason };
    if (messageId) row.message_id = messageId; // "Report this message" (only messages sent to you)
    const { error } = await this.sb.from("flags").insert(row);
    if (error) throw error;
  }

  /* ---- v1.18: Pet care, Adoption, chats, Vets & health (schema.sql section 19). The database checks every rule again. ---- */
  async _rows(q) { const { data, error } = await q; if (error) throw error; return data || []; }
  async _one(q) { const { data, error } = await q.maybeSingle(); if (error) throw error; return data || null; }
  async _rpc(fn, args) { const { error } = await this.sb.rpc(fn, args); if (error) throw error; }
  _since(ms) { return new Date(Date.now() - ms).toISOString(); }
  async listCare({ species, city } = {}) {
    let q = this.sb.from("care_requests").select("*").eq("status", "open").is("held_for", null).gte("end_date", new Date().toISOString().slice(0, 10)).order("start_date").limit(300);
    if (species) q = q.eq("species", species); if (city) q = q.eq("city", city);
    return this._rows(q);
  }
  async getCare(id) { return this._one(this.sb.from("care_requests").select("*").eq("id", id)); }
  async myCare() { return this.uid ? this._rows(this.sb.from("care_requests").select("*").eq("owner_id", this.uid).order("created_at", { ascending: false })) : []; }
  async careOpenCount() { if (!this.uid) return 0; const { count } = await this.sb.from("care_requests").select("id", { count: "exact", head: true }).eq("owner_id", this.uid).in("status", ["open", "matched"]); return count || 0; }
  async createCare(row) { await this.ensureUser(); const { data, error } = await this.sb.from("care_requests").insert({ ...row, acks: true }).select("id").single(); if (error) throw error; return data.id; }
  async deleteCare(id) { const { error } = await this.sb.from("care_requests").delete().eq("id", id); if (error) throw error; }
  async offerCare(requestId, note) { await this.ensureUser(); const { error } = await this.sb.from("care_offers").insert({ request_id: requestId, note, acks: true }); if (error) throw error; }
  async listOffers(requestId) { return this.uid ? this._rows(this.sb.from("care_offers").select("*").eq("request_id", requestId).order("created_at")) : []; }
  async myOffers() { return this.uid ? this._rows(this.sb.from("care_offers").select("*").eq("helper_id", this.uid).order("created_at", { ascending: false })) : []; }
  async offersToday() { if (!this.uid) return 0; const { count } = await this.sb.from("care_offers").select("id", { count: "exact", head: true }).eq("helper_id", this.uid).gte("created_at", this._since(864e5)); return count || 0; }
  async acceptOffer(offerId) { await this._rpc("accept_care_offer", { p_offer: offerId }); }
  async finishCare(id, done, note) { await this._rpc("finish_care", { p_request: id, p_done: !!done, p_note: note || null }); }

  async listAdopt({ species, city } = {}) {
    let q = this.sb.from("adoption_listings").select("*").eq("status", "open").is("held_for", null).order("created_at", { ascending: false }).limit(300);
    if (species) q = q.eq("species", species); if (city) q = q.eq("city", city);
    return this._rows(q);
  }
  async getAdopt(id) { return this._one(this.sb.from("adoption_listings").select("*").eq("id", id)); }
  async myAdopt() { return this.uid ? this._rows(this.sb.from("adoption_listings").select("*").eq("owner_id", this.uid).order("created_at", { ascending: false })) : []; }
  async listingsThisMonth() {
    if (!this.uid) return 0;
    const month = new Date().toISOString().slice(0, 7) + "-01";
    const { count } = await this.sb.from("adoption_listings").select("id", { count: "exact", head: true }).eq("owner_id", this.uid).gte("created_at", month);
    const p = await this.getProfile(true).catch(() => null);
    return Math.max(count || 0, p && String(p.adopt_month || "") === month ? (p.adopt_quota || 0) : 0);
  }
  async createAdopt(row) { await this.ensureUser(); const { data, error } = await this.sb.from("adoption_listings").insert({ ...row, acks: true }).select("id").single(); if (error) throw error; return data.id; }
  async deleteAdopt(id) {
    const x = await this.getAdopt(id);
    if (x && x.owner_id === this.uid) { try { await this._removeMyPhotos(x.photos); } catch (e) { /* the daily clean-up removes them */ } }
    const { error } = await this.sb.from("adoption_listings").delete().eq("id", id); if (error) throw error;
  }
  async applyAdopt(listingId, a) { await this.ensureUser(); const { error } = await this.sb.from("adoption_applications").insert({ listing_id: listingId, ...a, acks: true }); if (error) throw error; }
  async listApps(listingId) { return this.uid ? this._rows(this.sb.from("adoption_applications").select("*").eq("listing_id", listingId).order("created_at")) : []; }
  async myApps() { return this.uid ? this._rows(this.sb.from("adoption_applications").select("*").eq("applicant_id", this.uid).order("created_at", { ascending: false })) : []; }
  async appsToday() { if (!this.uid) return 0; const { count } = await this.sb.from("adoption_applications").select("id", { count: "exact", head: true }).eq("applicant_id", this.uid).gte("created_at", this._since(864e5)); return count || 0; }
  async chooseApp(appId) { await this._rpc("choose_adopter", { p_app: appId }); }
  async finishAdopt(id, adopted) { await this._rpc("finish_adoption", { p_listing: id, p_adopted: !!adopted }); }

  // Private two-person chat (kind "care" or "adoption"); only the two people can read it.
  async chat(kind, id) { return this.uid ? this._rows(this.sb.from("pair_messages").select("*").eq(kind === "care" ? "care_id" : "adoption_id", id).order("created_at")) : []; }
  async sendChat(kind, id, toId, body, pin) {
    await this.ensureUser();
    const row = { [kind === "care" ? "care_id" : "adoption_id"]: id, to_id: toId, body, lat: pin ? pin.lat : null, lng: pin ? pin.lng : null };
    const { error } = await this.sb.from("pair_messages").insert(row); if (error) throw error;
  }

  async listVetPlaces() { return this._rows(this.sb.from("vet_places").select("id,name,name_ar,type,city,district,lat,lng,phone,hours,open24,status").eq("status", "approved").limit(1000)); }
  async suggestVet(row) { await this.ensureUser(); const { error } = await this.sb.from("vet_places").insert(row); if (error) throw error; }
  async listRatings() { return this._rows(this.sb.from("vet_ratings").select("id,place_id,user_id,stars,comment,held_for,updated_at").limit(5000)); }
  async rateVet(placeId, stars, comment) {
    await this.ensureUser();
    const { error } = await this.sb.from("vet_ratings").upsert({ place_id: placeId, user_id: this.uid, stars, comment: comment || null }, { onConflict: "place_id,user_id" });
    if (error) throw error;
  }
  async deleteRating(placeId) { const { error } = await this.sb.from("vet_ratings").delete().eq("place_id", placeId).eq("user_id", this.uid); if (error) throw error; }
  async reportItem(kind, id, reason) { await this.ensureUser(); const { error } = await this.sb.from("item_reports").insert({ item_kind: kind, item_id: String(id), reason: String(reason).slice(0, 300) || "unspecified" }); if (error) throw error; }

  // Moderation (moderators only; the database enforces it).
  async listMoreModeration() {
    const held = t => this._rows(this.sb.from(t).select("*").not("held_for", "is", null).neq("status", "hidden").limit(200));
    const [care, offers, adopt, apps, reused, ratings, places, reports] = await Promise.all([held("care_requests"), held("care_offers"), held("adoption_listings"), held("adoption_applications"),
      this._rows(this.sb.from("adoption_listings").select("*").eq("photo_reused", true).neq("status", "hidden").limit(200)),
      this._rows(this.sb.from("vet_ratings").select("*").not("held_for", "is", null).limit(200)),
      this._rows(this.sb.from("vet_places").select("*").eq("status", "pending").limit(200)),
      this._rows(this.sb.from("item_reports").select("*").order("created_at", { ascending: false }).limit(200))]);
    const chatIds = reports.filter(r => r.item_kind === "chat").map(r => r.item_id);
    const chats = chatIds.length ? await this._rows(this.sb.from("pair_messages").select("id,body,from_id,created_at").in("id", chatIds)) : [];
    const sightIds = reports.filter(r => r.item_kind === "sighting").map(r => r.item_id);
    const sights = sightIds.length ? await this._rows(this.sb.from("sightings").select("id,case_id,reporter_id,area,note,created_at").in("id", sightIds)) : [];
    return { care, offers, adopt, apps, reused, ratings, places, reports, chats, sights };
  }
  async modRelease(kind, id) {
    if (kind === "rating") return this._rows(this.sb.from("vet_ratings").update({ held_for: null }).eq("id", id));
    if (kind === "reused") return this._rows(this.sb.from("adoption_listings").update({ photo_reused: false }).eq("id", id));
    return this._rows(this.sb.from(MOD_TABLES[kind]).update({ held_for: null }).eq("id", id));
  }
  async modHide(kind, id) {
    if (kind === "rating") return this._rows(this.sb.from("vet_ratings").delete().eq("id", id));
    return this._rows(this.sb.from(MOD_TABLES[kind === "reused" ? "adopt" : kind]).update({ status: "hidden" }).eq("id", id));
  }
  async modPlace(id, approve) { return this._rows(this.sb.from("vet_places").update({ status: approve ? "approved" : "rejected" }).eq("id", id)); }
  async clearItemReport(id) { return this._rows(this.sb.from("item_reports").delete().eq("id", id)); }

  // "Download my data": everything of mine in the v1.18 tables.
  async exportAlerts() {
    const [subs, helper] = await Promise.all([this.sb.from("push_subscriptions").select("kind, case_id, endpoint, created_at, expires_at").eq("user_id", this.uid),
      this.sb.from("helper_choices").select("city, districts, species, created_at, expires_at").eq("user_id", this.uid).maybeSingle()]);
    return { alerts_on_devices: (subs.data || []).map(s => ({ ...s, endpoint: shortEndpoint(s.endpoint) })), neighbour_helper: helper.data || null };
  }
  async exportMore() {
    const me = this.uid, q = (t, sel = "*") => this.sb.from(t).select(sel);
    const [care, offers, adopt, apps, chats, places, ratings, reports] = await Promise.all([q("care_requests").eq("owner_id", me), q("care_offers").eq("helper_id", me),
      q("adoption_listings").eq("owner_id", me), q("adoption_applications").eq("applicant_id", me), q("pair_messages"),
      q("vet_places").eq("suggested_by", me), q("vet_ratings").eq("user_id", me), q("item_reports", "item_kind, item_id, reason, created_at").eq("reporter_id", me)]);
    return { care_requests: care.data || [], care_offers_sent: offers.data || [], adoption_listings: adopt.data || [], adoption_applications_sent: apps.data || [],
      care_and_adoption_chats: chats.data || [], vet_places_suggested: places.data || [], vet_ratings: ratings.data || [], item_reports_sent: reports.data || [] };
  }
}
const MOD_TABLES = { care: "care_requests", offer: "care_offers", adopt: "adoption_listings", app: "adoption_applications" };

export function loginError() { const e = new Error("Sign in first"); e.code = "login"; return e; }


// Resize an image file in the browser before upload (keeps photos small and quick on mobile data).
export async function shrink(file, maxSide = 1280, quality = 0.8) {
  let bmp;
  try { bmp = await createImageBitmap(file); }
  catch (e) {
    bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  }
  const w = bmp.width, h = bmp.height, k = Math.min(1, maxSide / Math.max(w, h));
  const cv = document.createElement("canvas");
  cv.width = Math.round(w * k); cv.height = Math.round(h * k);
  cv.getContext("2d").drawImage(bmp, 0, 0, cv.width, cv.height);
  // v1.27: the photo bucket takes files up to 1 MB, so lower the quality (then the size) until the photo is under 900 KB.
  let out = await new Promise(res => cv.toBlob(res, "image/jpeg", quality));
  for (let q = quality - 0.15, n = 0; out && out.size > SHRINK_MAX && n < 6; q -= 0.15, n++) {
    if (q < 0.4) { q = 0.6; const s = cv.width > 640 ? 0.75 : 1, c2 = document.createElement("canvas"); c2.width = Math.round(cv.width * s); c2.height = Math.round(cv.height * s);
      c2.getContext("2d").drawImage(cv, 0, 0, c2.width, c2.height); cv.width = c2.width; cv.height = c2.height; cv.getContext("2d").drawImage(c2, 0, 0); }
    out = await new Promise(res => cv.toBlob(res, "image/jpeg", q));
  }
  return out;
}
export const SHRINK_MAX = 900 * 1024;
