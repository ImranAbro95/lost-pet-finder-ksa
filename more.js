// v1.18 "More" pages: Pet care (neighbour sitting), Adopt (free only), Vets & health (places, ratings, emergency, tips) and Help.
// Everything here is free: no money on the platform. Text is screened like posts (guard.js screenMore) and the database
// checks every rule again (supabase/schema.sql section 19). Exact places are shared only in the private two-person chat.
import { STRINGS, CITIES, RIYADH_DISTRICTS, countryById, countryOf, citiesIn, getCountry, defaultCity } from "./i18n.js";
import { icon } from "./icons.js";
import { screenMore, textsHavePhone, MORE_SPECIES, MORE_LIMITS, LIMITS, redFlag } from "./guard.js";
import { shrink } from "./data.js";
import { myLocation } from "./geo.js";
import { HELP } from "./help.js";

let X = null; // set by app.js: { store, lang, app, cfg, toast, requireAccount, needLogin, errMsg, route, help }
export function initMore(ctx) { X = ctx; }
const S = () => X.store(), L = () => X.lang(), A = () => X.app;
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const t = k => { const l = L(); return STRINGS[l] && STRINGS[l][k] != null ? STRINGS[l][k] : ((STRINGS.en || {})[k] != null ? STRINGS.en[k] : k); };
const today = () => new Date().toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const cityOf = id => CITIES.find(c => c.id === id) || CITIES.find(c => c.id === countryById(getCountry()).other);
// v1.24: lists and forms show only the visitor's country (Saudi Arabia, UAE or Pakistan).
const myCities = () => citiesIn(getCountry());
const inCountry = rows => rows.filter(r => countryOf(r.city) === getCountry());
const cityName = id => cityOf(id)[L()] || cityOf(id).en;
const sp = s => t("sp_" + s);
const shortId = id => String(id || "").replace(/[^a-z0-9]/gi, "").slice(-4).toUpperCase();
const safeImg = u => typeof u === "string" && (u.startsWith("https://") || u.startsWith("data:image/")) ? u : null;
const fmtDate = d => { try { return new Intl.DateTimeFormat(L() === "ar" ? "ar-u-ca-gregory-nu-latn" : "en-GB", { dateStyle: "medium" }).format(new Date(d + (String(d).length === 10 ? "T12:00:00" : ""))); } catch (e) { return d; } };
const fmtWhen = iso => { try { return new Intl.DateTimeFormat(L() === "ar" ? "ar-u-ca-gregory-nu-latn" : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)); } catch (e) { return String(iso).slice(0, 16).replace("T", " "); } };
const sep = () => (L() === "ar" ? "، " : ", ");
const place = x => [x.district, cityName(x.city)].filter(Boolean).join(sep());
const opt = (v, label, sel) => `<option value="${esc(v)}"${sel ? " selected" : ""}>${esc(label)}</option>`;
const chip = (name, value, label, checked, type = "radio") => `<label class="chip"><input type="${type}" name="${name}" value="${esc(value)}"${checked ? " checked" : ""}><span>${esc(label)}</span></label>`;
const districtList = id => `<datalist id="${id}">${(getCountry() === "sa" ? RIYADH_DISTRICTS : []).map(x => `<option value="${esc(L() === "ar" ? x[1] : x[0])}">`).join("")}</datalist>`;
const empty = (msg, href, label) => `<div class="empty">${icon("paw")}<p>${esc(msg)}</p>${href ? `<a class="btn primary" href="${href}">${esc(label)}</a>` : ""}</div>`;
const say = (el, msg) => { el.textContent = msg || ""; el.hidden = !msg; if (msg) el.scrollIntoView({ block: "center", behavior: "smooth" }); };
const heldReason = r => t("heldReason_" + r) || r;
function moreErr(e) {
  const m = String((e && (e.message || e.details)) || "");
  if (/bad_dates/.test(m)) return t("errCareDates");
  if (/own (request|listing)/.test(m)) return t("errOwnItem");
  if (/already (offered|applied)|duplicate key/.test(m)) return t("errAlready");
  if (/not open|already accepted|already chosen|already closed/.test(m)) return t("errNotOpen");
  if (/rate_limit: care requests/.test(m)) return t("errCareOpen");
  if (/rate_limit: care offers/.test(m)) return t("errOffersDay");
  if (/rate_limit: adoption listings/.test(m)) return t("errListingsMonth");
  if (/rate_limit: adoption applications/.test(m)) return t("errAppsDay");
  if (/rate_limit: (ratings|vet suggestions)/.test(m)) return t("errMoreDay");
  return X.errMsg(e);
}

export { redFlag }; // v1.37: lives in guard.js so My posts can warn without loading this file

/* ---------- router ---------- */
export const isMoreRoute = h => /^(more|care|care-.+|adopt|adopt-.+|vets|emergency|tips|help)$/.test(h);
export async function routeMore(h) {
  if (h === "more") return viewMore();
  if (h === "care") return viewCareList();
  if (h === "care-new") { if (await X.requireAccount("#care-new")) viewCareNew(); return; }
  if (h.startsWith("care-")) return viewCare(h.slice(5));
  if (h === "adopt") return viewAdoptList();
  if (h === "adopt-new") { if (await X.requireAccount("#adopt-new")) viewAdoptNew(); return; }
  if (h.startsWith("adopt-")) return viewAdopt(h.slice(6));
  if (h === "vets") return viewVets();
  if (h === "emergency") return viewEmergency();
  if (h === "tips") return viewTips();
  if (h === "help") return viewHelp();
}

/* ---------- More (hub) ---------- */
function viewMore() {
  const card = (href, ic, title, sub, id) => `<a class="more-card" id="${id}" href="${href}">${icon(ic)}<div><b>${esc(t(title))}</b><span>${esc(t(sub))}</span></div>${icon("arrow", "ic flip")}</a>`;
  A().innerHTML = `<div class="page-head"><div><h1>${esc(t("moreTitle"))}</h1><p>${esc(t("moreSub"))}</p></div></div>
    <a class="btn urgent emergency-btn" href="#emergency" id="moreEmergency">${icon("alert")}${esc(t("emergencyBtn"))}</a>
    <div class="more-grid">${card("#care", "heart", "careTitle", "careSub", "moreCare")}${card("#adopt", "home", "adoptTitle", "adoptSub", "moreAdopt")}
      ${card("#vets", "vet", "vetsTitle", "vetsSub", "moreVets")}${card("#help", "help", "helpTitle", "helpSub", "moreHelp")}
      ${card("#pets", "paw", "petsTitle", "petsCardSub", "morePets")}</div>
    <p class="notice" id="moreFree">${icon("shield")}<span>${esc(t("moreFree"))}</span></p>`;
}

/* ---------- shared pieces ---------- */
function acksHtml(prefix, keys) {
  return `<fieldset class="acks" id="${prefix}Acks"><legend>${esc(t("acksTitle"))}</legend>
    ${keys.map((k, i) => `<label class="check"><input type="checkbox" id="${prefix}Ack${i}" data-ack><span>${esc(t(k))}</span></label>`).join("")}</fieldset>`;
}
const acksOk = root => [...root.querySelectorAll("[data-ack]")].every(x => x.checked);
const CARE_ACKS = ["ackAdult", "ackFreeFavour", "ackMeetFirst", "ackConnectOnly", "ackNoWild"];
const LIST_ACKS = ["ackOwner", "ackNoWild", "ackNoMoney"];
const APPLY_ACKS = ["ackNoPayBeforeMeet", "ackWholeLife"];

function reportHtml(kind, id) {
  return `<details class="msg-report more-report"><summary>${esc(t("reportItem"))}</summary><div class="stack">
    <p class="small muted report-time">${esc(t("reportTime"))}</p>
    <textarea data-rtext="${esc(kind)}:${esc(id)}" maxlength="300" placeholder="${esc(t("reportItemPh"))}" aria-label="${esc(t("reportItemPh"))}"></textarea>
    <button class="btn sm" type="button" data-report="${esc(kind)}:${esc(id)}" aria-label="${esc(t("reportItem"))}">${esc(t("reportItem"))}</button></div></details>`;
}
function wireReports(root, next) {
  root.querySelectorAll("[data-report]").forEach(b => b.onclick = async () => {
    const [kind, ...rest] = b.dataset.report.split(":"), id = rest.join(":");
    const ta = root.querySelector(`[data-rtext="${CSS.escape(b.dataset.report)}"]`);
    if (!(await X.requireAccount(next))) return;
    try { await S().reportItem(kind, id, (ta && ta.value.trim()) || "unspecified"); if (ta) ta.value = ""; b.closest("details").open = false; X.toast(t("reported")); }
    catch (e) { if (!X.needLogin(e, next)) { console.error(e); X.toast(moreErr(e)); } }
  });
}
function checklistHtml(key, items, title) {
  let saved = {}; try { saved = JSON.parse(localStorage.getItem("lpf-check-" + key) || "{}") || {}; } catch (e) { saved = {}; }
  return `<div class="panel stack checklist" id="checklist" data-key="${esc(key)}"><h3>${icon("check")} ${esc(t(title))}</h3>
    ${items.map((k, i) => `<label class="check"><input type="checkbox" data-ci="${i}"${saved[i] ? " checked" : ""}><span>${esc(t(k))}</span></label>`).join("")}
    <p class="help">${esc(t("checklistNote"))}</p></div>`;
}
function wireChecklist() {
  const box = document.getElementById("checklist"); if (!box) return;
  box.querySelectorAll("[data-ci]").forEach(c => c.onchange = () => {
    const o = {}; box.querySelectorAll("[data-ci]").forEach(x => { if (x.checked) o[x.dataset.ci] = 1; });
    try { localStorage.setItem("lpf-check-" + box.dataset.key, JSON.stringify(o)); } catch (e) { /* optional, this device only */ }
  });
}
const mapsPin = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
const osmPin = (lat, lng) => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;

// Private two-person chat (care: owner + accepted helper; adoption: lister + chosen adopter).
function chatHtml(otherId) {
  return `<div class="panel stack chat" id="chatBox"><h3>${icon("message")} ${esc(t("chatTitle"))} <bdi>${esc(t("neighbour"))} ${esc(shortId(otherId))}</bdi></h3>
    <p class="help" id="chatPrivacy">${icon("shield")} ${esc(t("chatPrivacy"))}</p>
    <div class="list" id="chatList"></div>
    <label><span class="lbl">${esc(t("chatWrite"))}</span><textarea id="chatBody" maxlength="1000" dir="auto"></textarea></label>
    <div class="row"><button class="btn sm primary" type="button" id="chatSend">${icon("send")}${esc(t("sendMsg"))}</button>
      <button class="btn sm" type="button" id="chatPin">${icon("pin")}${esc(t("chatShareLoc"))}</button></div>
    <p class="meta" id="chatMsg" role="status" aria-live="polite"></p></div>`;
}
async function wireChat(kind, threadId, otherId, next) {
  const list = document.getElementById("chatList"); if (!list) return;
  const draw = async () => {
    const msgs = await S().chat(kind, threadId).catch(() => []);
    list.innerHTML = msgs.length ? msgs.map(m => {
      const mine = m.from_id === S().uid;
      const warn = !mine ? X.msgWarns(m.body) : ""; // v1.40: same pills as the inbox (money, code, link, no video, courier)
      return `<div class="msg ${mine ? "mine" : ""}" data-chat="${esc(m.id)}"><div class="who">${esc(mine ? t("you") : t("neighbour") + " " + shortId(m.from_id))} · <bdi>${esc(fmtWhen(m.created_at))}</bdi></div>
        ${warn}<p dir="auto" style="margin:.3em 0;white-space:pre-wrap">${esc(m.body)}</p>
        ${m.lat != null && m.lng != null ? `<div class="row"><a class="btn sm" target="_blank" rel="noopener noreferrer" href="${esc(mapsPin(m.lat, m.lng))}">${icon("pin")}${esc(t("openGoogleMaps"))}</a>
          <a class="btn sm" target="_blank" rel="noopener noreferrer" href="${esc(osmPin(m.lat, m.lng))}">${esc(t("openOsm"))}</a></div>` : ""}
        ${!mine ? reportHtml("chat", m.id) : ""}</div>`;
    }).join("") : `<p class="muted" id="chatEmpty">${esc(t("chatEmpty"))}</p>`;
    wireReports(list, next);
  };
  const send = async (body, pin) => {
    try { await S().sendChat(kind, threadId, otherId, body, pin); document.getElementById("chatBody").value = ""; X.toast(t("msgSent")); await draw(); }
    catch (e) { if (!X.needLogin(e, next)) { console.error(e); X.toast(moreErr(e)); } }
  };
  document.getElementById("chatSend").onclick = () => { const b = document.getElementById("chatBody").value.trim(); if (b) send(b, null); };
  document.getElementById("chatPin").onclick = async () => {
    const msg = document.getElementById("chatMsg"); msg.textContent = t("locBusy");
    try { const p = await myLocation(); msg.textContent = ""; await send((document.getElementById("chatBody").value.trim() || t("chatPinBody")), p); }
    catch (e) { msg.textContent = t("locDenied"); }
  };
  await draw();
}

/* ---------- Pet care ---------- */
function careCard(r) {
  return `<a class="card more-item" href="#care-${esc(r.id)}" data-care="${esc(r.id)}"><div class="body">
    <div class="badges"><span class="pill free">${esc(t("freePill"))}</span> <span class="pill soft">${esc(sp(r.species))}</span>${r.held_for && r.status !== "hidden" ? ` <span class="pill held">${esc(t("heldPill"))}</span>` : ""}${r.status !== "open" ? ` <span class="pill soft">${esc(t("careSt_" + r.status))}</span>` : ""}</div>
    <div class="title">${esc(fmtDate(r.start_date))} – ${esc(fmtDate(r.end_date))}</div>
    <div class="meta">${icon("pin")}<span dir="auto">${esc(place(r))}</span></div>
    <p class="clamp" dir="auto">${esc(r.needs)}</p></div></a>`;
}
async function viewCareList() {
  const sel = (id, all, opts) => `<select id="${id}" aria-label="${esc(t(id === "cfSpecies" ? "fSpecies" : "fCity"))}"><option value="">${esc(t(all))}</option>${opts}</select>`;
  A().innerHTML = `<a class="crumb" href="#more">${icon("arrow", "ic flip-back")} ${esc(t("moreTitle"))}</a>
    <div class="page-head"><div><h1>${esc(t("careTitle"))}</h1><p>${esc(t("careIntro"))}</p></div><a class="btn primary" href="#care-new" id="careNewBtn">${icon("heart")}${esc(t("careNew"))}</a></div>
    <ol class="steps-mini" id="careHow">${["careHow1", "careHow2", "careHow3"].map(k => `<li>${esc(t(k))}</li>`).join("")}</ol>
    <p class="notice">${icon("shield")}<span>${esc(t("careFreeNote"))}</span></p>
    <div class="filters" role="search">${sel("cfSpecies", "allSpecies", MORE_SPECIES.map(s => opt(s, sp(s))).join(""))}${sel("cfCity", "allCities", myCities().map(c => opt(c.id, c[L()])).join(""))}</div>
    <div class="grid" id="careList"></div>
    <div id="careMine"></div>`;
  const draw = async () => {
    const rows = inCountry(await S().listCare({ species: document.getElementById("cfSpecies").value, city: document.getElementById("cfCity").value }));
    document.getElementById("careList").innerHTML = rows.map(careCard).join("") || empty(t("careEmpty"), "#care-new", t("careNew"));
  };
  ["cfSpecies", "cfCity"].forEach(id => document.getElementById(id).addEventListener("change", draw));
  await draw();
  if (S().uid) {
    const [mine, offers] = await Promise.all([S().myCare(), S().myOffers()]);
    const box = document.getElementById("careMine");
    box.innerHTML = `${mine.length ? `<div class="section-head"><h2>${esc(t("careMineTitle"))}</h2></div><div class="grid">${mine.map(careCard).join("")}</div>` : ""}
      ${offers.length ? `<div class="section-head"><h2>${esc(t("careOffersMine"))}</h2></div><div class="list">${offers.map(o => `<div class="msg"><a href="#care-${esc(o.request_id)}">${esc(t("careRequest"))}</a>
        <span class="pill soft">${esc(t("offerSt_" + o.status))}</span>${o.held_for ? ` <span class="pill held">${esc(t("heldPill"))}</span>` : ""}<p dir="auto" style="margin:.3em 0">${esc(o.note)}</p></div>`).join("")}</div>` : ""}`;
  }
}

function viewCareNew() {
  const d0 = today();
  A().innerHTML = `<div class="form-wrap"><a class="crumb" href="#care">${icon("arrow", "ic flip-back")} ${esc(t("careTitle"))}</a>
    <form class="panel stack" id="careForm" novalidate><h1>${esc(t("careNew"))}</h1><p class="muted">${esc(t("careNewSub"))}</p>
    <div class="fieldset-q">${esc(t("fSpecies"))}</div><div class="chips" id="crSpecies">${MORE_SPECIES.map((s, i) => chip("crSpecies", s, sp(s), i === 0)).join("")}</div>
    <div class="row two"><label><span class="lbl">${esc(t("careStart"))}</span><input id="crStart" type="date" min="${d0}" value="${addDays(d0, 1)}"></label>
      <label><span class="lbl">${esc(t("careEnd"))}</span><input id="crEnd" type="date" min="${d0}" max="${addDays(d0, 31)}" value="${addDays(d0, 3)}"></label></div>
    <p class="help">${esc(t("careDatesHelp"))}</p>
    <label><span class="lbl">${esc(t("fCity"))}</span><select id="crCity">${myCities().map(c => opt(c.id, c[L()], c.id === defaultCity())).join("")}</select></label>
    <label><span class="lbl">${esc(t("fDistrict"))}</span><input id="crDistrict" maxlength="80" dir="auto" list="crDl" autocomplete="off">${districtList("crDl")}</label>
    <p class="help" id="crPrivacy">${icon("shield")} ${esc(t("careDistrictOnly"))}</p>
    <label><span class="lbl">${esc(t("careNeeds"))}</span><textarea id="crNeeds" maxlength="1000" dir="auto" rows="4" placeholder="${esc(t("careNeedsPh"))}"></textarea></label>
    ${acksHtml("cr", CARE_ACKS)}
    <p class="err" id="crErr" role="alert" hidden></p>
    <div class="row"><button class="btn primary" type="submit" id="crSend">${esc(t("careSubmit"))}</button><a class="btn" href="#care">${esc(t("cancel"))}</a></div></form></div>`;
  const f = document.getElementById("careForm"), err = document.getElementById("crErr");
  document.getElementById("crStart").addEventListener("change", e => { const end = document.getElementById("crEnd"); end.min = e.target.value; end.max = addDays(e.target.value, MORE_LIMITS.careDays); if (end.value < end.min) end.value = end.min; });
  f.onsubmit = async ev => {
    ev.preventDefault();
    const v = id => document.getElementById(id).value.trim();
    const row = { species: (f.querySelector('input[name="crSpecies"]:checked') || {}).value, start_date: v("crStart"), end_date: v("crEnd"), city: v("crCity"), district: v("crDistrict"), needs: v("crNeeds") };
    const days = (Date.parse(row.end_date) - Date.parse(row.start_date)) / 864e5;
    if (!row.start_date || !row.end_date || row.start_date < today() || !(days >= 0 && days <= MORE_LIMITS.careDays)) return say(err, t("errCareDates"));
    if (!row.district) return say(err, t("errRequired") + t("fDistrict"));
    if (!row.needs) return say(err, t("errRequired") + t("careNeeds"));
    if (textsHavePhone([row.district, row.needs])) return say(err, t("errPhoneText"));
    if (!acksOk(f)) return say(err, t("errAcks"));
    say(err, "");
    const btn = document.getElementById("crSend"); btn.disabled = true;
    try {
      if ((await S().careOpenCount()) >= MORE_LIMITS.careOpen) { const e = new Error("rate_limit: care requests"); e.code = "limit"; throw e; }
      const id = await S().createCare(row);
      const saved = await S().getCare(id).catch(() => null);
      X.toast(saved && saved.held_for ? t("heldToast") : t("careSaved")); location.hash = "#care-" + id;
    } catch (e) { if (!X.needLogin(e, "#care-new")) { console.error(e); say(err, moreErr(e)); } btn.disabled = false; }
  };
}

async function viewCare(id) {
  const r = await S().getCare(id);
  if (!r) { A().innerHTML = empty(t("notFound"), "#care", t("careTitle")); return; }
  const me = S().uid, mine = !!me && r.owner_id === me;
  const offers = me ? await S().listOffers(id).catch(() => []) : [];
  const myOffer = offers.find(o => o.helper_id === me);
  const accepted = offers.find(o => o.id === r.accepted_offer && o.status === "accepted");
  const helper = accepted ? accepted.helper_id : (myOffer && myOffer.status === "accepted" ? me : null);
  const party = mine || (helper && helper === me);
  const next = "#care-" + id;
  A().innerHTML = `<a class="crumb" href="#care">${icon("arrow", "ic flip-back")} ${esc(t("careTitle"))}</a>
  <div class="form-wrap stack">
    <div class="case-head"><div class="row"><span class="pill free">${esc(t("freePill"))}</span> <span class="pill soft" id="careStatus">${esc(t("careSt_" + r.status))}</span></div>
      <h1>${esc(t("careRequestFor").replace("{s}", sp(r.species)))}</h1>
      <p class="muted" style="margin:0">${icon("calendar")} <bdi>${esc(fmtDate(r.start_date))} – ${esc(fmtDate(r.end_date))}</bdi> · ${icon("pin")} <span dir="auto" id="carePlace">${esc(place(r))}</span></p></div>
    ${mine && r.held_for && r.status !== "hidden" ? `<p class="notice" id="heldNote" role="note">${icon("shield")}<span>${esc(t("heldNoteMore").replace("{r}", heldReason(r.held_for)))}</span></p>` : ""}
    <div class="panel"><h3>${esc(t("careNeeds"))}</h3><p dir="auto" style="margin:0;white-space:pre-wrap" id="careNeeds">${esc(r.needs)}</p>
      <p class="help" style="margin-top:8px">${icon("shield")} ${esc(t("careDistrictOnly"))}</p></div>
    <div id="careAction"></div>
    ${party && (r.status === "matched" || r.status === "done") ? checklistHtml("care-" + id, ["meet1", "meet2", "meet3", "meet4", "meet5"], "meetTitle") + chatHtml(mine ? helper : r.owner_id) : ""}
    ${r.thank_note && party ? `<div class="panel" id="thankNote"><h3>${icon("heart")} ${esc(t("thankTitle"))}</h3><p dir="auto" style="margin:0">${esc(r.thank_note)}</p></div>` : ""}
    <p class="notice">${icon("shield")}<span>${esc(t("careSafety"))}</span></p>
    ${!mine ? reportHtml("care", r.id) : ""}
  </div>`;
  const box = document.getElementById("careAction");
  if (mine) {
    const pending = offers.filter(o => o.status === "pending" && !o.held_for);
    box.innerHTML = `<div class="panel stack" id="careOwner"><h3>${esc(t("careOffersTitle"))}</h3>
      ${r.status === "open" ? (pending.length ? `<div class="list" id="offerList">${pending.map(o => `<div class="msg" data-offer="${esc(o.id)}"><div class="who">${esc(t("neighbour"))} ${esc(shortId(o.helper_id))} · <bdi>${esc(fmtWhen(o.created_at))}</bdi></div>
        <p dir="auto" style="margin:.3em 0">${esc(o.note)}</p><div class="row"><button class="btn sm found" type="button" data-accept="${esc(o.id)}">${esc(t("careAccept"))}</button></div>${reportHtml("offer", o.id)}</div>`).join("")}</div>
        <p class="help">${esc(t("careAcceptHelp"))}</p>` : `<p class="muted" id="offerNone">${esc(t("careNoOffers"))}</p>`)
        : accepted ? `<p id="careAccepted">${icon("check")} ${esc(t("careAcceptedOwner").replace("{n}", shortId(accepted.helper_id)))}</p>` : ""}
      ${r.status === "matched" ? `<label><span class="lbl">${esc(t("thankLabel"))} <small class="opt">${esc(t("optional"))}</small></span><textarea id="thankText" maxlength="300" dir="auto" rows="2"></textarea></label>
        <p class="help">${esc(t("noStars"))}</p>` : ""}
      <div class="row">${r.status === "matched" ? `<button class="btn sm found" type="button" id="careDone">${esc(t("careDone"))}</button>` : ""}
        ${r.status === "open" || r.status === "matched" ? `<button class="btn sm" type="button" id="careClose">${esc(t("careClose"))}</button>` : ""}
        <button class="btn sm" type="button" id="careDelete">${esc(t("careDelete"))}</button></div></div>`;
    box.querySelectorAll("[data-accept]").forEach(b => b.onclick = async () => {
      try { await S().acceptOffer(b.dataset.accept); X.toast(t("careAcceptedToast")); X.route(); } catch (e) { console.error(e); X.toast(moreErr(e)); }
    });
    const fin = done => async () => { try { await S().finishCare(id, done, (document.getElementById("thankText") || {}).value || null); X.toast(t("saved2")); X.route(); } catch (e) { console.error(e); X.toast(moreErr(e)); } };
    const dn = document.getElementById("careDone"); if (dn) dn.onclick = fin(true);
    const cl = document.getElementById("careClose"); if (cl) cl.onclick = fin(false);
    const del = document.getElementById("careDelete");
    del.onclick = async () => { if (!del.dataset.armed) { del.dataset.armed = "1"; del.textContent = t("confirmDelete"); return; } try { await S().deleteCare(id); location.hash = "#care"; } catch (e) { X.toast(moreErr(e)); } };
  } else if (myOffer) {
    box.innerHTML = `<div class="panel stack" id="myOffer"><h3>${esc(t("careYourOffer"))}</h3><p dir="auto" style="margin:0">${esc(myOffer.note)}</p>
      <p><span class="pill soft" id="myOfferStatus">${esc(t("offerSt_" + myOffer.status))}</span>${myOffer.held_for ? ` <span class="pill held">${esc(t("heldPill"))}</span>` : ""}</p>
      ${myOffer.status === "not_chosen" ? `<p class="muted" id="notChosen">${esc(t("careNotChosen"))}</p>` : ""}</div>`;
  } else if (r.status === "open") {
    box.innerHTML = `<div class="panel stack" id="offerPanel"><h3>${icon("heart")} ${esc(t("careHelpTitle"))}</h3><p class="muted" style="margin:0">${esc(t("careHelpIntro"))}</p>
      <div><button class="btn primary" type="button" id="offerOpen">${esc(t("careHelpBtn"))}</button></div>
      <form class="stack" id="offerForm" novalidate hidden>
        <label><span class="lbl">${esc(t("careOfferNote"))}</span><textarea id="offerNote" maxlength="300" dir="auto" rows="3" placeholder="${esc(t("careOfferPh"))}"></textarea></label>
        ${acksHtml("of", CARE_ACKS)}
        <p class="err" id="offerErr" role="alert" hidden></p>
        <div><button class="btn primary" type="submit" id="offerSend">${esc(t("careOfferSend"))}</button></div></form></div>`;
    document.getElementById("offerOpen").onclick = async () => {
      if (!(await X.requireAccount(next))) return;
      document.getElementById("offerForm").hidden = false; document.getElementById("offerOpen").hidden = true; document.getElementById("offerNote").focus();
    };
    const f = document.getElementById("offerForm"), err = document.getElementById("offerErr");
    f.onsubmit = async ev => {
      ev.preventDefault();
      const note = document.getElementById("offerNote").value.trim();
      if (!note) return say(err, t("errRequired") + t("careOfferNote"));
      if (textsHavePhone([note])) return say(err, t("errPhoneText"));
      if (!acksOk(f)) return say(err, t("errAcks"));
      say(err, "");
      try {
        if ((await S().offersToday()) >= MORE_LIMITS.offersPerDay) { const e = new Error("rate_limit: care offers"); e.code = "limit"; throw e; }
        await S().offerCare(id, note); X.toast(t("careOfferSent")); X.route();
      } catch (e) { if (!X.needLogin(e, next)) { console.error(e); say(err, moreErr(e)); } }
    };
  }
  wireReports(A(), next); wireChecklist();
  if (party && (r.status === "matched" || r.status === "done")) await wireChat("care", id, mine ? helper : r.owner_id, next);
}

/* ---------- Adoption ---------- */
function adoptCard(x) {
  const src = safeImg((x.photos || [])[0]);
  const band = x.status === "open" ? `${t("adoptSt_open")} · ${t("freePill")}` : t("adoptSt_" + x.status);
  return `<a class="card flyer" href="#adopt-${esc(x.id)}" data-adopt="${esc(x.id)}"><div class="band adopt" data-band="adopt">${icon("home")}<span>${esc(band)}</span></div><div class="photo"><div class="thumb">${src ? `<img src="${esc(src)}" alt="${esc(x.pet_name || sp(x.species))}" loading="lazy">` : `<div class="ph">${icon("paw")}<span>${esc(sp(x.species))}</span></div>`}</div>
    ${x.held_for && x.status !== "hidden" ? `<div class="badges"><span class="pill held">${esc(t("heldPill"))}</span></div>` : ""}</div>
    <div class="body"><div class="title"><bdi>${esc(x.pet_name || sp(x.species))}</bdi></div>
    <div class="meta">${esc(sp(x.species))} · ${esc(t(x.age_group))}</div>
    <div class="meta">${icon("pin")}<span dir="auto">${esc(place(x))}</span></div></div></a>`;
}
async function viewAdoptList() {
  const sel = (id, all, opts, lab) => `<select id="${id}" aria-label="${esc(t(lab))}"><option value="">${esc(t(all))}</option>${opts}</select>`;
  A().innerHTML = `<a class="crumb" href="#more">${icon("arrow", "ic flip-back")} ${esc(t("moreTitle"))}</a>
    <div class="page-head"><div><h1>${esc(t("adoptTitle"))}</h1><p>${esc(t("adoptIntro"))}</p></div><a class="btn primary" href="#adopt-new" id="adoptNewBtn">${icon("home")}${esc(t("adoptNew"))}</a></div>
    <p class="notice">${icon("shield")}<span>${esc(t("adoptFreeNote"))}</span></p>
    <div class="filters" role="search">${sel("afSpecies", "allSpecies", MORE_SPECIES.map(s => opt(s, sp(s))).join(""), "fSpecies")}${sel("afCity", "allCities", myCities().map(c => opt(c.id, c[L()])).join(""), "fCity")}</div>
    <div class="grid" id="adoptList"></div><div id="adoptMine"></div>`;
  const draw = async () => {
    const rows = inCountry(await S().listAdopt({ species: document.getElementById("afSpecies").value, city: document.getElementById("afCity").value }));
    document.getElementById("adoptList").innerHTML = rows.map(adoptCard).join("") || empty(t("adoptEmpty"), "#adopt-new", t("adoptNew"));
  };
  ["afSpecies", "afCity"].forEach(id => document.getElementById(id).addEventListener("change", draw));
  await draw();
  if (S().uid) {
    const [mine, apps] = await Promise.all([S().myAdopt(), S().myApps()]);
    document.getElementById("adoptMine").innerHTML = `${mine.length ? `<div class="section-head"><h2>${esc(t("adoptMineTitle"))}</h2></div><div class="grid">${mine.map(adoptCard).join("")}</div>` : ""}
      ${apps.length ? `<div class="section-head"><h2>${esc(t("adoptAppsMine"))}</h2></div><div class="list">${apps.map(a => `<div class="msg"><a href="#adopt-${esc(a.listing_id)}">${esc(t("adoptListing"))}</a>
        <span class="pill soft">${esc(t("appSt_" + a.status))}</span></div>`).join("")}</div>` : ""}`;
  }
}

// A small picture fingerprint (8x8 average hash) so the same photo used again by someone else can be flagged.
async function photoHash(blob) {
  try {
    const bmp = await createImageBitmap(blob); const cv = document.createElement("canvas"); cv.width = 8; cv.height = 8;
    const g = cv.getContext("2d"); g.drawImage(bmp, 0, 0, 8, 8); const d = g.getImageData(0, 0, 8, 8).data; const px = [];
    for (let i = 0; i < 64; i++) px.push((d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000);
    const avg = px.reduce((a, b) => a + b, 0) / 64; let hex = "";
    for (let i = 0; i < 64; i += 4) hex += (((px[i] > avg) << 3) | ((px[i + 1] > avg) << 2) | ((px[i + 2] > avg) << 1) | (px[i + 3] > avg ? 1 : 0)).toString(16);
    return hex;
  } catch (e) { return null; }
}

function viewAdoptNew() {
  const yn = (name) => ["yes", "no", "unknown"].map(v => chip(name, v, t("yn_" + v), v === "unknown")).join("");
  A().innerHTML = `<div class="form-wrap"><a class="crumb" href="#adopt">${icon("arrow", "ic flip-back")} ${esc(t("adoptTitle"))}</a>
    <form class="panel stack" id="adoptForm" novalidate><h1>${esc(t("adoptNew"))}</h1><p class="muted">${esc(t("adoptNewSub"))}</p>
    <div class="fieldset-q">${esc(t("fSpecies"))}</div><div class="chips">${MORE_SPECIES.map((s, i) => chip("adSpecies", s, sp(s), i === 0)).join("")}</div>
    <label class="drop" for="adPhotos">${icon("camera")}<b>${esc(t("addPhotos"))}</b><span>${esc(t("adoptPhotosHelp"))}</span><input id="adPhotos" type="file" accept="image/*" multiple></label>
    <div class="previews" id="adPrev"></div>
    <label><span class="lbl">${esc(t("fName"))} <small class="opt">${esc(t("optional"))}</small></span><input id="adName" maxlength="60" dir="auto" autocomplete="off"></label>
    <div class="fieldset-q">${esc(t("fAge"))}</div><div class="chips">${["young", "adult", "senior", "unknown"].map(s => chip("adAge", s, t(s), s === "unknown")).join("")}</div>
    <div class="fieldset-q">${esc(t("fSex"))}</div><div class="chips">${["male", "female", "unknown"].map(s => chip("adSex", s, t(s), s === "unknown")).join("")}</div>
    <div class="fieldset-q">${esc(t("adVaccinated"))}</div><div class="chips">${yn("adVac")}</div>
    <div class="fieldset-q">${esc(t("adNeutered"))}</div><div class="chips">${yn("adNeu")}</div>
    <label><span class="lbl">${esc(t("adTemperament"))}</span><textarea id="adTemp" maxlength="500" dir="auto" rows="3" placeholder="${esc(t("adTemperamentPh"))}"></textarea></label>
    <label><span class="lbl">${esc(t("fCity"))}</span><select id="adCity">${myCities().map(c => opt(c.id, c[L()], c.id === defaultCity())).join("")}</select></label>
    <label><span class="lbl">${esc(t("fDistrict"))}</span><input id="adDistrict" maxlength="80" dir="auto" list="adDl" autocomplete="off">${districtList("adDl")}</label>
    <p class="help">${icon("shield")} ${esc(t("adoptDistrictOnly"))}</p>
    ${acksHtml("ad", LIST_ACKS)}
    <p class="err" id="adErr" role="alert" hidden></p>
    <div class="row"><button class="btn primary" type="submit" id="adSend">${esc(t("adoptSubmit"))}</button><a class="btn" href="#adopt">${esc(t("cancel"))}</a></div></form></div>`;
  let files = [];
  const drawPrev = () => {
    const prev = document.getElementById("adPrev"); prev.innerHTML = "";
    files.forEach((f, i) => { const w = document.createElement("div"); w.className = "pv"; const img = document.createElement("img"); img.alt = ""; img.src = URL.createObjectURL(f);
      const x = document.createElement("button"); x.type = "button"; x.className = "pv-x"; x.innerHTML = icon("x"); x.setAttribute("aria-label", t("removePhoto")); x.onclick = () => { files.splice(i, 1); drawPrev(); };
      w.append(img, x); prev.append(w); });
  };
  document.getElementById("adPhotos").addEventListener("change", ev => { files = files.concat(Array.from(ev.target.files || []).filter(f => f.type.startsWith("image/"))).slice(0, 4); ev.target.value = ""; drawPrev(); });
  const f = document.getElementById("adoptForm"), err = document.getElementById("adErr");
  const radio = n => (f.querySelector(`input[name="${n}"]:checked`) || {}).value;
  f.onsubmit = async ev => {
    ev.preventDefault();
    const v = id => document.getElementById(id).value.trim();
    const row = { species: radio("adSpecies"), pet_name: v("adName") || null, age_group: radio("adAge"), sex: radio("adSex"), vaccinated: radio("adVac"), neutered: radio("adNeu"),
      temperament: v("adTemp"), city: v("adCity"), district: v("adDistrict") };
    if (!files.length) return say(err, t("errPhoto"));
    if (!row.temperament) return say(err, t("errRequired") + t("adTemperament"));
    if (!row.district) return say(err, t("errRequired") + t("fDistrict"));
    if (textsHavePhone([row.pet_name, row.temperament, row.district])) return say(err, t("errPhoneText"));
    if (!acksOk(f)) return say(err, t("errAcks"));
    say(err, "");
    const btn = document.getElementById("adSend"); btn.disabled = true; btn.textContent = t("saving");
    const photos = [];
    try {
      if ((await S().listingsThisMonth()) >= MORE_LIMITS.listingsPerMonth) { const e = new Error("rate_limit: adoption listings"); e.code = "limit"; throw e; }
      const hashes = [];
      for (const file of files) { const small = await shrink(file, 1280, 0.8); hashes.push(await photoHash(small)); photos.push(await S().uploadPhoto(small)); }
      const id = await S().createAdopt({ ...row, photos, photo_hashes: hashes.filter(Boolean) });
      const saved = await S().getAdopt(id).catch(() => null);
      X.toast(saved && saved.held_for ? t("heldToast") : t("adoptSaved")); location.hash = "#adopt-" + id;
    } catch (e) {
      if (X.needLogin(e, "#adopt-new")) return;
      console.error(e); if (photos.length) S().removePhotos(photos);
      say(err, moreErr(e)); btn.disabled = false; btn.textContent = t("adoptSubmit");
    }
  };
}

async function viewAdopt(id) {
  const x = await S().getAdopt(id);
  if (!x) { A().innerHTML = empty(t("notFound"), "#adopt", t("adoptTitle")); return; }
  const me = S().uid, mine = !!me && x.owner_id === me, next = "#adopt-" + id;
  const apps = me ? await S().listApps(id).catch(() => []) : [];
  const myApp = apps.find(a => a.applicant_id === me);
  const chosen = apps.find(a => a.id === x.chosen_app && a.status === "chosen");
  const adopter = chosen ? chosen.applicant_id : (myApp && myApp.status === "chosen" ? me : null);
  const party = mine || (adopter && adopter === me);
  const photos = (x.photos || []).map(safeImg).filter(Boolean);
  const fact = (k, val) => val ? `<dt>${esc(t(k))}</dt><dd dir="auto">${esc(val)}</dd>` : "";
  const isAdmin = !!((await S().getProfile().catch(() => null)) || {}).is_admin;
  A().innerHTML = `<a class="crumb" href="#adopt">${icon("arrow", "ic flip-back")} ${esc(t("adoptTitle"))}</a>
  <div class="case-grid">
    <div class="gallery"><div class="main" id="mainPhoto">${photos[0] ? `<img src="${esc(photos[0])}" alt="${esc(x.pet_name || sp(x.species))}">` : `<div class="ph">${icon("paw")}<span>${esc(sp(x.species))}</span></div>`}</div>
      ${photos.length > 1 ? `<div class="thumbs">${photos.map((p, i) => `<button type="button" data-i="${i}" class="${i === 0 ? "on" : ""}" aria-label="${esc(t("photo"))} ${i + 1}"><img src="${esc(p)}" alt=""></button>`).join("")}</div>` : ""}</div>
    <div class="stack">
      <div class="case-head"><div class="row"><span class="pill free">${esc(t("freePill"))}</span> <span class="pill soft" id="adoptStatus">${esc(t("adoptSt_" + x.status))}</span>
        ${isAdmin && x.photo_reused ? ` <span class="pill held" id="reusedPill">${esc(t("photoReused"))}</span>` : ""}</div>
        <h1><bdi>${esc(x.pet_name || sp(x.species))}</bdi></h1><p class="muted" style="margin:0">${icon("pin")} <span dir="auto">${esc(place(x))}</span></p></div>
      ${mine && x.held_for && x.status !== "hidden" ? `<p class="notice" id="heldNote" role="note">${icon("shield")}<span>${esc(t("heldNoteMore").replace("{r}", heldReason(x.held_for)))}</span></p>` : ""}
      <dl class="facts">${fact("fSpecies", sp(x.species))}${fact("fAge", t(x.age_group))}${fact("fSex", t(x.sex))}${fact("adVaccinated", t("yn_" + x.vaccinated))}${fact("adNeutered", t("yn_" + x.neutered))}${fact("area", place(x))}</dl>
      <div class="panel"><h3>${esc(t("adTemperament"))}</h3><p dir="auto" style="margin:0;white-space:pre-wrap">${esc(x.temperament)}</p></div>
      <div id="adoptAction"></div>
      ${party && (x.status === "matched" || x.status === "adopted") ? checklistHtml("adopt-" + id, ["hand1", "hand2", "hand3", "hand4"], "handTitle") + chatHtml(mine ? adopter : x.owner_id) : ""}
      <p class="notice">${icon("shield")}<span>${esc(t("adoptSafety"))}</span></p>
      ${!mine ? reportHtml("adoption", x.id) : ""}
    </div></div>`;
  A().querySelectorAll(".thumbs button").forEach(b => b.addEventListener("click", () => { const img = document.querySelector("#mainPhoto img"); if (img) img.src = photos[+b.dataset.i]; A().querySelectorAll(".thumbs button").forEach(y => y.classList.toggle("on", y === b)); }));
  const box = document.getElementById("adoptAction");
  if (mine) {
    const pending = apps.filter(a => a.status === "pending" && !a.held_for);
    box.innerHTML = `<div class="panel stack" id="adoptOwner"><h3>${esc(t("adoptAppsTitle"))}</h3>
      ${x.status === "open" ? (pending.length ? `<div class="list" id="appList">${pending.map(a => `<div class="msg" data-app="${esc(a.id)}"><div class="who">${esc(t("neighbour"))} ${esc(shortId(a.applicant_id))} · <bdi>${esc(fmtWhen(a.created_at))}</bdi></div>
        <p style="margin:.3em 0"><b>${esc(t("adHome"))}:</b> ${esc(t("home_" + a.home_type))}</p>
        ${a.other_pets ? `<p dir="auto" style="margin:.3em 0"><b>${esc(t("adOtherPets"))}:</b> ${esc(a.other_pets)}</p>` : ""}
        ${a.experience ? `<p dir="auto" style="margin:.3em 0"><b>${esc(t("adExperience"))}:</b> ${esc(a.experience)}</p>` : ""}
        <div class="row"><button class="btn sm found" type="button" data-choose="${esc(a.id)}">${esc(t("adoptChoose"))}</button></div>${reportHtml("application", a.id)}</div>`).join("")}</div>
        <p class="help">${esc(t("adoptChooseHelp"))}</p>` : `<p class="muted" id="appNone">${esc(t("adoptNoApps"))}</p>`)
        : chosen ? `<p id="adoptChosen">${icon("check")} ${esc(t("adoptChosenOwner").replace("{n}", shortId(chosen.applicant_id)))}</p>` : ""}
      <div class="row">${x.status === "matched" ? `<button class="btn sm found" type="button" id="adoptDone">${esc(t("adoptMarkAdopted"))}</button>` : ""}
        ${x.status === "open" || x.status === "matched" ? `<button class="btn sm" type="button" id="adoptClose">${esc(t("adoptClose"))}</button>` : ""}
        <button class="btn sm" type="button" id="adoptDelete">${esc(t("adoptDelete"))}</button></div></div>`;
    box.querySelectorAll("[data-choose]").forEach(b => b.onclick = async () => {
      try { await S().chooseApp(b.dataset.choose); X.toast(t("adoptChosenToast")); X.route(); } catch (e) { console.error(e); X.toast(moreErr(e)); }
    });
    const fin = adopted => async () => { try { await S().finishAdopt(id, adopted); X.toast(t("saved2")); X.route(); } catch (e) { console.error(e); X.toast(moreErr(e)); } };
    const dn = document.getElementById("adoptDone"); if (dn) dn.onclick = fin(true);
    const cl = document.getElementById("adoptClose"); if (cl) cl.onclick = fin(false);
    const del = document.getElementById("adoptDelete");
    del.onclick = async () => { if (!del.dataset.armed) { del.dataset.armed = "1"; del.textContent = t("confirmDelete"); return; } try { await S().deleteAdopt(id); location.hash = "#adopt"; } catch (e) { X.toast(moreErr(e)); } };
  } else if (myApp) {
    box.innerHTML = `<div class="panel stack" id="myApp"><h3>${esc(t("adoptYourApp"))}</h3>
      <p><span class="pill soft" id="myAppStatus">${esc(t("appSt_" + myApp.status))}</span>${myApp.held_for ? ` <span class="pill held">${esc(t("heldPill"))}</span>` : ""}</p>
      ${myApp.status === "not_chosen" ? `<p class="muted" id="foundHome">${esc(t("adoptFoundHome"))}</p>` : ""}</div>`;
  } else if (x.status === "open") {
    box.innerHTML = `<div class="panel stack" id="applyPanel"><h3>${icon("home")} ${esc(t("adoptApplyTitle"))}</h3>
      <div><button class="btn primary" type="button" id="applyOpen">${esc(t("adoptApplyBtn"))}</button></div>
      <form class="stack" id="applyForm" novalidate hidden>
        <div class="fieldset-q">${esc(t("adHome"))}</div><div class="chips">${["house", "apartment", "other"].map(h => chip("apHome", h, t("home_" + h), false)).join("")}</div>
        <label><span class="lbl">${esc(t("adOtherPets"))} <small class="opt">${esc(t("optional"))}</small></span><input id="apPets" maxlength="200" dir="auto"></label>
        <label><span class="lbl">${esc(t("adExperience"))} <small class="opt">${esc(t("optional"))}</small></span><textarea id="apExp" maxlength="500" dir="auto" rows="3"></textarea></label>
        ${acksHtml("ap", APPLY_ACKS)}
        <p class="err" id="apErr" role="alert" hidden></p>
        <div><button class="btn primary" type="submit" id="apSend">${esc(t("adoptApplySend"))}</button></div></form></div>`;
    document.getElementById("applyOpen").onclick = async () => {
      if (!(await X.requireAccount(next))) return;
      document.getElementById("applyForm").hidden = false; document.getElementById("applyOpen").hidden = true;
    };
    const f = document.getElementById("applyForm"), err = document.getElementById("apErr");
    f.onsubmit = async ev => {
      ev.preventDefault();
      const home = (f.querySelector('input[name="apHome"]:checked') || {}).value, pets = document.getElementById("apPets").value.trim(), exp = document.getElementById("apExp").value.trim();
      if (!home) return say(err, t("errRequired") + t("adHome"));
      if (textsHavePhone([pets, exp])) return say(err, t("errPhoneText"));
      if (!acksOk(f)) return say(err, t("errAcks"));
      say(err, "");
      try {
        if ((await S().appsToday()) >= MORE_LIMITS.applicationsPerDay) { const e = new Error("rate_limit: adoption applications"); e.code = "limit"; throw e; }
        await S().applyAdopt(id, { home_type: home, other_pets: pets || null, experience: exp || null }); X.toast(t("adoptApplied")); X.route();
      } catch (e) { if (!X.needLogin(e, next)) { console.error(e); say(err, moreErr(e)); } }
    };
  } else {
    box.innerHTML = `<p class="notice" id="foundHome">${icon("heart")}<span>${esc(t("adoptFoundHome"))}</span></p>`;
  }
  wireReports(A(), next); wireChecklist();
  if (party && (x.status === "matched" || x.status === "adopted")) await wireChat("adoption", id, mine ? adopter : x.owner_id, next);
}

/* ---------- Vets & health ---------- */
let here = null;       // { lat, lng } from "Use my location": kept only in this page's memory, never saved or sent
let pickedCity = null; // set from the visitor's country when the Vets page opens
let vetsCache = null;
async function loadPlaces() {
  if (!vetsCache) {
    let osm = [];
    try { const r = await fetch("vets.json", { cache: "no-cache" }); osm = r.ok ? await r.json() : []; } catch (e) { osm = []; }
    vetsCache = (Array.isArray(osm) ? osm : []).filter(p => p && isFinite(p.lat) && isFinite(p.lng) && p.name).map(p => ({ ...p, source: "osm" }));
  }
  const mine = await S().listVetPlaces().catch(() => []);
  return vetsCache.concat(mine.map(p => ({ ...p, id: "place-" + p.id, source: "user" })));
}
const km = (a, b) => { const R = 6371, r = x => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); };
const origin = () => here || { lat: cityOf(pickedCity).lat, lng: cityOf(pickedCity).lng };
const placeName = p => (L() === "ar" && p.name_ar) ? p.name_ar : p.name;
function gmapsNear() {
  if (here) return `https://www.google.com/maps/search/veterinary+clinic/@${here.lat},${here.lng},14z`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent("veterinary clinic " + cityOf(pickedCity).en + " " + countryById(countryOf(pickedCity)).en)}`;
}
function osmNear() {
  if (here) return `https://www.openstreetmap.org/search?query=${encodeURIComponent("veterinary")}#map=14/${here.lat}/${here.lng}`;
  const c = cityOf(pickedCity); return `https://www.openstreetmap.org/search?query=${encodeURIComponent("veterinary " + c.en)}#map=12/${c.lat}/${c.lng}`;
}
const dirLink = p => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;
const reviewsLink = p => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([p.name, p.district, p.city].filter(Boolean).join(" "))}`;
const medicalNote = id => `<p class="medical-note"${id ? ` id="${id}"` : ""}>${icon("shield")} ${esc(t("medicalNote"))}</p>`;
function deepLinksHtml() {
  return `<div class="row deep-links" id="deepLinks"><a class="btn" id="gmapsNear" target="_blank" rel="noopener noreferrer" href="${esc(gmapsNear())}">${icon("search")}${esc(t("vetsGoogle"))}</a>
    <a class="btn" id="osmNear" target="_blank" rel="noopener noreferrer" href="${esc(osmNear())}">${icon("globe")}${esc(t("vetsOsm"))}</a></div>`;
}
function starsText(avg, n) { return n ? `${"★".repeat(Math.round(avg))}${"☆".repeat(5 - Math.round(avg))} ${avg.toFixed(1)} (${t(n === 1 ? "ratingOne" : "ratingMany").replace("{n}", n)})` : t("noRatings"); }
function placeHtml(p, ratings) {
  const mineR = ratings.find(r => r.user_id === S().uid);
  const pub = ratings.filter(r => !r.held_for), avg = pub.length ? pub.reduce((a, r) => a + r.stars, 0) / pub.length : 0;
  const d = km(origin(), p);
  return `<div class="panel stack vet-place" data-place="${esc(p.id)}"><div class="row" style="justify-content:space-between;align-items:flex-start">
      <div><h3 style="margin:0"><bdi>${esc(placeName(p))}</bdi></h3><div class="meta"><span class="pill soft">${esc(t("vt_" + (p.type || "vet")))}</span>
        ${p.open24 ? ` <span class="pill free">${esc(t("open24"))}</span>` : ""} <span dir="auto">${esc([p.district, p.city ? (CITIES.find(c => c.id === p.city) ? cityName(p.city) : p.city) : ""].filter(Boolean).join(sep()))}</span></div></div>
      <span class="dist" data-km="${d.toFixed(2)}">${esc(t("kmAway").replace("{n}", d < 10 ? d.toFixed(1) : Math.round(d)))}</span></div>
    ${p.phone ? `<p class="meta" style="margin:0">${icon("phone")} <a href="tel:${esc(String(p.phone).replace(/[^\d+]/g, ""))}" dir="ltr">${esc(p.phone)}</a></p>` : ""}
    ${p.hours ? `<p class="meta" style="margin:0">${icon("clock")} <span dir="ltr">${esc(p.hours)}</span></p>` : ""}
    <p class="rating" aria-label="${esc(t("ourRating"))}: ${pub.length ? avg.toFixed(1) : "-"}">${icon("star")} <span>${esc(t("ourRating"))}: ${esc(starsText(avg, pub.length))}</span></p>
    <div class="row"><a class="btn sm" target="_blank" rel="noopener noreferrer" data-dir href="${esc(dirLink(p))}">${icon("pin")}${esc(t("directions"))}</a>
      <a class="btn sm" target="_blank" rel="noopener noreferrer" data-reviews href="${esc(reviewsLink(p))}">${icon("star")}${esc(t("googleReviews"))}</a></div>
    ${pub.filter(r => r.comment).slice(-3).map(r => `<div class="msg"><div class="who">${esc("★".repeat(r.stars))} · <bdi>${esc(fmtDate(String(r.updated_at || r.created_at || "").slice(0, 10)))}</bdi></div><p dir="auto" style="margin:.2em 0">${esc(r.comment)}</p>${r.user_id !== S().uid ? reportHtml("rating", r.id) : ""}</div>`).join("")}
    <details class="rate"><summary>${esc(t(mineR ? "rateChange" : "ratePlace"))}</summary><form class="stack" data-rate="${esc(p.id)}" novalidate>
      <fieldset class="stars"><legend>${esc(t("rateStars"))}</legend>${[1, 2, 3, 4, 5].map(n => `<label class="chip"><input type="radio" name="st-${esc(p.id)}" value="${n}"${mineR && mineR.stars === n ? " checked" : ""}><span>${n} ★</span></label>`).join("")}</fieldset>
      <label><span class="lbl">${esc(t("rateComment"))} <small class="opt">${esc(t("optional"))}</small></span><textarea maxlength="300" dir="auto" rows="2" data-comment>${esc(mineR ? mineR.comment || "" : "")}</textarea></label>
      ${mineR && mineR.held_for ? `<p class="help">${esc(t("ratingHeld"))}</p>` : ""}
      <p class="help">${esc(t("ratingsOpinion"))}</p>
      <p class="err" role="alert" hidden data-rerr></p>
      <div class="row"><button class="btn sm primary" type="submit" aria-label="${esc(t("rateSave"))}">${esc(t("rateSave"))}</button>${mineR ? `<button class="btn sm" type="button" data-unrate="${esc(p.id)}" aria-label="${esc(t("rateDelete"))}">${esc(t("rateDelete"))}</button>` : ""}</div></form></details></div>`;
}
async function viewVets() {
  if (!pickedCity || countryOf(pickedCity) !== getCountry()) { pickedCity = defaultCity(); here = null; }
  A().innerHTML = `<a class="crumb" href="#more">${icon("arrow", "ic flip-back")} ${esc(t("moreTitle"))}</a>
    <div class="page-head"><div><h1>${esc(t("vetsTitle"))}</h1><p>${esc(t("vetsIntro"))}</p></div></div>
    <div class="row"><a class="btn urgent emergency-btn" href="#emergency" id="vetsEmergency">${icon("alert")}${esc(t("emergencyBtn"))}</a><a class="btn" href="#tips" id="vetsTips">${icon("heart")}${esc(t("tipsTitle"))}</a></div>
    <div class="panel stack"><div class="row" style="align-items:flex-end">
      <button class="btn sm" type="button" id="vetsLoc">${icon("pin")}${esc(t("useLoc"))}</button>
      <label style="flex:1;min-width:160px"><span class="lbl">${esc(t("vetsCity"))}</span><select id="vetsCity">${myCities().filter(c => !c.id.startsWith("other")).map(c => opt(c.id, c[L()], c.id === pickedCity)).join("")}</select></label></div>
      <p class="meta" id="vetsMsg" role="status" aria-live="polite">${esc(here ? t("vetsNearYou") : t("vetsFromCity"))}</p>
      <p class="help">${icon("shield")} ${esc(t("vetsLocPrivacy"))}</p>
      ${deepLinksHtml()}</div>
    <div class="list" id="vetsList"></div>
    <p class="muted small" id="osmAttr" hidden>${esc(t("osmAttribution"))}</p>
    ${medicalNote("vetsMedical")}
    <details class="panel" id="suggestBox"><summary><b>${esc(t("suggestTitle"))}</b></summary><form class="stack" id="suggestForm" novalidate style="margin-top:10px">
      <p class="muted">${esc(t("suggestIntro"))}</p>
      <label><span class="lbl">${esc(t("suggestName"))}</span><input id="sgName" maxlength="120" dir="auto"></label>
      <label><span class="lbl">${esc(t("suggestType"))}</span><select id="sgType">${["vet", "hospital", "petshop"].map(x => opt(x, t("vt_" + x))).join("")}</select></label>
      <label><span class="lbl">${esc(t("fCity"))}</span><select id="sgCity">${myCities().map(c => opt(c.id, c[L()], c.id === pickedCity)).join("")}</select></label>
      <label><span class="lbl">${esc(t("fDistrict"))} <small class="opt">${esc(t("optional"))}</small></span><input id="sgDistrict" maxlength="80" dir="auto"></label>
      <label><span class="lbl">${esc(t("suggestPhone"))} <small class="opt">${esc(t("optional"))}</small></span><input id="sgPhone" maxlength="30" type="tel" dir="ltr"></label>
      <label><span class="lbl">${esc(t("suggestHours"))} <small class="opt">${esc(t("optional"))}</small></span><input id="sgHours" maxlength="120" dir="auto"></label>
      <label class="check"><input type="checkbox" id="sgOpen24"><span>${esc(t("open24"))}</span></label>
      <label><span class="lbl">${esc(t("suggestPoint"))}</span><input id="sgPoint" maxlength="60" dir="ltr" placeholder="${esc(countryById(getCountry()).lat + ", " + countryById(getCountry()).lng)}"></label>
      <div><button class="btn sm" type="button" id="sgHere" aria-label="${esc(t("suggestHere"))}">${icon("pin")}${esc(t("suggestHere"))}</button></div>
      <p class="err" id="sgErr" role="alert" hidden></p>
      <div><button class="btn primary" type="submit" id="sgSend" aria-label="${esc(t("suggestSend"))}">${esc(t("suggestSend"))}</button></div></form></details>`;
  const draw = async () => {
    const [places, ratings] = await Promise.all([loadPlaces(), S().listRatings().catch(() => [])]);
    const o = origin(), list = places.map(p => ({ p, d: km(o, p) })).sort((a, b) => a.d - b.d).slice(0, 30).map(x => x.p);
    document.getElementById("vetsList").innerHTML = list.length ? list.map(p => placeHtml(p, ratings.filter(r => r.place_id === p.id))).join("")
      : `<div class="empty" id="vetsEmpty">${icon("vet")}<p>${esc(t("vetsEmpty"))}</p></div>`;
    document.getElementById("osmAttr").hidden = !list.some(p => p.source === "osm");
    const dl = document.getElementById("deepLinks"); dl.outerHTML = deepLinksHtml();
    wireRates(); wireReports(document.getElementById("vetsList"), "#vets");
  };
  const wireRates = () => {
    A().querySelectorAll("[data-rate]").forEach(f => f.onsubmit = async ev => {
      ev.preventDefault();
      const err = f.querySelector("[data-rerr]"), st = f.querySelector("input[type=radio]:checked"), comment = f.querySelector("[data-comment]").value.trim();
      if (!st) return say(err, t("errStars"));
      if (textsHavePhone([comment])) return say(err, t("errPhoneText"));
      if (!(await X.requireAccount("#vets"))) return;
      try { await S().rateVet(f.dataset.rate, +st.value, comment || null); X.toast(screenMore(comment) ? t("ratingHeldToast") : t("ratingSaved")); await draw(); }
      catch (e) { if (!X.needLogin(e, "#vets")) { console.error(e); say(err, moreErr(e)); } }
    });
    A().querySelectorAll("[data-unrate]").forEach(b => b.onclick = async () => { try { await S().deleteRating(b.dataset.unrate); X.toast(t("saved2")); await draw(); } catch (e) { X.toast(moreErr(e)); } });
  };
  document.getElementById("vetsCity").onchange = e => { pickedCity = e.target.value; here = null; document.getElementById("vetsMsg").textContent = t("vetsFromCity"); draw(); };
  document.getElementById("vetsLoc").onclick = async () => {
    const msg = document.getElementById("vetsMsg"); msg.textContent = t("locBusy");
    try { here = await myLocation(); msg.textContent = t("vetsNearYou"); await draw(); } catch (e) { msg.textContent = t("locDenied"); }
  };
  document.getElementById("sgHere").onclick = async () => { try { const p = await myLocation(); document.getElementById("sgPoint").value = `${p.lat}, ${p.lng}`; } catch (e) { X.toast(t("locDenied")); } };
  document.getElementById("suggestForm").onsubmit = async ev => {
    ev.preventDefault();
    const v = id => document.getElementById(id).value.trim(), err = document.getElementById("sgErr");
    const m = v("sgPoint").match(/(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)/);
    const row = { name: v("sgName"), type: v("sgType"), city: v("sgCity"), district: v("sgDistrict") || null, phone: v("sgPhone").replace(/[^0-9+ ()-]/g, "") || null,
      hours: v("sgHours") || null, open24: document.getElementById("sgOpen24").checked, lat: m ? +(+m[1]).toFixed(5) : null, lng: m ? +(+m[2]).toFixed(5) : null };
    if (!row.name) return say(err, t("errRequired") + t("suggestName"));
    if (!m || !(row.lat >= 10 && row.lat <= 35 && row.lng >= 30 && row.lng <= 60)) return say(err, t("errPoint"));
    if (textsHavePhone([row.name, row.district, row.hours])) return say(err, t("errPhoneText"));
    if (!(await X.requireAccount("#vets"))) return;
    try { await S().suggestVet(row); X.toast(t("suggestThanks")); document.getElementById("suggestForm").reset(); say(err, ""); }
    catch (e) { if (!X.needLogin(e, "#vets")) { console.error(e); say(err, moreErr(e)); } }
  };
  await draw();
}

async function viewEmergency() {
  if (!pickedCity || countryOf(pickedCity) !== getCountry()) { pickedCity = defaultCity(); here = null; }
  const signs = ["sign1", "sign2", "sign3", "sign4", "sign5", "sign6", "sign7"];
  A().innerHTML = `<a class="crumb" href="#vets">${icon("arrow", "ic flip-back")} ${esc(t("vetsTitle"))}</a>
    <h1>${icon("alert")} ${esc(t("emergencyTitle"))}</h1>
    <div class="panel stack emergency-box" id="warnSigns"><h2>${esc(t("emergencySigns"))}</h2><ul class="signs">${signs.map(k => `<li>${esc(t(k))}</li>`).join("")}</ul>
      <p><b>${esc(t("emergencyNow"))}</b></p></div>
    <div class="panel stack" id="callFirst"><h2>${icon("phone")} ${esc(t("callFirstTitle"))}</h2><p style="margin:0">${esc(t("callFirstText"))}</p></div>
    <div class="panel stack" id="open24Box"><h2>${esc(t("open24Title"))}</h2><div class="list" id="open24List"><p class="muted">${esc(t("loading"))}</p></div>${deepLinksHtml()}</div>
${getCountry() === "sa" ? `    <div class="panel stack" id="mewaBox"><h2>${esc(t("mewaTitle"))}</h2><p style="margin:0">${esc(t("mewaText"))}</p>
      <div><a class="btn" href="tel:939" id="mewaCall">${icon("phone")}<span dir="ltr">939</span></a></div></div>` : ""}
    ${medicalNote("emergencyMedical")}`;
  const places = (await loadPlaces()).filter(p => p.open24);
  const o = origin(), near = places.map(p => ({ p, d: km(o, p) })).sort((a, b) => a.d - b.d).slice(0, 5);
  document.getElementById("open24List").innerHTML = near.length ? near.map(({ p, d }) => `<div class="msg" data-place="${esc(p.id)}"><b><bdi>${esc(placeName(p))}</bdi></b>
      <div class="meta">${esc(t("kmAway").replace("{n}", d < 10 ? d.toFixed(1) : Math.round(d)))}${p.phone ? ` · <a href="tel:${esc(String(p.phone).replace(/[^\d+]/g, ""))}" dir="ltr">${esc(p.phone)}</a>` : ""}</div>
      <div class="row"><a class="btn sm" target="_blank" rel="noopener noreferrer" href="${esc(dirLink(p))}">${icon("pin")}${esc(t("directions"))}</a></div></div>`).join("")
      + (near.some(x => x.p.source === "osm") ? `<p class="muted small">${esc(t("osmAttribution"))}</p>` : "")
    : `<p class="muted" id="open24None">${esc(t("open24None"))}</p>`;
}

const TIPS = ["heat", "vacc", "fleas", "poison", "feed", "when", "missing"];
function viewTips() {
  A().innerHTML = `<a class="crumb" href="#vets">${icon("arrow", "ic flip-back")} ${esc(t("vetsTitle"))}</a>
    <div class="page-head"><div><h1>${esc(t("tipsTitle"))}</h1><p>${esc(t("tipsIntro"))}</p></div></div>
    <div class="tips-list">${TIPS.map(k => `<article class="panel stack tip-card" id="tip-${k}"><h2>${esc(t("tip_" + k))}</h2>
      <ul>${t("tip_" + k + "_list").split("|").map(x => `<li>${esc(x)}</li>`).join("")}</ul>
      ${k === "missing" ? `<div class="row"><a class="btn sm lost" href="#report-lost">${esc(t("iLost"))}</a><a class="btn sm" href="#poster">${esc(t("makePoster"))}</a></div>` : ""}
      ${medicalNote()}</article>`).join("")}</div>
    <p class="muted small">${esc(t("tipsSource"))}</p>`;
}

function viewHelp() {
  const pop = ["report-lost", "first24", "vets", "care", "adopt", "scam-money", "delete-account", "bot-privacy"].map(id => HELP.find(x => x.id === id)).filter(Boolean);
  const mail = X.cfg && X.cfg.contactEmail;
  A().innerHTML = `<a class="crumb" href="#more">${icon("arrow", "ic flip-back")} ${esc(t("moreTitle"))}</a>
    <div class="page-head"><div><h1>${esc(t("helpTitle"))}</h1><p>${esc(t("helpIntro"))}</p></div></div>
    <div class="row"><button class="btn primary" type="button" id="helpOpenBtn">${icon("help")}${esc(t("helpOpen"))}</button><a class="btn urgent" href="#emergency">${icon("alert")}${esc(t("emergencyBtn"))}</a></div>
    <p class="notice" id="helpPrivacyNote">${icon("shield")}<span>${esc(t("helpPrivacy"))}</span></p>
    <div class="section-head"><h2>${esc(t("helpPopular"))}</h2></div>
    <div class="list" id="helpTopics">${pop.map(e => `<button type="button" class="btn help-topic" data-topic="${esc(e.id)}">${esc(e.q[L()])}</button>`).join("")}</div>
    <p class="muted">${esc(t("helpContact"))} ${mail ? `<a href="mailto:${esc(mail)}"><bdi>${esc(mail)}</bdi></a>` : `<a href="#privacy">${esc(t("privacyTitle"))}</a>`}</p>`;
  document.getElementById("helpOpenBtn").onclick = () => X.help.open();
  A().querySelectorAll("[data-topic]").forEach(b => b.onclick = () => { const e = HELP.find(x => x.id === b.dataset.topic); if (e) X.help.ask(e.q[L()]); });
}

/* ---------- moderation (added to the Moderation page) ---------- */
export async function drawMoreAdmin(box) {
  let m; try { m = await S().listMoreModeration(); } catch (e) { console.error(e); box.innerHTML = `<p class="err">${esc(t("errSave"))}</p>`; return; }
  const item = (kind, id, title, text, reason, extra = "", who = null) => `<div class="msg" data-mod="${esc(kind)}:${esc(id)}"><b>${esc(title)}</b>
    ${reason ? ` <span class="pill held">${esc(reason)}</span>` : ""}${text ? `<p dir="auto" class="clamp" style="margin:.3em 0">${esc(text)}</p>` : ""}${extra}
    <div class="row" style="margin-top:8px"><button class="btn sm found" type="button" data-mrel="${esc(kind)}:${esc(id)}">${esc(t(kind === "reused" ? "modPhotoOk" : "adminApprove"))}</button>
    <button class="btn sm lost" type="button" data-mhide="${esc(kind)}:${esc(id)}">${esc(t(kind === "rating" ? "modRemove" : "adminKeepHidden"))}</button>
    ${who ? `<button class="btn sm" type="button" data-mblock="${esc(who)}">${esc(t("adminBlock"))}</button>` : ""}</div></div>`;
  const sec = (id, title, help, rows) => `<div class="section-head"><div><h2 id="${id}T">${esc(t(title))}</h2>${help ? `<p>${esc(t(help))}</p>` : ""}</div></div><div class="list" id="${id}">${rows || `<p class="muted">${esc(t("adminHeldNone"))}</p>`}</div>`;
  const chats = {}; (m.chats || []).forEach(c => { chats[c.id] = c; });
  const sights = {}; (m.sights || []).forEach(x => { sights[x.id] = x; }); // v1.40: reported "I saw this pet" sightings
  box.innerHTML = sec("modCareHeld", "modCareTitle", "modHeldHelp",
      m.care.map(r => item("care", r.id, `${t("careRequest")}: ${sp(r.species)} · ${place(r)}`, r.needs, heldReason(r.held_for), ` <a href="#care-${esc(r.id)}">${esc(t("open"))}</a>`, r.owner_id)).join("")
      + m.offers.map(o => item("offer", o.id, t("careOffer"), o.note, heldReason(o.held_for), "", o.helper_id)).join(""))
    + sec("modAdoptHeld", "modAdoptTitle", "modAdoptHelp",
      m.adopt.map(x => item("adopt", x.id, `${t("adoptListing")}: ${x.pet_name || sp(x.species)}`, x.temperament, heldReason(x.held_for), ` <a href="#adopt-${esc(x.id)}">${esc(t("open"))}</a>`, x.owner_id)).join("")
      + m.reused.map(x => item("reused", x.id, `${t("adoptListing")}: ${x.pet_name || sp(x.species)}`, x.temperament, t("photoReused"), ` <a href="#adopt-${esc(x.id)}">${esc(t("open"))}</a>`, x.owner_id)).join("")
      + m.apps.map(a => item("app", a.id, t("adoptApplication"), [a.other_pets, a.experience].filter(Boolean).join(" · "), heldReason(a.held_for), "", a.applicant_id)).join(""))
    + sec("modRatings", "modRatingsTitle", "", m.ratings.map(r => item("rating", r.id, `${"★".repeat(r.stars)} · ${r.place_id}`, r.comment, heldReason(r.held_for), "", r.user_id)).join(""))
    + `<div class="section-head"><div><h2 id="modPlacesT">${esc(t("modPlacesTitle"))}</h2><p>${esc(t("modPlacesHelp"))}</p></div></div><div class="list" id="modPlaces">${m.places.map(p => `<div class="msg" data-modplace="${esc(p.id)}">
      <b><bdi>${esc(p.name)}</bdi></b> <span class="pill soft">${esc(t("vt_" + p.type))}</span><div class="meta" dir="auto">${esc([p.district, cityName(p.city), p.phone, p.hours].filter(Boolean).join(" · "))}</div>
      <div class="row" style="margin-top:8px"><a class="btn sm" target="_blank" rel="noopener noreferrer" href="${esc(mapsPin(p.lat, p.lng))}">${icon("pin")}${esc(t("openGoogleMaps"))}</a>
      <button class="btn sm found" type="button" data-papprove="${esc(p.id)}">${esc(t("modPlaceApprove"))}</button><button class="btn sm lost" type="button" data-preject="${esc(p.id)}">${esc(t("modPlaceReject"))}</button></div></div>`).join("") || `<p class="muted">${esc(t("adminHeldNone"))}</p>`}</div>`
    + `<div class="section-head"><div><h2 id="modReportsT">${esc(t("modReportsTitle"))}</h2></div></div><div class="list" id="modReports">${m.reports.map(r => `<div class="msg"><div class="who"><bdi>${esc(String(r.created_at || "").slice(0, 16).replace("T", " "))}</bdi> · ${esc(t("rk_" + r.item_kind))}</div>
      <p style="margin:.3em 0" dir="auto">${esc(r.reason)}</p>${r.item_kind === "chat" && chats[r.item_id] ? `<blockquote class="reported-msg"><div class="who">${esc(t("adminMsgFrom"))} ${esc(t("neighbour"))} ${esc(shortId(chats[r.item_id].from_id))}</div><p dir="auto" style="margin:.3em 0;white-space:pre-wrap">${esc(chats[r.item_id].body)}</p></blockquote>` : ""}
      ${r.item_kind === "sighting" && sights[r.item_id] ? `<blockquote class="reported-msg reported-sight"><div class="who">${esc(t("adminMsgFrom"))} ${esc(t("neighbour"))} ${esc(shortId(sights[r.item_id].reporter_id))}</div><p dir="auto" style="margin:.3em 0"><b><bdi>${esc(sights[r.item_id].area)}</bdi></b></p>${sights[r.item_id].note ? `<p dir="auto" style="margin:.3em 0;white-space:pre-wrap">${esc(sights[r.item_id].note)}</p>` : ""}</blockquote>` : ""}
      ${r.item_kind === "sighting" && sights[r.item_id] ? `<a href="#case-${esc(sights[r.item_id].case_id)}">${esc(t("open"))}</a>` : r.item_kind === "care" ? `<a href="#care-${esc(r.item_id)}">${esc(t("open"))}</a>` : r.item_kind === "adoption" ? `<a href="#adopt-${esc(r.item_id)}">${esc(t("open"))}</a>` : `<span class="muted">${esc(r.item_id)}</span>`}
      <div class="row" style="margin-top:8px">${r.item_kind === "chat" && chats[r.item_id] ? `<button class="btn sm lost" type="button" data-mblock="${esc(chats[r.item_id].from_id)}">${esc(t("adminBlockSender"))}</button>` : ""}${r.item_kind === "sighting" && sights[r.item_id] ? `<button class="btn sm lost" type="button" data-mblock="${esc(sights[r.item_id].reporter_id)}">${esc(t("adminBlockSender"))}</button>` : ""}
      <button class="btn sm" type="button" data-mclear="${esc(r.id)}">${esc(t("adminClear"))}</button></div></div>`).join("") || `<p class="muted">${esc(t("adminNoReports"))}</p>`}</div>`;
  const act = (sel, fn) => box.querySelectorAll(sel).forEach(b => b.onclick = async () => { try { await fn(b); X.toast(t("saved2")); await drawMoreAdmin(box); } catch (e) { console.error(e); X.toast(t("errSave")); } });
  const split = s => { const i = s.indexOf(":"); return [s.slice(0, i), s.slice(i + 1)]; };
  act("[data-mrel]", b => S().modRelease(...split(b.dataset.mrel)));
  act("[data-mhide]", b => S().modHide(...split(b.dataset.mhide)));
  act("[data-papprove]", b => S().modPlace(b.dataset.papprove, true));
  act("[data-preject]", b => S().modPlace(b.dataset.preject, false));
  act("[data-mclear]", b => S().clearItemReport(b.dataset.mclear));
  act("[data-mblock]", b => S().setBlocked(b.dataset.mblock, true));
}
