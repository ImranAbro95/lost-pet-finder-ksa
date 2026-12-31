// Demo store (v1.41, moved out of data.js for B20261214195307): saves everything in this browser only, so the site can be
// tried before going live. data.js loads this file only when config.js has no Supabase keys, so the live site never downloads it.
import { LIMITS, limitError, phoneError, dupError, rowHasPhone, hasPhone, edgeDigits, screenRow, SCREEN_FIELDS, screenMore, screenText, textsHavePhone, MORE_SPECIES, MORE_LIMITS, roundRowPin, shortEndpoint } from "./guard.js";
import { STORY_CONSENT, STORY_LIMITS, loginError, shrink } from "./data.js";
/* ---------------- Demo (this browser only) ---------------- */
const KEY = "lpf-demo-v1";

export class DemoStore {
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
    this.db.cases.forEach(c => { const e = c.example && ex.find(x => x.id === c.id); if (e && !c.ar) c.ar = e.ar; if (e && c.on_map === undefined) c.on_map = true; });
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
    this.db.profile = { ...(this.db.profile || {}), user_id: this.uid, privacy_version: version, accepted_at: at, is_adult: true, is_admin: true, is_owner: true, blocked: false, notice_country: c }; // v1.47: demo user = demo owner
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
      boost_test: (this.db.boostMarks || []).filter(m => posts.some(c => c.id === m.case_id)), ...this._exportMore(),
      alerts_on_devices: (this.db.pushSubs || []).filter(s => s.user_id === this.uid).map(({ kind, case_id, endpoint, created_at, expires_at }) => ({ kind, case_id, endpoint: shortEndpoint(endpoint), created_at, expires_at })),
      neighbour_helper: (this.db.helpers || {})[this.uid] || null };
  }
  async deleteMyAccount() {
    const mine = new Set(this.db.cases.filter(c => c.owner_id === this.uid).map(c => c.id));
    const gone = new Set((this.db.sightings || []).filter(x => x.reporter_id === this.uid).map(x => x.id));
    this.db.sightings = (this.db.sightings || []).filter(x => x.reporter_id !== this.uid && !mine.has(x.case_id));
    this.db.cases = this.db.cases.filter(c => c.owner_id !== this.uid);
    this.db.cases.forEach(c => { if (gone.has(c.seen_again_sighting)) this._clearSeen(c); }); // v1.45, same as the database
    this.db.stories = (this.db.stories || []).filter(x => x.owner_id !== this.uid && !mine.has(x.case_id));
    this.db.boostMarks = (this.db.boostMarks || []).filter(x => !mine.has(x.case_id));
    this.db.messages = []; this.db.marks = {}; this.db.profile = null; this.db.consents = []; this.db.vectors = {};
    this.db.flags = (this.db.flags || []).filter(f => f.reporter_id !== this.uid); // same as delete_my_account() in schema.sql
    this._deleteMore(); // v1.18: care requests and offers, adoption listings and applications, chats, ratings, reports, pending suggestions
    this._save(); await this.signOut();
  }
  /* ---- v1.47 verified partners, same rules as schema.sql v1.47: only the owner invites, only a hash is kept, one use, 7 days ---- */
  async _hash(s) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(s))); return Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, "0")).join(""); }
  async partnerBadges() { return Object.entries(this.db.partners || {}).filter(([, p]) => p.partner).map(([user_id, p]) => ({ user_id, partner_org: p.org || null })); }
  async createPartnerInvite() {
    if (!(this.db.profile || {}).is_owner) throw new Error("not_allowed: only the owner invites partners");
    const now = Date.now(); this.db.partnerInvites = (this.db.partnerInvites || []).filter(i => i.used_at || i.expires_at > now);
    if (this.db.partnerInvites.filter(i => !i.used_at).length >= 20) throw limitError("invites");
    const a = new Uint8Array(24); crypto.getRandomValues(a); const tok = Array.from(a, x => x.toString(16).padStart(2, "0")).join("");
    this.db.partnerInvites.push({ token_hash: await this._hash(tok), created_at: now, expires_at: now + 7 * 864e5, used_by: null, used_at: null }); this._save(); return tok;
  }
  async acceptPartnerInvite(token, org) {
    await this.ensureUser(); org = String(org || "").trim() || null;
    if (org && (hasPhone(org) || screenText(org) || org.length < 2 || org.length > 80)) throw new Error("not_allowed: organisation name"); // v1.53: screened like a post
    const h = await this._hash(token || ""), inv = (this.db.partnerInvites || []).find(i => i.token_hash === h && !i.used_at && i.expires_at > Date.now());
    if (!inv) throw new Error("not_allowed: invite used or expired");
    inv.used_by = this.uid; inv.used_at = Date.now();
    (this.db.partners = this.db.partners || {})[this.uid] = { partner: true, org, since: new Date().toISOString(), removed_at: null };
    this.db.profile = { ...(this.db.profile || {}), partner: true, partner_org: org }; this._save();
  }
  async endPartner(uid) {
    if (!((this.db.profile || {}).is_owner || uid === this.uid)) throw new Error("not_allowed: partner");
    const p = (this.db.partners || {})[uid]; if (p) { p.partner = false; p.removed_at = new Date().toISOString(); }
    if (uid === this.uid && this.db.profile) this.db.profile = { ...this.db.profile, partner: false }; this._save();
  }
  async listPartners() { if (!(this.db.profile || {}).is_owner) return []; return Object.entries(this.db.partners || {}).filter(([, p]) => p.partner).map(([user_id, p]) => ({ user_id, partner_org: p.org, partner_since: p.since })); }
  /* ---- v1.48 match alerts and neighbour helpers, same rules as schema.sql v1.48; in the demo nothing is sent ---- */
  async pushKey() { return ""; }
  async myPushSubs() {
    const open = new Set(this.db.cases.filter(c => c.status === "open").map(c => c.id)); // condition d: a closed or deleted post loses its alerts
    const keep = (this.db.pushSubs || []).filter(s => s.kind !== "match" || open.has(s.case_id)); if (keep.length !== (this.db.pushSubs || []).length) { this.db.pushSubs = keep; this._save(); }
    return keep.filter(s => s.user_id === this.uid).map(({ id, kind, case_id, created_at, expires_at }) => ({ id, kind, case_id, created_at, expires_at })); }
  async addPushSub(kind, caseId, s) {
    await this.ensureUser();
    if (kind === "match" && !this.db.cases.some(c => c.id === caseId && c.owner_id === this.uid && c.status === "open")) throw new Error("not_allowed: alerts only for your own open post");
    const mine = (this.db.pushSubs = this.db.pushSubs || []).filter(x => !(x.user_id === this.uid && x.kind === kind && (x.case_id || null) === (caseId || null) && x.endpoint === s.endpoint));
    if (mine.filter(x => x.user_id === this.uid).length >= 10) throw limitError("alerts");
    const now = Date.now(); mine.push({ id: "ps" + now.toString(36) + Math.random().toString(36).slice(2, 6), user_id: this.uid, kind, case_id: caseId || null, endpoint: s.endpoint, p256dh: s.keys.p256dh, auth: s.keys.auth,
      created_at: new Date(now).toISOString(), expires_at: new Date(now + 90 * 864e5).toISOString() });
    this.db.pushSubs = mine; this._save();
  }
  async removePushSubs(kind, caseId) { this.db.pushSubs = (this.db.pushSubs || []).filter(x => !(x.user_id === this.uid && x.kind === kind && (!caseId || x.case_id === caseId))); this._save(); }
  async getHelper() { const h = (this.db.helpers || {})[this.uid]; return h && Date.parse(h.expires_at) > Date.now() ? h : null; }
  async saveHelper({ districts, species }) {
    await this.ensureUser();
    if (!Array.isArray(districts) || districts.length < 1 || districts.length > 5 || !districts.every(d => /^[a-z0-9]{2,40}$/.test(d))) throw new Error("not_allowed: districts");
    if (!Array.isArray(species) || !species.length || !species.every(x => ["cat", "dog", "bird", "other"].includes(x))) throw new Error("not_allowed: species");
    const old = (this.db.helpers || {})[this.uid], now = Date.now();
    (this.db.helpers = this.db.helpers || {})[this.uid] = { city: "riyadh", districts, species, created_at: old ? old.created_at : new Date(now).toISOString(), expires_at: new Date(now + 90 * 864e5).toISOString() }; this._save();
  }
  async removeHelper() { if (this.db.helpers) delete this.db.helpers[this.uid]; await this.removePushSubs("helper", null); }
  async renewAlerts() { const exp = new Date(Date.now() + 90 * 864e5).toISOString(); (this.db.pushSubs || []).forEach(s => { if (s.user_id === this.uid) s.expires_at = exp; }); const h = (this.db.helpers || {})[this.uid]; if (h) h.expires_at = exp; this._save(); }
  async alertCounts() { if (!(this.db.profile || {}).is_admin) throw new Error("not_allowed: moderators only"); return { match_devices: (this.db.pushSubs || []).filter(s => s.kind === "match").length, helpers: Object.keys(this.db.helpers || {}).length, sent_7d: 0 }; }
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
    // Same as the database (schema.sql v1.44): a tag code hash only on found posts; "seen again" only through useSighting().
    if (row.tag_hash != null && (row.kind !== "found" || !/^[0-9a-f]{64}$/.test(row.tag_hash))) throw new Error("not_allowed: tag code");
    row = { ...row }; ["seen_again_area", "seen_again_at", "seen_again_lat", "seen_again_lng", "seen_again_sighting"].forEach(k => delete row[k]);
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
    // Same as the database (schema.sql v1.44): "seen again" only through useSighting(), for everyone; the tag hash only when posting.
    if (["seen_again_area", "seen_again_at", "seen_again_lat", "seen_again_lng", "seen_again_sighting"].some(k => k in patch)) throw new Error("not_allowed: use_sighting only");
    if ("tag_hash" in patch && !(this.db.profile && this.db.profile.is_admin)) throw new Error("not_allowed: tag code is set when posting");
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
  async useSighting(id) {
    const s = this.db.sightings.find(x => x.id === id), c = s && this.db.cases.find(k => k.id === s.case_id);
    if (!c || c.owner_id !== this.uid || c.kind !== "lost" || c.status !== "open" || s.hidden) throw new Error("not_allowed: sighting");
    const r = v => (v == null ? null : Math.round(+v * 1000) / 1000);
    Object.assign(c, { seen_again_area: String(s.area).trim(), seen_again_at: s.seen_at, seen_again_lat: r(s.lat), seen_again_lng: r(s.lng), seen_again_sighting: s.id }); this._save();
  }
  async clearSeenAgain(caseId) {
    const c = this.db.cases.find(k => k.id === caseId); if (!c || c.owner_id !== this.uid) throw new Error("not_allowed: seen_again");
    this._clearSeen(c); this._save();
  }
  async hideSighting(id) {
    const x = this.db.sightings.find(s => s.id === id), c = x && this.db.cases.find(k => k.id === x.case_id);
    if (!c || !(c.owner_id === this.uid || (this.db.profile || {}).is_admin)) throw new Error("not_allowed: sighting");
    x.hidden = true; this.db.cases.forEach(k => { if (k.seen_again_sighting === id) this._clearSeen(k); }); this._save();
  }
  async deleteSighting(id) {
    const x = this.db.sightings.find(s => s.id === id);
    if (!x || !(x.reporter_id === this.uid || (this.db.profile || {}).is_admin)) throw new Error("not_allowed: sighting");
    this.db.sightings = this.db.sightings.filter(s => s.id !== id); this.db.cases.forEach(k => { if (k.seen_again_sighting === id) this._clearSeen(k); }); this._save();
  }
  // v1.45 (B20261228121920): the "seen here again" copy goes with its sighting (schema.sql v1.45 trigger).
  _clearSeen(c) { Object.assign(c, { seen_again_area: null, seen_again_at: null, seen_again_lat: null, seen_again_lng: null, seen_again_sighting: null }); }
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
  const base = { owner_id: "example", status: "open", example: true, photos: [], public_whatsapp: null, on_map: true }; // v1.46: invented examples show on the map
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
