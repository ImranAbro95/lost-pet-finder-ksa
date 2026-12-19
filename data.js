import { LIMITS, limitError, phoneError, dupError, rowHasPhone, hasPhone, edgeDigits, screenRow, SCREEN_FIELDS, screenMore, screenText, textsHavePhone, MORE_SPECIES, MORE_LIMITS, roundRowPin } from "./guard.js";
// v1.25 reunion stories (B008): the consent wording version stored with each story (i18n storyConsent; schema.sql section 23).
export const STORY_CONSENT = "story-2026-12-09";
export const STORY_LIMITS = { min: 10, max: 400, perDay: 5 };
// Data layer. Two stores with the same methods:
//  - SupabaseStore: the real, shared database (when config.js has the Supabase keys)
//  - DemoStore: saves everything in this browser only, so the site can be tried before going live.

const SUPABASE_ESM = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm";

export async function openStore(cfg) {
  if (cfg && cfg.supabaseUrl && cfg.supabaseAnonKey) {
    const store = new SupabaseStore(cfg);
    await store.init();
    return store;
  }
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
    const more = await this.exportMore(); // v1.18: care requests and offers, adoption, chats, suggested places, ratings, item reports
    await this.logPrivacy("export");
    return { exported_at: new Date().toISOString(), account: { id: this.uid, email: this.email },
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

function loginError() { const e = new Error("Sign in first"); e.code = "login"; return e; }

/* ---------------- Demo (this browser only) ---------------- */
const KEY = "lpf-demo-v1";

class DemoStore {
  constructor() { this.demo = true; this.uid = null; this.email = null; }

  async init() {
    try { this.uid = localStorage.getItem("lpf-demo-user"); } catch (e) { this.uid = null; }
    this.email = this.uid ? "demo.user@gmail.com" : null;
    this.db = this._load();
    if (!this.db) {
      this.db = { cases: exampleCases(), marks: {}, messages: [], flags: [] };
      this._save();
    }
    this.db.sightings = this.db.sightings || [];
    this.db.stories = this.db.stories || []; // v1.25
    // Browsers that saved the example posts before v1.17 get their Arabic wording too.
    const ex = exampleCases();
    this.db.cases.forEach(c => { const e = c.example && ex.find(x => x.id === c.id); if (e && !c.ar) c.ar = e.ar; });
  }
  // Today's creation counters (number and date only), like the profile counters in schema.sql section 18.
  _quota() {
    const day = new Date().toISOString().slice(0, 10);
    if (!this.db.quota || this.db.quota.day !== day) this.db.quota = { day, posts: 0, sightings: 0 };
    return this.db.quota;
  }
  _load() { try { const s = localStorage.getItem(KEY); return s ? JSON.parse(s) : null; } catch (e) { return null; } }
  _save() { try { localStorage.setItem(KEY, JSON.stringify(this.db)); } catch (e) { /* storage full or blocked: keep in memory */ } }

  async ensureUser() { if (this.uid) return this.uid; throw loginError(); }
  async signInGoogle() { this.uid = "demo-me"; this.email = "demo.user@gmail.com"; try { localStorage.setItem("lpf-demo-user", this.uid); } catch (e) { /* optional */ } }
  async signOut() { this.uid = null; this.email = null; try { localStorage.removeItem("lpf-demo-user"); } catch (e) { /* optional */ } }
  async getProfile() { return this.uid ? (this.db.profile || null) : null; }
  async acceptPrivacy(version, adult, country) {
    if (!adult) throw new Error("adult");
    const at = new Date().toISOString(), c = ["sa", "ae", "pk"].includes(country) ? country : null;
    this.db.profile = { user_id: this.uid, privacy_version: version, accepted_at: at, is_adult: true, is_admin: true, blocked: false, notice_country: c };
    this.db.consents = (this.db.consents || []).concat(["privacy_notice", "terms", "adult"].map(p => ({ purpose: p, version, given_at: at, withdrawn_at: null, notice_country: c })));
    this._save(); return this.db.profile;
  }
  async myConsents() { return (this.db.consents || []).slice().reverse(); }
  async addConsent(purpose) { this.db.consents = (this.db.consents || []).concat([{ purpose, version: "post", given_at: new Date().toISOString(), withdrawn_at: null }]); this._save(); }
  // v1.36, same as the database (schema.sql section 28): publishing writes its own consent row, linked to the post, with the
  // notice version and country the person accepted. Called inside createCase/updateCase/createCare/createAdopt, never by pages.
  _postConsent(purpose, refTable, refId) {
    const p = this.db.profile || {};
    this.db.consents = (this.db.consents || []).concat([{ purpose, version: p.privacy_version || "unknown", given_at: new Date().toISOString(), withdrawn_at: null,
      ref_table: refTable, ref_id: refId, notice_country: p.notice_country || null }]);
  }
  async withdrawWhatsapp() {
    const at = new Date().toISOString();
    this.db.cases.filter(c => c.owner_id === this.uid).forEach(c => { c.public_whatsapp = null; });
    (this.db.consents || []).forEach(c => { if (c.purpose === "public_whatsapp" && !c.withdrawn_at) c.withdrawn_at = at; });
    this._save();
  }
  async logPrivacy() { /* demo: nothing to log */ }
  async exportMyData() {
    const posts = this.db.cases.filter(c => c.owner_id === this.uid);
    const sightings_sent = (this.db.sightings || []).filter(x => x.reporter_id === this.uid)
      .map(({ case_id, area, seen_at, note, lat, lng, hidden, created_at }) => ({ case_id, area, seen_at, note, lat, lng, hidden, created_at }));
    return { exported_at: new Date().toISOString(), account: { id: this.uid, email: this.email }, profile: this.db.profile || null,
      consents: this.db.consents || [], posts, messages: this.db.messages, match_marks: this.db.marks,
      reports_sent: (this.db.flags || []).filter(f => f.reporter_id === this.uid).map(({ case_id, message_id, reason, created_at }) => ({ case_id, message_id: message_id || null, reason, created_at })),
      sightings_sent, photo_fingerprints: posts.flatMap(c => ((this.db.vectors || {})[c.id] || []).map(v => ({ case_id: c.id, ...v }))),
      reunion_stories: (this.db.stories || []).filter(x => x.owner_id === this.uid).map(({ case_id, story, show_photo, consent_version, created_at }) => ({ case_id, story, show_photo, consent_version, created_at })),
      boost_test: (this.db.boostMarks || []).filter(m => posts.some(c => c.id === m.case_id)), ...this._exportMore() };
  }
  async deleteMyAccount() {
    const mine = new Set(this.db.cases.filter(c => c.owner_id === this.uid).map(c => c.id));
    this.db.sightings = (this.db.sightings || []).filter(x => x.reporter_id !== this.uid && !mine.has(x.case_id));
    this.db.cases = this.db.cases.filter(c => c.owner_id !== this.uid);
    this.db.stories = (this.db.stories || []).filter(x => x.owner_id !== this.uid && !mine.has(x.case_id));
    this.db.boostMarks = (this.db.boostMarks || []).filter(x => !mine.has(x.case_id));
    this.db.messages = []; this.db.marks = {}; this.db.profile = null; this.db.consents = []; this.db.vectors = {};
    this.db.flags = (this.db.flags || []).filter(f => f.reporter_id !== this.uid); // same as delete_my_account() in schema.sql
    this._deleteMore(); // v1.18: care requests and offers, adoption listings and applications, chats, ratings, reports, pending suggestions
    this._save(); await this.signOut();
  }
  async listFlags() {
    return (this.db.flags || []).map((f, i) => {
      const m = f.message_id ? this.db.messages.find(x => x.id === f.message_id) : null;
      return { id: i, created_at: f.created_at || new Date().toISOString(), ...f, message: m ? { body: m.body, from_id: m.from_id, created_at: m.created_at } : null };
    });
  }
  async clearFlag(id) { this.db.flags.splice(id, 1); this._save(); }
  async listHidden() { return this.db.cases.filter(c => c.status === "hidden"); }
  async listHeld() { return this.db.cases.filter(c => c.held_for && c.status !== "hidden"); }
  async listRemovalLog() { return [...(this.db.modlog || [])].reverse(); }
  async setBlocked(userId, blocked) { if (!this._admin()) throw new Error("not_allowed"); this.db.blocked = { ...(this.db.blocked || {}), [userId]: !!blocked }; this._save(); }

  // v1.22 administrator dashboard, built from this browser's demo data (same shape as schema.sql section 21).
  _adminEvents() {
    const db = this._more(), ev = [], add = (at, uid, kind, detail, ref) => { if (at && uid) ev.push({ at, user_id: uid, kind, detail: detail || null, ref: ref || null }); };
    const first = {};
    const seen = (uid, at) => { if (uid && at && (!first[uid] || at < first[uid])) first[uid] = at; };
    this.db.cases.forEach(c => { const at = c.created_at || new Date().toISOString(); seen(c.owner_id, at);
      add(at, c.owner_id, "post_" + c.kind, [c.species, c.city, c.district, c.status].filter(Boolean).join(" · ") + (c.held_for ? " · held: " + c.held_for : ""), c.id); });
    (this.db.messages || []).forEach(m => { seen(m.from_id, m.created_at); add(m.created_at, m.from_id, "message", "to " + String(m.to_id).slice(0, 8), m.case_id); });
    db.chat.forEach(m => { seen(m.from_id, m.created_at); add(m.created_at, m.from_id, "chat", "to " + String(m.to_id).slice(0, 8), m.care_id || m.adoption_id); });
    (this.db.sightings || []).forEach(x => { seen(x.reporter_id, x.created_at); add(x.created_at, x.reporter_id, "sighting", x.area, x.case_id); });
    (this.db.flags || []).forEach(f => { seen(f.reporter_id, f.created_at); add(f.created_at, f.reporter_id, "report", String(f.reason || "").slice(0, 120), f.case_id); });
    db.itemReports.forEach(r => { seen(r.reporter_id, r.created_at); add(r.created_at, r.reporter_id, "report_" + r.item_kind, String(r.reason || "").slice(0, 120), r.item_id); });
    db.care.forEach(r => { seen(r.owner_id, r.created_at); add(r.created_at, r.owner_id, "care_request", [r.species, r.city, r.district, r.status].join(" · "), r.id); });
    db.careOffers.forEach(o => { seen(o.helper_id, o.created_at); add(o.created_at, o.helper_id, "care_offer", o.status, o.request_id); });
    db.adopt.forEach(x => { seen(x.owner_id, x.created_at); add(x.created_at, x.owner_id, "adoption_listing", [x.species, x.city, x.status].join(" · "), x.id); });
    db.adoptApps.forEach(a => { seen(a.applicant_id, a.created_at); add(a.created_at, a.applicant_id, "adoption_application", a.status, a.listing_id); });
    db.vetRatings.forEach(r => { seen(r.user_id, r.updated_at); add(r.updated_at, r.user_id, "rating", r.stars + "★" + (r.held_for ? " · held: " + r.held_for : ""), r.place_id); });
    if (this.uid && this.db.profile) { seen(this.uid, this.db.profile.accepted_at); add(this.db.profile.accepted_at, this.uid, "privacy_accept", this.db.profile.privacy_version); }
    Object.entries(first).forEach(([uid, at]) => add(at, uid, "signup", "google"));
    if (this.uid) add(new Date().toISOString(), this.uid, "signin");
    const email = uid => uid === this.uid ? this.email : uid === "example" ? "examples@example.invalid" : "person-" + String(uid).slice(0, 6) + "@example.invalid";
    return { ev: ev.map(e => ({ ...e, email: email(e.user_id) })).sort((a, b) => (a.at < b.at ? 1 : -1)), first, email };
  }
  async adminOverview() {
    if (!this._admin()) throw new Error("not_allowed");
    const db = this._more(), { ev, first } = this._adminEvents(), now = Date.now(), within = (at, d) => at && now - Date.parse(at) < d * 864e5;
    const users = Object.keys(first), cases = this.db.cases, day = d => new Date(now - d * 864e5).toISOString().slice(0, 10);
    const count = (kind, d) => ev.filter(e => (Array.isArray(kind) ? kind.includes(e.kind) : e.kind === kind) && e.at.slice(0, 10) === d).length;
    return { users: users.length, users_7d: users.filter(u => within(first[u], 7)).length, active_7d: this.uid ? 1 : 0, active_30d: this.uid ? 1 : 0,
      blocked: Object.values(this.db.blocked || {}).filter(Boolean).length, admins: 1,
      lost_open: cases.filter(c => c.kind === "lost" && c.status === "open").length, found_open: cases.filter(c => c.kind === "found" && c.status === "open").length,
      reunited: cases.filter(c => c.status === "reunited").length, posts: cases.length, posts_7d: cases.filter(c => within(c.created_at, 7)).length,
      messages: (this.db.messages || []).length + db.chat.length, messages_7d: ev.filter(e => (e.kind === "message" || e.kind === "chat") && within(e.at, 7)).length,
      sightings: (this.db.sightings || []).length, care_open: db.care.filter(r => ["open", "matched"].includes(r.status)).length,
      adopt_open: db.adopt.filter(x => ["open", "matched"].includes(x.status)).length, adopted: db.adopt.filter(x => x.status === "adopted").length,
      ratings: db.vetRatings.length, reports_open: (this.db.flags || []).length + db.itemReports.length,
      held: cases.filter(c => c.held_for && c.status !== "hidden").length + [db.care, db.careOffers, db.adopt, db.adoptApps].flat().filter(x => x.held_for && x.status !== "hidden").length + db.vetRatings.filter(r => r.held_for).length,
      places_pending: db.vetPlaces.filter(p => p.status === "pending").length,
      days: Array.from({ length: 30 }, (_, i) => { const d = day(29 - i); return { day: d, signups: count("signup", d), signins: count("signin", d), posts: count(["post_lost", "post_found"], d), messages: count(["message", "chat"], d) }; }) };
  }
  async adminUsers() {
    if (!this._admin()) throw new Error("not_allowed");
    const db = this._more(), { ev, first, email } = this._adminEvents(), n = (uid, kinds) => ev.filter(e => e.user_id === uid && kinds.includes(e.kind)).length;
    const blocked = this.db.blocked || {};
    return Object.keys(first).sort((a, b) => (first[a] < first[b] ? 1 : -1)).map(uid => ({
      user_id: uid, email: email(uid), provider: "google", signed_up: first[uid], last_sign_in: uid === this.uid ? new Date().toISOString() : null,
      accepted_at: uid === this.uid && this.db.profile ? this.db.profile.accepted_at : null, privacy_version: uid === this.uid && this.db.profile ? this.db.profile.privacy_version : null,
      is_adult: uid === this.uid, is_admin: uid === this.uid, blocked: !!blocked[uid],
      posts: n(uid, ["post_lost", "post_found"]), posts_open: this.db.cases.filter(c => c.owner_id === uid && c.status === "open").length,
      messages_sent: n(uid, ["message", "chat"]), messages_received: (this.db.messages || []).concat(db.chat).filter(m => m.to_id === uid).length,
      sightings: n(uid, ["sighting"]), reports_made: ev.filter(e => e.user_id === uid && e.kind.startsWith("report")).length,
      reports_against: (this.db.flags || []).filter(f => (this.db.cases.find(c => c.id === f.case_id) || {}).owner_id === uid).length,
      care: n(uid, ["care_request"]), offers: n(uid, ["care_offer"]), listings: n(uid, ["adoption_listing"]), applications: n(uid, ["adoption_application"]), ratings: n(uid, ["rating"]) }));
  }
  async adminActivity(userId, max = 200) {
    if (!this._admin()) throw new Error("not_allowed");
    return this._adminEvents().ev.filter(e => !userId || e.user_id === userId).slice(0, max);
  }

  async listCases({ kind, species, city, limit = 300 } = {}) {
    return this.db.cases
      .filter(c => c.status === "open" && !c.held_for && (!kind || c.kind === kind) && (!species || c.species === species) && (!city || c.city === city))
      .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
  }
  async countReunited() { return this.db.cases.filter(c => c.status === "reunited").length; }
  // v1.25 reunion stories: same rules as schema.sql section 23 (owner of a reunited post, consent, 10-400 characters,
  // no phone numbers, screened words refused, one story per post, 5 a day; public only while the post is reunited).
  async listStories(limit = 6) {
    return (this.db.stories || []).map(s => ({ ...s, case: this.db.cases.find(c => c.id === s.case_id) }))
      .filter(s => s.case && s.case.status === "reunited" && !s.case.held_for)
      .sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
  }
  async getStory(caseId) {
    const s = (this.db.stories || []).find(x => x.case_id === caseId), c = s && this.db.cases.find(k => k.id === caseId);
    if (!s || !c) return null;
    return (c.status === "reunited" && !c.held_for) || s.owner_id === this.uid || (this.db.profile || {}).is_admin ? { ...s } : null;
  }
  // v1.39 price test: same rules as schema.sql section 29 (one tap and one answer per post; answers carry no post or person).
  _boostCase(id) { const c = this.db.cases.find(k => k.id === id); return c && this.uid && c.owner_id === this.uid && c.status === "open" && !c.held_for ? c : null; }
  async boostState(id) { if (!this._boostCase(id)) return null; const m = (this.db.boostMarks || []).find(x => x.case_id === id); return { tapped: !!(m && m.tapped), answered: !!(m && m.answered) }; }
  async boostTap(id) {
    await this.ensureUser();
    const c = this._boostCase(id); if (!c) throw new Error("not_allowed: boost");
    this.db.boostMarks = this.db.boostMarks || []; this.db.boostTaps = this.db.boostTaps || {};
    if (this.db.boostMarks.some(x => x.case_id === id)) return;
    this.db.boostMarks.push({ case_id: id, tapped: true, answered: false });
    const k = [new Date().toISOString().slice(0, 7), c.city, c.kind].join("|"); this.db.boostTaps[k] = (this.db.boostTaps[k] || 0) + 1; this._save();
  }
  async boostAnswer(id, country, prices) {
    await this.ensureUser();
    const c = this._boostCase(id), m = (this.db.boostMarks || []).find(x => x.case_id === id);
    if (!c || !m || m.answered) throw new Error("not_allowed: boost");
    m.answered = true; (this.db.boostAnswers = this.db.boostAnswers || []).push({ month: new Date().toISOString().slice(0, 7), country, kind: c.kind, prices }); this._save();
  }
  async addStory(caseId, { story, show_photo, consent }) {
    await this.ensureUser();
    const c = this.db.cases.find(k => k.id === caseId);
    if (!c || c.owner_id !== this.uid || c.status !== "reunited" || c.held_for) throw new Error("not_allowed: story");
    if (!consent) throw new Error("story_consent");
    const text = String(story || "").trim();
    if (text.length < STORY_LIMITS.min || text.length > STORY_LIMITS.max) throw new Error("story_length");
    if (hasPhone(text)) throw phoneError();
    if (screenText(text)) throw new Error("story_screened: " + screenText(text));
    if ((this.db.stories || []).some(x => x.case_id === caseId)) throw new Error("story_exists");
    const since = new Date(Date.now() - 864e5).toISOString();
    if ((this.db.stories || []).filter(x => x.owner_id === this.uid && x.created_at > since).length >= STORY_LIMITS.perDay) throw limitError("stories");
    this.db.stories.push({ case_id: caseId, owner_id: this.uid, story: text, show_photo: !!show_photo, consent_version: STORY_CONSENT, created_at: new Date().toISOString() });
    this._save();
  }
  async removeStory(caseId) {
    const s = (this.db.stories || []).find(x => x.case_id === caseId);
    if (!s || !(s.owner_id === this.uid || (this.db.profile || {}).is_admin)) throw new Error("not_allowed: story");
    this.db.stories = this.db.stories.filter(x => x.case_id !== caseId); this._save();
  }
  async getCase(id) { const c = this.db.cases.find(x => x.id === id); return c && ((c.status !== "hidden" && !c.held_for) || c.owner_id === this.uid || (this.db.profile || {}).is_admin) ? c : null; }
  async myCases() { if (!this.uid) return []; return this.db.cases.filter(c => c.owner_id === this.uid).sort((a, b) => b.created_at.localeCompare(a.created_at)); }

  async uploadPhoto(blob) {
    // Demo keeps small photos inside the browser as data URLs.
    const small = await shrink(blob, 560, 0.72);
    return await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(small); });
  }
  async postsToday() {
    const since = new Date(Date.now() - 864e5).toISOString();
    return Math.max(this.db.cases.filter(c => c.owner_id === this.uid && c.created_at > since).length, this._quota().posts);
  }
  async removePhotos() { /* demo photos live inside the post */ }
  async createCase(row) {
    await this.ensureUser();
    if (rowHasPhone(row)) throw phoneError();
    if (await this.postsToday() >= LIMITS.posts) throw limitError("posts");
    const id = "d" + Math.random().toString(36).slice(2, 10);
    // Same as the database (schema.sql section 18): screened posts wait for a moderator. The demo user is also the demo
    // moderator, so the demo screens every post (the database does not screen moderators' own posts).
    this.db.cases.push({ ...roundRowPin(row), id, owner_id: this.uid, status: "open", held_for: screenRow(row), created_at: new Date().toISOString() });
    this._quota().posts++;
    this._postConsent("public_post", "cases", id);
    if (row.public_whatsapp) this._postConsent("public_whatsapp", "cases", id);
    this._save();
    return id;
  }
  async updateCase(id, patch) {
    if (rowHasPhone(patch)) throw phoneError();
    const c = this.db.cases.find(x => x.id === id);
    patch = roundRowPin(patch);
    // Only a moderator releases a held post; an edit is screened again (an owner's edit never clears held_for).
    if ("held_for" in patch && !(this.db.profile && this.db.profile.is_admin)) delete patch.held_for;
    if (c && SCREEN_FIELDS.some(k => k in patch && patch[k] !== c[k])) { const why = screenRow({ ...c, ...patch }); if (why) patch.held_for = why; }
    // Same rule as the database (schema.sql section 12): only a moderator hides a post or shows it again.
    if (c && "status" in patch && (c.status === "hidden") !== (patch.status === "hidden") && !(this.db.profile && this.db.profile.is_admin)) throw new Error("not_allowed: moderators only");
    // Same rule as the database (schema.sql section 16): hiding a post or showing it again writes a removal log line.
    if (c && "status" in patch && (c.status === "hidden") !== (patch.status === "hidden")) {
      const why = [...new Set((this.db.flags || []).filter(f => f.case_id === id).map(f => String(f.reason).slice(0, 120)))].sort().slice(0, 3).join("; ");
      (this.db.modlog = this.db.modlog || []).push({ at: new Date().toISOString(), case_id: id, action: patch.status === "hidden" ? "hidden" : "restored",
        reason: patch.status === "hidden" ? (why || (c.held_for ? "held for review: " + c.held_for : "") || "moderator decision").slice(0, 300) : "shown again by a moderator" });
    }
    if (c && patch.public_whatsapp && !c.public_whatsapp) this._postConsent("public_whatsapp", "cases", id);
    if (c) Object.assign(c, patch);
    // Same rule as the database (schema.sql section 13): a closed or reunited post keeps no WhatsApp number.
    if (c && (c.status === "closed" || c.status === "reunited")) c.public_whatsapp = null;
    this._save();
  }
  async deleteCase(id) { this.db.cases = this.db.cases.filter(c => c.id !== id); this.db.sightings = (this.db.sightings || []).filter(x => x.case_id !== id); this.db.stories = (this.db.stories || []).filter(x => x.case_id !== id); this.db.boostMarks = (this.db.boostMarks || []).filter(x => x.case_id !== id); this._save(); }
  async getMarks(caseId) { return { ...(this.db.marks[caseId] || {}) }; }
  async setMark(caseId, otherId, state) {
    await this.ensureUser();
    const m = this.db.marks[caseId] || (this.db.marks[caseId] = {});
    if (state) m[otherId] = state; else delete m[otherId];
    this._save();
  }
  async sendMessage(caseId, toId, body) {
    await this.ensureUser();
    const since = new Date(Date.now() - 864e5).toISOString();
    if (this.db.messages.filter(m => m.from_id === this.uid && m.created_at > since).length >= LIMITS.messages) throw limitError("messages");
    // Same as the database (schema.sql section 18): at most 10 a day to the same person, and no repeat of the same text within 10 minutes.
    if (this.db.messages.filter(m => m.from_id === this.uid && m.to_id === toId && m.created_at > since).length >= LIMITS.toOnePerson) throw limitError("messages to one person");
    const tenMin = new Date(Date.now() - 6e5).toISOString();
    if (this.db.messages.some(m => m.from_id === this.uid && String(m.body).trim() === String(body).trim() && m.created_at > tenMin)) throw dupError();
    this.db.messages.push({ id: "m" + Date.now(), case_id: caseId, from_id: this.uid, to_id: toId, body, created_at: new Date().toISOString() });
    this._save();
  }
  async myMessages() { return this.db.messages.filter(m => m.from_id === this.uid || m.to_id === this.uid).slice().reverse(); }
  async getVectors(caseId) { return ((this.db.vectors || {})[caseId] || []).slice(); }
  async saveVectors(theCase, rows) {
    this.db.vectors = this.db.vectors || {};
    const list = this.db.vectors[theCase.id] || (this.db.vectors[theCase.id] = []);
    rows.forEach(r => { const i = list.findIndex(x => x.model === r.model && x.photo_index === r.photo_index && x.crop === r.crop); if (i >= 0) list[i] = r; else list.push(r); });
    this._save();
  }
  async searchVectors(vectors, wantKind, species, model) {
    const best = {};
    const cases = this.db.cases.filter(c => c.status === "open" && c.kind === wantKind && c.species === species);
    for (const c of cases) for (const o of ((this.db.vectors || {})[c.id] || [])) {
      if (o.model !== model) continue;
      for (const q of vectors) {
        if (q.v.length !== o.v.length) continue;
        let s = 0; for (let i = 0; i < q.v.length; i++) s += q.v[i] * o.v[i];
        if (!(best[c.id] >= s)) best[c.id] = s;
      }
    }
    return best;
  }
  // "I saw this pet" (same rules as schema.sql section 18).
  async addSighting(caseId, s) {
    await this.ensureUser();
    const c = this.db.cases.find(x => x.id === caseId);
    if (!c || c.kind !== "lost" || c.status !== "open" || c.held_for || c.owner_id === this.uid) throw new Error("not_allowed: sighting");
    if (hasPhone(s.area) || hasPhone(s.note) || hasPhone([edgeDigits(s.area), edgeDigits(s.note)].filter(Boolean).join(" "))) throw phoneError();
    const at = Date.parse(s.seen_at);
    if (!String(s.area || "").trim() || isNaN(at) || at > Date.now() + 36e5 || at < Date.now() - 365 * 864e5) throw new Error("bad_time");
    const since = new Date(Date.now() - 864e5).toISOString();
    if (Math.max(this.db.sightings.filter(x => x.reporter_id === this.uid && x.created_at > since).length, this._quota().sightings) >= LIMITS.sightings) throw limitError("sightings");
    this.db.sightings.push({ id: "s" + Math.random().toString(36).slice(2, 10), case_id: caseId, reporter_id: this.uid, area: String(s.area).trim().slice(0, 120),
      seen_at: new Date(at).toISOString(), note: s.note ? String(s.note).slice(0, 500) : null, lat: s.lat ?? null, lng: s.lng ?? null, hidden: false, created_at: new Date().toISOString() });
    this._quota().sightings++;
    this._save();
  }
  async listSightings(caseId) {
    if (!this.uid) return [];
    const c = this.db.cases.find(x => x.id === caseId);
    const all = c && (c.owner_id === this.uid || (this.db.profile || {}).is_admin);
    return this.db.sightings.filter(x => x.case_id === caseId && (all || x.reporter_id === this.uid)).sort((a, b) => b.seen_at.localeCompare(a.seen_at));
  }
  async hideSighting(id) {
    const x = this.db.sightings.find(s => s.id === id), c = x && this.db.cases.find(k => k.id === x.case_id);
    if (!c || !(c.owner_id === this.uid || (this.db.profile || {}).is_admin)) throw new Error("not_allowed: sighting");
    x.hidden = true; this._save();
  }
  async deleteSighting(id) {
    const x = this.db.sightings.find(s => s.id === id);
    if (!x || !(x.reporter_id === this.uid || (this.db.profile || {}).is_admin)) throw new Error("not_allowed: sighting");
    this.db.sightings = this.db.sightings.filter(s => s.id !== id); this._save();
  }
  async sightingsForMe(caseIds) {
    if (!this.uid) return [];
    const ids = new Set(caseIds);
    return this.db.sightings.filter(x => ids.has(x.case_id) && !x.hidden && x.reporter_id !== this.uid);
  }
  async flag(caseId, reason, messageId) {
    await this.ensureUser();
    const since = new Date(Date.now() - 864e5).toISOString();
    if (this.db.flags.filter(f => f.reporter_id === this.uid && f.created_at > since).length >= LIMITS.flags) throw limitError("reports");
    if (messageId && !this.db.messages.some(m => m.id === messageId && m.to_id === this.uid && m.case_id === caseId)) throw new Error("not_allowed: message");
    this.db.flags.push({ case_id: caseId, reason, reporter_id: this.uid, ...(messageId ? { message_id: messageId } : {}), created_at: new Date().toISOString() }); this._save(); }

  /* ---- v1.18: Pet care, Adoption, chats, Vets & health. Same rules as schema.sql section 19. The demo user is also the demo
     moderator, so (as for posts) the demo screens everything; the database does not screen moderators' own items. ---- */
  _more() {
    for (const k of ["care", "careOffers", "adopt", "adoptApps", "chat", "vetPlaces", "vetRatings", "itemReports"]) this.db[k] = this.db[k] || [];
    return this.db;
  }
  _admin() { return !!(this.db.profile && this.db.profile.is_admin); }
  _id(p) { return p + Math.random().toString(36).slice(2, 10); }
  _now() { return new Date().toISOString(); }
  _careHelper(r) { const o = r && r.accepted_offer && this._more().careOffers.find(x => x.id === r.accepted_offer && x.status === "accepted"); return o ? o.helper_id : null; }
  _adopter(x) { const a = x && x.chosen_app && this._more().adoptApps.find(y => y.id === x.chosen_app && y.status === "chosen"); return a ? a.applicant_id : null; }
  _careVisible(r) { return r && ((r.status === "open" && !r.held_for) || r.owner_id === this.uid || this._admin() || (this.uid && this._careHelper(r) === this.uid)); }
  _adoptVisible(x) { return x && ((x.status === "open" && !x.held_for) || x.owner_id === this.uid || this._admin() || (this.uid && this._more().adoptApps.some(a => a.listing_id === x.id && a.applicant_id === this.uid))); }
  _closeStatus(row, status, closing) { row.status = status; row.closed_at = closing.includes(status) ? this._now() : null; }
  _daily(list, key) { const since = new Date(Date.now() - 864e5).toISOString(); return list.filter(x => x[key] === this.uid && x.created_at > since).length; }
  _autoClose() { // like the daily job: care requests close the day after their end date
    const d = new Date().toISOString().slice(0, 10);
    let n = 0;
    this._more().care.forEach(r => { if ((r.status === "open" || r.status === "matched") && r.end_date < d) { this._closeStatus(r, "closed", ["closed"]); n++; } });
    if (n) this._save();
  }

  async listCare({ species, city } = {}) {
    this._autoClose();
    return this._more().care.filter(r => r.status === "open" && !r.held_for && (!species || r.species === species) && (!city || r.city === city))
      .sort((a, b) => a.start_date.localeCompare(b.start_date));
  }
  async getCare(id) { this._autoClose(); const r = this._more().care.find(x => x.id === id); return this._careVisible(r) ? r : null; }
  async myCare() { return this.uid ? this._more().care.filter(r => r.owner_id === this.uid).slice().reverse() : []; }
  async careOpenCount() { return this._more().care.filter(r => r.owner_id === this.uid && (r.status === "open" || r.status === "matched")).length; }
  async createCare(row) {
    await this.ensureUser(); this._autoClose();
    const d = new Date().toISOString().slice(0, 10), days = (Date.parse(row.end_date) - Date.parse(row.start_date)) / 864e5;
    if (!MORE_SPECIES.includes(row.species)) throw new Error("not_allowed: species");
    if (!row.start_date || row.start_date < d) throw new Error("bad_dates: the care must start today or later");
    if (!(days >= 0 && days <= MORE_LIMITS.careDays)) throw new Error("bad_dates: at most 30 days");
    if (!String(row.district || "").trim() || !String(row.needs || "").trim()) throw new Error("required");
    if (textsHavePhone([row.district, row.needs])) throw phoneError();
    if (await this.careOpenCount() >= MORE_LIMITS.careOpen) throw limitError("care requests");
    const id = this._id("cr");
    this._more().care.push({ id, owner_id: this.uid, species: row.species, start_date: row.start_date, end_date: row.end_date, city: row.city,
      district: String(row.district).trim().slice(0, 80), needs: String(row.needs).trim().slice(0, 1000), acks: true, status: "open",
      held_for: screenMore([row.district, row.needs].join(" | ")), accepted_offer: null, thank_note: null, closed_at: null, created_at: this._now() });
    this._postConsent("public_post", "care_requests", id);
    this._save(); return id;
  }
  async deleteCare(id) {
    const r = this._more().care.find(x => x.id === id);
    if (!r || !(r.owner_id === this.uid || this._admin())) throw new Error("not_allowed: care");
    const db = this._more(); db.care = db.care.filter(x => x.id !== id); db.careOffers = db.careOffers.filter(o => o.request_id !== id); db.chat = db.chat.filter(m => m.care_id !== id);
    this._save();
  }
  async offerCare(requestId, note) {
    await this.ensureUser();
    const r = this._more().care.find(x => x.id === requestId);
    if (!r || r.status !== "open" || r.held_for) throw new Error("not_allowed: this request is not open");
    if (r.owner_id === this.uid) throw new Error("not_allowed: you cannot offer on your own request");
    if (!String(note || "").trim()) throw new Error("required");
    if (textsHavePhone([note])) throw phoneError();
    if (this._more().careOffers.some(o => o.request_id === requestId && o.helper_id === this.uid)) throw new Error("not_allowed: already offered");
    if (this._daily(this.db.careOffers, "helper_id") >= MORE_LIMITS.offersPerDay) throw limitError("care offers");
    this.db.careOffers.push({ id: this._id("co"), request_id: requestId, helper_id: this.uid, note: String(note).trim().slice(0, 300), acks: true, status: "pending",
      held_for: screenMore(note), created_at: this._now() });
    this._save();
  }
  async listOffers(requestId) {
    if (!this.uid) return [];
    const r = this._more().care.find(x => x.id === requestId);
    return this.db.careOffers.filter(o => o.request_id === requestId && (o.helper_id === this.uid || this._admin() || (r && r.owner_id === this.uid && !o.held_for && o.status !== "hidden")));
  }
  async myOffers() { return this.uid ? this._more().careOffers.filter(o => o.helper_id === this.uid).slice().reverse() : []; }
  async offersToday() { return this._daily(this._more().careOffers, "helper_id"); }
  async acceptOffer(offerId) {
    const db = this._more(), o = db.careOffers.find(x => x.id === offerId), r = o && db.care.find(x => x.id === o.request_id);
    if (!r || r.owner_id !== this.uid) throw new Error("not_allowed: not your request");
    if (r.status !== "open") throw new Error("not_allowed: an offer was already accepted");
    if (o.status !== "pending" || o.held_for) throw new Error("not_allowed: this offer cannot be accepted");
    o.status = "accepted"; db.careOffers.forEach(x => { if (x.request_id === r.id && x.id !== offerId && x.status === "pending") x.status = "not_chosen"; });
    r.status = "matched"; r.accepted_offer = offerId; this._save();
  }
  async finishCare(id, done, note) {
    const r = this._more().care.find(x => x.id === id);
    if (!r || r.owner_id !== this.uid) throw new Error("not_allowed: not your request");
    if (r.status !== "open" && r.status !== "matched") throw new Error("not_allowed: already closed");
    if (textsHavePhone([note])) throw phoneError();
    this._closeStatus(r, done && r.status === "matched" ? "done" : "closed", ["done", "closed", "hidden"]);
    r.thank_note = note ? String(note).trim().slice(0, 300) || null : null; this._save();
  }

  async listAdopt({ species, city } = {}) {
    return this._more().adopt.filter(x => x.status === "open" && !x.held_for && (!species || x.species === species) && (!city || x.city === city))
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
  }
  async getAdopt(id) { const x = this._more().adopt.find(y => y.id === id); return this._adoptVisible(x) ? x : null; }
  async myAdopt() { return this.uid ? this._more().adopt.filter(x => x.owner_id === this.uid).slice().reverse() : []; }
  async listingsThisMonth() {
    const month = new Date().toISOString().slice(0, 7), q = this.db.adoptQuota || {};
    return Math.max(this._more().adopt.filter(x => x.owner_id === this.uid && x.created_at.slice(0, 7) === month).length, q.month === month ? q.n : 0);
  }
  async createAdopt(row) {
    await this.ensureUser();
    if (!MORE_SPECIES.includes(row.species)) throw new Error("not_allowed: species");
    if (!String(row.temperament || "").trim() || !String(row.district || "").trim()) throw new Error("required");
    if (textsHavePhone([row.pet_name, row.temperament, row.district])) throw phoneError();
    if (await this.listingsThisMonth() >= MORE_LIMITS.listingsPerMonth) throw limitError("adoption listings");
    const photos = (row.photos || []).slice(0, 4), hashes = (row.photo_hashes || []).filter(Boolean).slice(0, 4);
    // A photo already used by another person's adoption listing (same file or same picture fingerprint) is flagged for moderators.
    const reused = this.db.adopt.some(x => x.owner_id !== this.uid && ((x.photos || []).some(p => photos.includes(p)) || (x.photo_hashes || []).some(h => hashes.includes(h))));
    const id = this._id("ad");
    this.db.adopt.push({ id, owner_id: this.uid, species: row.species, pet_name: row.pet_name || null, age_group: row.age_group || "unknown", sex: row.sex || "unknown",
      vaccinated: row.vaccinated || "unknown", neutered: row.neutered || "unknown", temperament: String(row.temperament).trim().slice(0, 500), city: row.city,
      district: String(row.district).trim().slice(0, 80), photos, photo_hashes: hashes, photo_reused: reused, acks: true, status: "open",
      held_for: screenMore([row.pet_name, row.temperament, row.district].filter(Boolean).join(" | ")), chosen_app: null, closed_at: null, created_at: this._now() });
    const month = new Date().toISOString().slice(0, 7), q = this.db.adoptQuota || {};
    this.db.adoptQuota = { month, n: (q.month === month ? q.n : 0) + 1 };
    this._postConsent("public_post", "adoption_listings", id);
    this._save(); return id;
  }
  async deleteAdopt(id) {
    const x = this._more().adopt.find(y => y.id === id);
    if (!x || !(x.owner_id === this.uid || this._admin())) throw new Error("not_allowed: adoption");
    const db = this.db; db.adopt = db.adopt.filter(y => y.id !== id); db.adoptApps = db.adoptApps.filter(a => a.listing_id !== id); db.chat = db.chat.filter(m => m.adoption_id !== id);
    this._save();
  }
  async applyAdopt(listingId, a) {
    await this.ensureUser();
    const x = this._more().adopt.find(y => y.id === listingId);
    if (!x || x.status !== "open" || x.held_for) throw new Error("not_allowed: this listing is not open");
    if (x.owner_id === this.uid) throw new Error("not_allowed: you cannot apply for your own listing");
    if (!["house", "apartment", "other"].includes(a.home_type)) throw new Error("required");
    if (textsHavePhone([a.other_pets, a.experience])) throw phoneError();
    if (this.db.adoptApps.some(y => y.listing_id === listingId && y.applicant_id === this.uid)) throw new Error("not_allowed: already applied");
    if (this._daily(this.db.adoptApps, "applicant_id") >= MORE_LIMITS.applicationsPerDay) throw limitError("adoption applications");
    this.db.adoptApps.push({ id: this._id("ap"), listing_id: listingId, applicant_id: this.uid, home_type: a.home_type, other_pets: a.other_pets || null,
      experience: a.experience || null, acks: true, status: "pending", held_for: screenMore([a.other_pets, a.experience].filter(Boolean).join(" | ")), created_at: this._now() });
    this._save();
  }
  async listApps(listingId) {
    if (!this.uid) return [];
    const x = this._more().adopt.find(y => y.id === listingId);
    return this.db.adoptApps.filter(a => a.listing_id === listingId && (a.applicant_id === this.uid || this._admin() || (x && x.owner_id === this.uid && !a.held_for && a.status !== "hidden")));
  }
  async myApps() { return this.uid ? this._more().adoptApps.filter(a => a.applicant_id === this.uid).slice().reverse() : []; }
  async appsToday() { return this._daily(this._more().adoptApps, "applicant_id"); }
  async chooseApp(appId) {
    const db = this._more(), a = db.adoptApps.find(y => y.id === appId), x = a && db.adopt.find(y => y.id === a.listing_id);
    if (!x || x.owner_id !== this.uid) throw new Error("not_allowed: not your listing");
    if (x.status !== "open") throw new Error("not_allowed: an adopter was already chosen");
    if (a.status !== "pending" || a.held_for) throw new Error("not_allowed: this application cannot be chosen");
    a.status = "chosen"; db.adoptApps.forEach(y => { if (y.listing_id === x.id && y.id !== appId && y.status === "pending") y.status = "not_chosen"; });
    x.status = "matched"; x.chosen_app = appId; this._save();
  }
  async finishAdopt(id, adopted) {
    const x = this._more().adopt.find(y => y.id === id);
    if (!x || x.owner_id !== this.uid) throw new Error("not_allowed: not your listing");
    if (x.status !== "open" && x.status !== "matched") throw new Error("not_allowed: already closed");
    this._closeStatus(x, adopted && x.status === "matched" ? "adopted" : "closed", ["adopted", "closed", "hidden"]);
    this.db.adoptApps.forEach(a => { if (a.listing_id === id && a.status === "pending") a.status = "not_chosen"; });
    this._save();
  }

  _mayChat(kind, id, toId) {
    const db = this._more();
    if (kind === "care") { const r = db.care.find(x => x.id === id), h = this._careHelper(r);
      return !!r && (r.status === "matched" || r.status === "done") && !!h && ((r.owner_id === this.uid && h === toId) || (h === this.uid && r.owner_id === toId)); }
    const x = db.adopt.find(y => y.id === id), a = this._adopter(x);
    return !!x && (x.status === "matched" || x.status === "adopted") && !!a && ((x.owner_id === this.uid && a === toId) || (a === this.uid && x.owner_id === toId));
  }
  async chat(kind, id) { const k = kind === "care" ? "care_id" : "adoption_id"; return this.uid ? this._more().chat.filter(m => m[k] === id && (m.from_id === this.uid || m.to_id === this.uid)) : []; }
  async sendChat(kind, id, toId, body, pin) {
    await this.ensureUser();
    if (!this._mayChat(kind, id, toId)) throw new Error("not_allowed: chat");
    const since = new Date(Date.now() - 864e5).toISOString(), db = this.db;
    if (db.messages.filter(m => m.from_id === this.uid && m.created_at > since).length + db.chat.filter(m => m.from_id === this.uid && m.created_at > since).length >= LIMITS.messages) throw limitError("messages");
    if (db.chat.filter(m => m.from_id === this.uid && m.to_id === toId && m.created_at > since).length >= LIMITS.toOnePerson) throw limitError("messages to one person");
    const tenMin = new Date(Date.now() - 6e5).toISOString();
    if (db.chat.some(m => m.from_id === this.uid && String(m.body).trim() === String(body).trim() && m.created_at > tenMin)) throw dupError();
    db.chat.push({ id: this._id("pm"), care_id: kind === "care" ? id : null, adoption_id: kind === "care" ? null : id, from_id: this.uid, to_id: toId,
      body: String(body).slice(0, 1000), lat: pin ? pin.lat : null, lng: pin ? pin.lng : null, created_at: this._now() });
    this._save();
  }

  async listVetPlaces() { return this._more().vetPlaces.filter(p => p.status === "approved"); }
  async suggestVet(row) {
    await this.ensureUser();
    if (textsHavePhone([row.name, row.name_ar, row.district, row.hours])) throw phoneError();
    if (this._daily(this._more().vetPlaces.map(p => ({ ...p, owner: p.suggested_by })), "owner") >= MORE_LIMITS.suggestionsPerDay) throw limitError("vet suggestions");
    this.db.vetPlaces.push({ id: this._id("vp"), suggested_by: this.uid, name: String(row.name).trim().slice(0, 120), name_ar: row.name_ar || null, type: row.type || "vet",
      city: row.city, district: row.district || null, lat: row.lat, lng: row.lng, phone: row.phone || null, hours: row.hours || null, open24: !!row.open24,
      status: "pending", reviewed_at: null, created_at: this._now() });
    this._save();
  }
  async listRatings() { return this._more().vetRatings.filter(r => !r.held_for || r.user_id === this.uid || this._admin()); }
  async rateVet(placeId, stars, comment) {
    await this.ensureUser();
    stars = Math.round(+stars);
    if (!(stars >= 1 && stars <= 5)) throw new Error("stars");
    if (textsHavePhone([comment])) throw phoneError();
    const db = this._more(), old = db.vetRatings.find(r => r.place_id === placeId && r.user_id === this.uid);
    if (old) { // one rating per person per place: changing it is allowed (a changed comment is screened again)
      if ((comment || null) !== old.comment) old.held_for = screenMore(comment);
      Object.assign(old, { stars, comment: comment || null, updated_at: this._now() });
    } else {
      if (this._daily(db.vetRatings.map(r => ({ ...r, owner: r.user_id })), "owner") >= MORE_LIMITS.ratingsPerDay) throw limitError("ratings");
      db.vetRatings.push({ id: this._id("vr"), place_id: placeId, user_id: this.uid, stars, comment: comment || null, held_for: screenMore(comment), created_at: this._now(), updated_at: this._now() });
    }
    this._save();
  }
  async deleteRating(placeId) { const db = this._more(); db.vetRatings = db.vetRatings.filter(r => !(r.place_id === placeId && r.user_id === this.uid)); this._save(); }
  async reportItem(kind, id, reason) {
    await this.ensureUser();
    const since = new Date(Date.now() - 864e5).toISOString(), db = this._more();
    if (db.flags.filter(f => f.reporter_id === this.uid && f.created_at > since).length + db.itemReports.filter(f => f.reporter_id === this.uid && f.created_at > since).length >= LIMITS.flags) throw limitError("reports");
    if (kind === "chat" && !db.chat.some(m => m.id === id && m.to_id === this.uid)) throw new Error("not_allowed: you can report only messages you received");
    if (kind === "sighting" && !(this.db.sightings || []).some(x => x.id === id && this.db.cases.some(c => c.id === x.case_id && c.owner_id === this.uid))) throw new Error("not_allowed: you can report only sightings on your own post");
    db.itemReports.push({ id: this._id("ir"), reporter_id: this.uid, item_kind: kind, item_id: String(id), reason: String(reason || "unspecified").slice(0, 300), created_at: this._now() });
    this._save();
  }

  async listMoreModeration() {
    const db = this._more(), held = l => l.filter(x => x.held_for && x.status !== "hidden");
    const reports = db.itemReports.slice().reverse(), ids = new Set(reports.filter(r => r.item_kind === "chat").map(r => r.item_id));
    return { care: held(db.care), offers: held(db.careOffers), adopt: held(db.adopt), apps: held(db.adoptApps), reused: db.adopt.filter(x => x.photo_reused && x.status !== "hidden"),
      ratings: db.vetRatings.filter(r => r.held_for), places: db.vetPlaces.filter(p => p.status === "pending"), reports,
      chats: db.chat.filter(m => ids.has(m.id)).map(({ id, body, from_id, created_at }) => ({ id, body, from_id, created_at })),
      sights: (this.db.sightings || []).filter(x => reports.some(r => r.item_kind === "sighting" && r.item_id === x.id)).map(({ id, case_id, reporter_id, area, note, created_at }) => ({ id, case_id, reporter_id, area, note, created_at })) };
  }
  _modList(kind) { const db = this._more(); return { care: db.care, offer: db.careOffers, adopt: db.adopt, reused: db.adopt, app: db.adoptApps, rating: db.vetRatings }[kind] || []; }
  async modRelease(kind, id) {
    if (!this._admin()) throw new Error("not_allowed: moderators only");
    const x = this._modList(kind).find(y => y.id === id); if (!x) return;
    if (kind === "reused") x.photo_reused = false; else x.held_for = null;
    this._save();
  }
  async modHide(kind, id) {
    if (!this._admin()) throw new Error("not_allowed: moderators only");
    if (kind === "rating") { this.db.vetRatings = this.db.vetRatings.filter(r => r.id !== id); this._save(); return; }
    const x = this._modList(kind).find(y => y.id === id);
    if (x) { if (kind === "care" || kind === "adopt" || kind === "reused") this._closeStatus(x, "hidden", ["hidden"]); else x.status = "hidden"; }
    this._save();
  }
  async modPlace(id, approve) {
    if (!this._admin()) throw new Error("not_allowed: moderators only");
    const p = this._more().vetPlaces.find(x => x.id === id); if (p) { p.status = approve ? "approved" : "rejected"; p.reviewed_at = this._now(); }
    this._save();
  }
  async clearItemReport(id) { const db = this._more(); db.itemReports = db.itemReports.filter(r => r.id !== id); this._save(); }

  _exportMore() {
    const db = this._more(), me = this.uid;
    return { care_requests: db.care.filter(r => r.owner_id === me), care_offers_sent: db.careOffers.filter(o => o.helper_id === me),
      adoption_listings: db.adopt.filter(x => x.owner_id === me), adoption_applications_sent: db.adoptApps.filter(a => a.applicant_id === me),
      care_and_adoption_chats: db.chat.filter(m => m.from_id === me || m.to_id === me), vet_places_suggested: db.vetPlaces.filter(p => p.suggested_by === me),
      vet_ratings: db.vetRatings.filter(r => r.user_id === me),
      item_reports_sent: db.itemReports.filter(r => r.reporter_id === me).map(({ item_kind, item_id, reason, created_at }) => ({ item_kind, item_id, reason, created_at })) };
  }
  // Same as delete_my_account() in schema.sql section 19 (and the database cascades).
  _deleteMore() {
    const db = this._more(), me = this.uid;
    const myCare = new Set(db.care.filter(r => r.owner_id === me).map(r => r.id)), myAdopt = new Set(db.adopt.filter(x => x.owner_id === me).map(x => x.id));
    db.care = db.care.filter(r => !myCare.has(r.id)); db.careOffers = db.careOffers.filter(o => o.helper_id !== me && !myCare.has(o.request_id));
    db.adopt = db.adopt.filter(x => !myAdopt.has(x.id)); db.adoptApps = db.adoptApps.filter(a => a.applicant_id !== me && !myAdopt.has(a.listing_id));
    db.chat = db.chat.filter(m => m.from_id !== me && m.to_id !== me && !myCare.has(m.care_id) && !myAdopt.has(m.adoption_id));
    db.vetRatings = db.vetRatings.filter(r => r.user_id !== me); db.itemReports = db.itemReports.filter(r => r.reporter_id !== me);
    db.vetPlaces = db.vetPlaces.filter(p => !(p.suggested_by === me && p.status !== "approved")).map(p => p.suggested_by === me ? { ...p, suggested_by: null } : p);
    db.adoptQuota = null;
  }

}

// Example posts so the demo is not empty. Clearly marked as examples on screen. "ar" holds the Arabic wording, shown only
// on screen in Arabic (matching and posters keep the English fields).
function exampleCases() {
  const now = Date.now(), day = 864e5;
  const iso = d => new Date(now - d * day).toISOString();
  const date = d => iso(d).slice(0, 10);
  const base = { owner_id: "example", status: "open", example: true, photos: [], public_whatsapp: null };
  return [
    { ...base, id: "ex1", kind: "lost", species: "cat", pet_name: "Example: Luna", breed: "Persian", sex: "female", age_group: "adult",
      colors: "white long hair", eye_color: "yellow", markings: "pink collar", description: "Example post to show how a lost report looks.",
      city: "riyadh", district: "Al Yasmin", lat: 24.826, lng: 46.640, event_date: date(4), created_at: iso(4), reward: "500 SAR",
      ar: { pet_name: "مثال: لونا", breed: "فارسي", colors: "أبيض بشعر طويل", eye_color: "أصفر", markings: "طوق وردي", district: "الياسمين",
        description: "منشور مثال يوضح شكل بلاغ الفقدان.", reward: "500 ريال" } },
    { ...base, id: "ex2", kind: "found", species: "cat", pet_name: null, breed: "Himalayan", sex: "male", age_group: "adult",
      colors: "cream body, grey-brown face and paws", eye_color: "blue", markings: "stripes on forehead, bushy tail",
      description: "Example post: friendly indoor cat found near a mosque, now staying with me.",
      city: "riyadh", district: "Hittin", lat: 24.763, lng: 46.603, event_date: date(2), created_at: iso(2), reward: null,
      ar: { breed: "هيمالايا", colors: "جسم كريمي، والوجه والأقدام رمادية بنية", eye_color: "أزرق", markings: "خطوط على الجبهة، ذيل كثيف", district: "حطين",
        description: "منشور مثال: قط منزلي أليف وُجد قرب مسجد، وهو عندي الآن." } },
    { ...base, id: "ex3", kind: "found", species: "dog", pet_name: null, breed: "", sex: "unknown", age_group: "young",
      colors: "brown and white", eye_color: "brown", markings: "red collar", description: "Example post: young dog seen near the park.",
      city: "jeddah", district: "Al Rawdah", lat: 21.565, lng: 39.155, event_date: date(1), created_at: iso(1), reward: null,
      ar: { colors: "بني وأبيض", eye_color: "بني", markings: "طوق أحمر", district: "الروضة", description: "منشور مثال: كلب صغير شوهد قرب الحديقة." } }
  ];
}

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
