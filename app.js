import { STRINGS, CHIP_WORDS, loadLang, loadAll, loadExtra, CITIES, RIYADH_DISTRICTS, COUNTRIES, countryById, countryOf, citiesIn, getCountry, setCountry, defaultCity } from "./i18n.js";
import { openStore, shrink } from "./data.js";
import { icon } from "./icons.js";
import { hasPhone, rowHasPhone, edgeDigits, errKind, LIMITS, roundPin, redFlag, feeClaim } from "./guard.js";
import { searchPlaces, reversePlace, matchCity, myLocation } from "./geo.js";

// v1.37 (B20261208050243): the home page loads only what it needs. Everything else is fetched the first time a page or
// action needs it (each file once). sw.js still saves every file, so the site keeps working offline.
const once = load => { let p = null; return () => p || (p = load().catch(e => { p = null; throw e; })); };
let scoreMatch, computeFingerprints, missingWork, photoMatchPct, BASIC_MODEL, renderPoster, canvasBlob, SIZES,
  NOTICE_VERSION, privacyHtml, termsHtml, routeMore, drawMoreAdmin, routeDash;
const needMatch = once(() => import("./match.js").then(m => { ({ scoreMatch } = m); }));
const needAI = once(() => import("./ai.js").then(m => { ({ computeFingerprints, missingWork, photoMatchPct, BASIC_MODEL } = m); }));
const needPoster = once(() => Promise.all([import("./poster.js"), loadAll()]).then(([m]) => { ({ renderPoster, canvasBlob, SIZES } = m); })); // posters can print both languages
const needLegal = once(() => import("./legal.js").then(m => { ({ NOTICE_VERSION, privacyHtml, termsHtml } = m); }));
const needHelp = once(() => import("./help.js").then(m => { help = m.mountHelp({ getLang: () => lang, cfg }); }));
const needMore = once(() => Promise.all([import("./more.js"), needHelp()]).then(([m]) => {
  m.initMore({ store: () => store, lang: () => lang, app, cfg, toast, requireAccount, needLogin, errMsg, route, mentionsMoney, asksForCode, msgWarns, get help() { return help; } });
  ({ routeMore, drawMoreAdmin } = m);
}));
const needPets = once(() => import("./pets.js")); // v1.42 pet profiles, kept only in this browser
const needBoost = once(() => import("./boost.js")); // v1.39 price test, only when cfg.boostTest is true
const needAdmin = once(() => import("./admin.js").then(m => {
  m.initAdmin({ get store() { return store; }, app, t, esc, icon, toast, requireAccount, route });
  ({ routeDash } = m);
}));
// Same patterns as isMoreRoute in more.js and isDashRoute in admin.js (QA checks they stay equal).
const isMoreRoute = h => /^(more|care|care-.+|adopt|adopt-.+|vets|emergency|tips|help)$/.test(h);
const isDashRoute = h => h === "dashboard" || h.startsWith("dashboard-user-");

const cfg = window.LPF_CONFIG || {};
let store = null;
let lang = "en";
let activeMap = null;
let help = null; // the floating Help chat (help.js)
const app = document.getElementById("app");

/* ---------- helpers ---------- */
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const t = k => (STRINGS[lang] && STRINGS[lang][k] != null ? STRINGS[lang][k] : ((STRINGS.en || {})[k] != null ? STRINGS.en[k] : k));
const safeImg = u => typeof u === "string" && (u.startsWith("https://") || u.startsWith("data:image/")) ? u : null;
const city = id => CITIES.find(c => c.id === id) || CITIES.find(c => c.id === countryById(getCountry()).other);
// v1.24: posts are listed and matched only within one country (the visitor's choice, or the post's own country).
const inCountry = (rows, cc = getCountry()) => rows.filter(r => countryOf(r.city) === cc);
const cityOpts = (sel, withOther = true) => citiesIn(getCountry()).filter(c => withOther || c.id !== countryById(getCountry()).other)
  .map(c => `<option value="${c.id}"${c.id === sel ? " selected" : ""}>${esc(c[lang] || c.en)}</option>`).join("");
const districtOpts = () => getCountry() === "sa" ? RIYADH_DISTRICTS.map(x => `<option value="${esc(lang === "ar" ? x[1] : x[0])}">`).join("") : "";
const dialOf = cityId => countryById(countryOf(cityId)).dial;
// v1.26 (owner request 2026-12-05): nobody has to choose a country. It comes from the phone's time zone; a quiet line
// ("Pets in Pakistan · Change") on Home, the lists and in the footer opens a small sheet for the few who need another one.
const countryLine = id => `<p class="country-line" id="${id}">${icon("pin")}<span>${esc(t("countryIn").replace("{c}", countryById(getCountry())[lang]))}</span><button type="button" class="linkish" data-country-open aria-haspopup="dialog">${esc(t("countryChange"))}</button></p>`;
function changeCountry(id) { setCountry(id); setLang(lang); route(); toast(t("countrySet").replace("{c}", countryById(getCountry())[lang])); }
function openCountrySheet() {
  let d = document.getElementById("countrySheet");
  if (!d) { d = document.createElement("dialog"); d.id = "countrySheet"; d.className = "sheet"; document.body.appendChild(d); }
  d.setAttribute("aria-labelledby", "countrySheetTitle");
  d.innerHTML = `<form method="dialog" class="sheet-in"><h2 id="countrySheetTitle">${esc(t("countryTitle"))}</h2><p class="muted">${esc(t("countryHelp"))}</p>
    <div class="sheet-opts">${COUNTRIES.map(c => `<button type="button" class="sheet-opt${c.id === getCountry() ? " on" : ""}" data-country-pick="${c.id}" aria-pressed="${c.id === getCountry()}">${esc(c[lang] || c.en)}${c.id === getCountry() ? icon("check") : ""}</button>`).join("")}</div>
    <button type="submit" class="btn" id="countryCancel">${esc(t("countryCancel"))}</button></form>`;
  d.querySelectorAll("[data-country-pick]").forEach(b => { b.onclick = () => { d.close(); if (b.dataset.countryPick !== getCountry()) changeCountry(b.dataset.countryPick); }; });
  if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", "");
  const on = d.querySelector(".sheet-opt.on"); if (on) on.focus();
}
document.addEventListener("click", e => { const b = e.target && e.target.closest && e.target.closest("[data-country-open]"); if (b) { e.preventDefault(); openCountrySheet(); } });
// Report form: the last city is "Different country…"; choosing it keeps the old city and opens the sheet.
document.addEventListener("change", e => {
  const s = e.target;
  if (!s || s.id !== "city" || s.value !== "__country") return;
  s.value = s.dataset.prev || defaultCity(); s.dispatchEvent(new Event("input", { bubbles: true })); openCountrySheet();
}, true);
document.addEventListener("focusin", e => { if (e.target && e.target.id === "city" && e.target.value !== "__country") e.target.dataset.prev = e.target.value; });
const cityLabel = id => city(id)[lang] || city(id).en;
const speciesWord = s => t(s) || s;
// Share links: on the live site /p/<id> (gives chat apps a photo preview, then opens the post); in the demo, #case-<id>.
const caseLink = id => {
  const site = cfg.siteUrl ? cfg.siteUrl.replace(/\/$/, "") : "";
  if (store && !store.demo && /^[0-9a-f-]{36}$/i.test(id)) return (site || location.origin) + "/p/" + id;
  return (site ? site + "/" : location.origin + location.pathname) + "#case-" + id;
};
// v1.35: with no name or breed the title is "Dog · brown" rather than repeating the species label on the photo.
const titleOf = c => c.pet_name || c.breed || (c.colors ? `${speciesWord(c.species)} · ${String(c.colors).split(/[,،]/)[0].trim()}` : speciesWord(c.species));
// v1.35: dates read as "7 Dec 2026" / "7 ديسمبر 2026", never raw ISO.
const fmtDay = d => { try { return new Intl.DateTimeFormat(lang === "ar" ? "ar-u-ca-gregory-nu-latn" : "en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(String(d).slice(0, 10) + "T12:00:00Z")); } catch (e) { return d; } };
// v1.35: "1 pet missing", Arabic dual and plural forms (same Intl.PluralRules approach as the lists).
const plural = (key, n) => { let pr = "other"; try { pr = new Intl.PluralRules(lang === "ar" ? "ar" : "en").select(n); } catch (e) { /* fallback */ } const S = STRINGS[lang] || {}; return S[key + "_" + pr] ? t(key + "_" + pr) : S[key + "_other"] ? t(key + "_other") : t(key); };
const today = () => new Date().toISOString().slice(0, 10);
// v1.35: the "Pets in … · Change" line shows once: under the stats on Home, in the footer elsewhere.
function syncFootCountry() { const cf = document.getElementById("countryFoot"); if (cf) cf.hidden = /^#?(home)?$/.test(location.hash); }
window.addEventListener("hashchange", syncFootCountry);
const shortId = id => String(id || "").replace(/[^a-z0-9]/gi, "").slice(-4).toUpperCase();
const REASONS = { near: { en: "close by", ar: "قريب" }, colour: { en: "colours match", ar: "الألوان متطابقة" }, eyes: { en: "same eye colour", ar: "نفس لون العيون" }, breed: { en: "same breed family", ar: "نفس فصيلة السلالة" }, date: { en: "dates fit", ar: "التواريخ مناسبة" } };

// Friendly text for a failed save: daily limit, phone number in text, or a general error.
function errMsg(e) { const k = errKind(e); return k === "limit" ? t("errLimit") : k === "phone" ? t("errPhoneText") : k === "dup" ? t("errDuplicate") : t("errSave"); }
// Example posts carry Arabic wording ("ar") that is shown in Arabic only; matching and posters keep the English fields.
// v1.40 (B20261217112033): on real posts, colour and eye chips and our own district names are shown in the reader's language
// (exact matches only); words the poster typed stay exactly as written. Stored data, matching and the Edit form do not change.
let XL = null;
const xlate = () => XL || (XL = (() => {
  const m = new Map(), add = (e, a) => { if (e && a) { m.set(e.trim().toLowerCase(), { en: e, ar: a }); m.set(a.trim().toLowerCase(), { en: e, ar: a }); } };
  for (const k of [...COLOUR_CHIPS, ...EYE_CHIPS]) add(CHIP_WORDS.en[k], CHIP_WORDS.ar[k]);
  for (const [e, a] of RIYADH_DISTRICTS) add(e, a);
  return m;
})());
const swapWord = v => { const h = v && xlate().get(String(v).trim().toLowerCase()); return h ? h[lang] : v; };
const swapList = v => v ? String(v).split(/(?:;|؛) ?/).map(part => part.split(/(?:,|،) ?/).map(swapWord).join(lang === "ar" ? "، " : ", ")).join(lang === "ar" ? "؛ " : "; ") : v;
const shown = c => !c ? c : c.example ? ((lang === "ar" && c.ar) ? { ...c, ...c.ar } : c)
  : { ...c, colors: swapList(c.colors), eye_color: swapWord(c.eye_color), district: swapWord(c.district) };

function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg; el.classList.add("on");
  clearTimeout(el._h); el._h = setTimeout(() => el.classList.remove("on"), 3200);
}
function setLang(l) {
  lang = l === "ar" ? "ar" : "en";
  try { localStorage.setItem("lpf-lang", lang); } catch (e) { /* optional */ }
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
  document.querySelectorAll("[data-t]").forEach(el => { el.textContent = t(el.dataset.t); });
  document.getElementById("brandName").textContent = t("appName");
  const bs = document.getElementById("brandShort"); if (bs) bs.textContent = t("appShort");
  document.getElementById("langBtn").textContent = t("lang");
  const cf = document.getElementById("countryFoot"); if (cf) cf.innerHTML = countryLine("countryFootLine");
  syncFootCountry();
  document.getElementById("safetyLine").textContent = t("safety");
  // v1.41 (B20261219001503): say where AI is used, with a link to how it works.
  const aiT = document.getElementById("aiLineText"), aiH = document.getElementById("aiLineHow");
  if (aiT) aiT.textContent = t("aiSiteLine");
  if (aiH) { aiH.textContent = t("aiHowLink"); aiH.onclick = aiHow; }
  document.getElementById("privacyTitle").textContent = t("privacy") + ":";
  document.getElementById("privacyText").textContent = t("privacyText");
  document.title = t("appName");
  const sl = document.getElementById("sizeLabel"); if (sl) sl.textContent = t("textSize");
  const bar = document.getElementById("demoBar");
  bar.hidden = !(store && store.demo);
  bar.textContent = t("demoBanner");
  // Private testing: the real site shows a "test version" notice (owner decision 2026-11-28, until a launch partner is found).
  const tb = document.getElementById("testBar");
  if (tb) { tb.hidden = !store || !!store.demo; tb.textContent = t("testBanner"); }
  if (help) help.refresh();
}
function killMap() { if (activeMap) { try { activeMap.remove(); } catch (e) { /* ignore */ } activeMap = null; } }

function thumbHtml(c) {
  const src = safeImg((c.photos || [])[0]);
  return `<div class="thumb">${src ? `<img src="${esc(src)}" alt="${esc(titleOf(c))}" loading="lazy">` : `<div class="ph">${icon("paw")}<span>${esc(speciesWord(c.species))}</span></div>`}</div>`;
}
function pills(c) {
  const st = c.status !== "open" ? `<span class="pill reunited">${icon("heart")}${esc(t(c.status))}</span>` : `<span class="pill ${c.kind}">${esc(t(c.kind))}</span>`;
  return st + (c.example ? ` <span class="pill example">${esc(t("exampleTag"))}</span>` : "")
    + (c.held_for && c.status !== "hidden" ? ` <span class="pill held">${esc(t("heldPill"))}</span>` : "");
}
// "today", "3 days ago" in the page language (falls back to the date).
function ago(dateStr) {
  const d = Date.parse(dateStr); if (isNaN(d)) return dateStr || "";
  const days = Math.round((Date.parse(today()) - d) / 864e5);
  try { return new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(-days, "day"); } catch (e) { return dateStr; }
}
function placeLine(c) { return [c.district, cityLabel(c.city)].filter(Boolean).join(lang === "ar" ? "، " : ", "); }
// v1.19 "missing-pet flyer": a solid status band across the top of every post card ("Lost · 3 days ago").
function bandHtml(c) {
  const open = c.status === "open";
  const cls = open ? c.kind : (c.status === "reunited" ? "reunited" : "closed");
  const txt = open ? `${t(c.kind)} · ${ago(c.event_date)}` : t(c.status);
  return `<div class="band ${cls}" data-band="${esc(cls)}">${icon(open ? (c.kind === "lost" ? "search" : "heart") : "heart")}<span>${esc(txt)}</span></div>`;
}
// The extra pills a card shows over its photo (the status itself is in the band).
function extraPills(c) {
  return (c.example ? `<span class="pill example">${esc(t("exampleTag"))}</span>` : "")
    + (c.held_for && c.status !== "hidden" ? ` <span class="pill held">${esc(t("heldPill"))}</span>` : "");
}
function cardHtml(c) {
  c = shown(c);
  const label = `${t(c.kind)}: ${titleOf(c)}, ${placeLine(c)}, ${ago(c.event_date)}`;
  const extra = extraPills(c);
  return `<a class="card flyer" href="#case-${esc(c.id)}" aria-label="${esc(label)}">${bandHtml(c)}<div class="photo">${thumbHtml(c)}
    ${extra ? `<div class="badges">${extra}</div>` : ""}</div>
    <div class="body">
    <div class="title"><bdi>${esc(titleOf(c))}</bdi></div>
    <div class="meta">${icon("pin")}<span>${esc(placeLine(c))}</span></div></div></a>`;
}
// v1.32: a post pinned on the home noticeboard, drawn as a taped paper flyer.
function pinHtml(c) {
  c = shown(c);
  const label = `${t(c.kind)}: ${titleOf(c)}, ${placeLine(c)}, ${ago(c.event_date)}`;
  const extra = extraPills(c);
  return `<a class="pin" href="#case-${esc(c.id)}" aria-label="${esc(label)}">${bandHtml(c)}<div class="pin-photo">${thumbHtml(c)}${extra ? `<div class="badges">${extra}</div>` : ""}</div>
    <b class="pin-name"><bdi>${esc(titleOf(c))}</bdi></b><span class="pin-place">${esc(placeLine(c))}</span></a>`;
}
// v1.34: an empty board shows one blank flyer waiting for the first post in the chosen country.
function boardEmptyHtml() {
  return `<div class="pin pin-empty" id="boardEmpty">${icon("paw")}<b class="pin-name">${esc(t("boardEmptyTitle"))}</b>
    <span>${esc(t("boardEmptyText").replace("{c}", countryById(getCountry())[lang]))}</span></div>`;
}
function emptyHtml(msg, ctaHref, ctaText, cls = "") {
  return `<div class="empty">${icon("paw")}<p>${esc(msg)}</p>${ctaHref ? `<a class="btn ${cls}" href="${ctaHref}">${esc(ctaText)}</a>` : ""}</div>`;
}

/* ---------- accounts, consent and PDPL rights ---------- */
// v1.36: a consent row given for a post links to that post (the post, care request or adoption listing).
const CONSENT_REF = { cases: "#case-", care_requests: "#care-", adoption_listings: "#adopt-" };
const consentRef = c => (c.ref_id && CONSENT_REF[c.ref_table] ? CONSENT_REF[c.ref_table] + c.ref_id : "");
const NEXT_KEY = "lpf-next";
function setNext(h) { try { sessionStorage.setItem(NEXT_KEY, h); } catch (e) { /* optional */ } }
function takeNext() { let h = null; try { h = sessionStorage.getItem(NEXT_KEY); sessionStorage.removeItem(NEXT_KEY); } catch (e) { /* optional */ } return h || "#home"; }

// Posting, messaging and marking need a signed-in adult who accepted the current privacy notice.
async function requireAccount(nextHash) {
  if (!store.uid) { setNext(nextHash); location.hash = "#signin"; return false; }
  await needLegal();
  const p = await store.getProfile();
  if (!p || !p.accepted_at || p.privacy_version !== NOTICE_VERSION || !p.is_adult) { setNext(nextHash); location.hash = "#consent"; return false; }
  if (p.blocked) { app.innerHTML = emptyHtml(t("blockedMsg")); return false; }
  return true;
}
function needLogin(e, nextHash) {
  if (e && e.code === "login") { setNext(nextHash); location.hash = "#signin"; return true; }
  return false;
}

function viewSignin() {
  if (store.uid) { location.hash = "#consent"; return; }
  app.innerHTML = `<div class="form-wrap"><div class="panel auth">
    ${icon("user", "ic auth-ic")}
    <h1>${esc(t("signinTitle"))}</h1>
    <p class="muted">${esc(t("signinWhy"))}</p>
    <button class="btn google" id="gBtn" type="button">${GOOGLE_G}<span>${esc(t("signinGoogle"))}</span></button>
    <p class="help"><b>${esc(t("signinNew"))}</b></p>
    <p class="help">${esc(t("signinBrowse"))}</p>
    <p class="help">${esc(t("signinPrivacyPre"))} <a href="#privacy">${esc(t("privacy"))}</a> · <a href="#terms">${esc(t("terms"))}</a></p>
  </div></div>`;
  document.getElementById("gBtn").onclick = async () => {
    const next = (() => { try { return sessionStorage.getItem(NEXT_KEY) || "#home"; } catch (e) { return "#home"; } })();
    try {
      await store.signInGoogle(next);
      if (store.demo) { location.hash = "#consent"; route(); }
    } catch (e) { console.error(e); toast(t("errSignin")); }
  };
}

async function viewConsent() {
  if (!store.uid) { location.hash = "#signin"; return; }
  await needLegal();
  const prof = await store.getProfile();
  const isNew = !prof || !prof.accepted_at;
  app.innerHTML = `<div class="form-wrap"><div class="panel stack">
    <h1>${esc(t(isNew ? "createTitle" : "consentTitle"))}</h1>
    <p class="muted">${esc(t("consentIntro"))}</p>
    <ul class="ticks">${t("consentPoints").split("|").map(x => `<li>${icon("check")}<span>${esc(x)}</span></li>`).join("")}</ul>
    <p><a href="#privacy" target="_blank" rel="noopener">${esc(t("readPrivacy"))}</a> · <a href="#terms" target="_blank" rel="noopener">${esc(t("readTerms"))}</a></p>
    <label class="check"><input type="checkbox" id="cPrivacy"><span>${esc(t("consentPrivacy"))}</span></label>
    <label class="check"><input type="checkbox" id="cTerms"><span>${esc(t("consentTerms"))}</span></label>
    <label class="check"><input type="checkbox" id="cAdult"><span>${esc(t("consentAdult"))}</span></label>
    <p class="err" id="cErr" role="alert" hidden></p>
    <div class="row"><button class="btn primary" id="cOk" type="button">${esc(t("consentAgree"))}</button><button class="btn" id="cNo" type="button">${esc(t("consentNo"))}</button></div>
  </div></div>`;
  document.getElementById("cOk").onclick = async () => {
    const ok = ["cPrivacy", "cTerms", "cAdult"].every(id => document.getElementById(id).checked);
    const err = document.getElementById("cErr");
    if (!ok) { err.textContent = t("consentNeedAll"); err.hidden = false; return; }
    try { await store.acceptPrivacy(NOTICE_VERSION, true, getCountry()); location.hash = takeNext(); }
    catch (e) { console.error(e); err.textContent = t("errSave"); err.hidden = false; }
  };
  document.getElementById("cNo").onclick = async () => { await store.signOut(); location.hash = "#home"; refreshHeader(); };
}

async function viewLegal(which) {
  await needLegal();
  app.innerHTML = `<article class="legal-page"><h1>${esc(t(which === "privacy" ? "privacyTitle" : "termsTitle"))}</h1>
    ${which === "privacy" ? privacyHtml(lang, cfg) : termsHtml(lang)}</article>`;
}

async function viewAccount() {
  if (!store.uid) { setNext("#account"); location.hash = "#signin"; return; }
  const [p, consents, mineAll] = await Promise.all([store.getProfile(), store.myConsents(), store.myCases()]);
  const purpose = k => t("purpose_" + k) || k;
  // B20261125211823: "Remove my WhatsApp number" shows while any of my posts carries one or the consent is still active.
  const waActive = mineAll.some(c => c.public_whatsapp) || consents.some(c => c.purpose === "public_whatsapp" && !c.withdrawn_at);
  app.innerHTML = `<div class="form-wrap stack">
    <h1>${esc(t("accountTitle"))}</h1>
    <div class="panel stack"><div class="row" style="justify-content:space-between"><div><b>${esc(t("signedInAs"))}</b><div class="muted"><bdi>${esc(store.email || "")}</bdi></div></div>
      <button class="btn sm" id="outBtn" type="button">${esc(t("signOut"))}</button></div>
      ${p && p.is_admin ? `<div class="row"><a class="btn sm" href="#dashboard" id="acctDash">${icon("sparkle")}${esc(t("dashTitle"))}</a><a class="btn sm" href="#admin">${icon("shield")}${esc(t("adminTitle"))}</a></div>` : ""}</div>
    <div class="panel stack"><h2>${esc(t("yourRights"))}</h2><p class="muted">${esc(t("yourRightsText"))}</p>
      <div class="row"><button class="btn" id="dlBtn" type="button">${icon("poster")}${esc(t("downloadData"))}</button>
      <a class="btn" href="#mine">${icon("paw")}${esc(t("editPosts"))}</a></div></div>
    <div class="panel stack"><h2>${esc(t("consentsTitle"))}</h2>
      ${consents.length ? `<ul class="consent-list">${consents.map(c => `<li>${icon("check")}<div>${consentRef(c) ? `<a class="consent-ref" href="${esc(consentRef(c))}"><b>${esc(purpose(c.purpose))}</b></a>` : `<b>${esc(purpose(c.purpose))}</b>`}
        <div class="meta"><span><bdi>${esc((c.given_at || "").slice(0, 10))}</bdi>${c.version && c.version !== "post" ? ` · ${esc(t("consentVersion"))} <bdi class="nowrap">${esc(c.version)}</bdi>` : ""}${c.notice_country ? ` · <span class="consent-country">${esc(countryById(c.notice_country).short[lang] || countryById(c.notice_country).short.en)}</span>` : ""}${c.withdrawn_at ? ` · <span class="withdrawn">${esc(t("consentWithdrawn"))} <bdi>${esc(c.withdrawn_at.slice(0, 10))}</bdi></span>` : ""}</span></div></div></li>`).join("")}</ul>` : `<p class="muted">—</p>`}
      <p class="help">${esc(t("withdrawHelp"))}</p></div>
    ${waActive ? `<div class="panel stack" id="waPanel"><h2>${esc(t("removeWaTitle"))}</h2><p class="muted">${esc(t("removeWaText"))}</p>
      <div><button class="btn" id="removeWa" type="button">${icon("whatsapp")}${esc(t("removeWaBtn"))}</button></div></div>` : ""}
    <div class="panel stack danger"><h2>${esc(t("deleteAccountTitle"))}</h2><p class="muted">${esc(t("deleteAccountText"))}</p>
      <div><button class="btn lost" id="delAcc" type="button">${esc(t("deleteAccountBtn"))}</button></div></div>
  </div>`;
  document.getElementById("outBtn").onclick = async () => { await store.signOut(); refreshHeader(); location.hash = "#home"; };
  document.getElementById("dlBtn").onclick = async () => {
    try {
      const data = await store.exportMyData();
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
      a.download = `my-data-${today()}.json`; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast(t("downloadReady"));
    } catch (e) { console.error(e); toast(t("errSave")); }
  };
  const rw = document.getElementById("removeWa");
  if (rw) rw.onclick = async () => {
    if (!rw.dataset.armed) { rw.dataset.armed = "1"; rw.textContent = t("removeWaConfirm"); return; }
    rw.disabled = true; rw.textContent = t("saving");
    try { await store.withdrawWhatsapp(); toast(t("removeWaDone")); await viewAccount(); }
    catch (e) { console.error(e); rw.disabled = false; rw.textContent = t("removeWaBtn"); delete rw.dataset.armed; toast(t("errSave")); }
  };
  const del = document.getElementById("delAcc");
  del.onclick = async () => {
    if (!del.dataset.armed) { del.dataset.armed = "1"; del.textContent = t("deleteAccountConfirm"); return; }
    del.disabled = true; del.textContent = t("saving");
    try { await store.deleteMyAccount(); refreshHeader(); location.hash = "#home"; toast(t("accountDeleted")); }
    catch (e) { console.error(e); del.disabled = false; toast(t("errSave")); }
  };
}

async function viewEdit(id) {
  if (!(await requireAccount("#edit-" + id))) return;
  const c = await store.getCase(id);
  if (!c || c.owner_id !== store.uid) { app.innerHTML = emptyHtml(t("notFound"), "#mine", t("mineTitle")); return; }
  const f = (key, label, val, extra = "") => `<label><span class="lbl">${esc(t(label))}</span><input id="e_${key}" value="${esc(val || "")}" ${extra.includes("dir=") ? "" : 'dir="auto" '}${extra}></label>`;
  app.innerHTML = `<div class="form-wrap"><a class="crumb" href="#case-${esc(c.id)}">${icon("arrow", "ic flip-back")} ${esc(titleOf(c))}</a>
    <form class="panel stack" id="ef" novalidate><h1>${esc(t("editTitle"))}</h1>
    ${c.kind === "lost" ? f("pet_name", "fName", c.pet_name, 'maxlength="60"') : ""}
    ${f("breed", "fBreed", c.breed, 'maxlength="80"')}${f("colors", "fColors", c.colors, 'maxlength="160"')}${f("eye_color", "fEyes", c.eye_color, 'maxlength="40"')}
    ${f("markings", "fMarks", c.markings, 'maxlength="300"')}${f("district", "fDistrict", c.district, 'maxlength="80"')}
    <label><span class="lbl">${esc(t("fDesc"))}</span><textarea id="e_description" maxlength="2000" dir="auto">${esc(c.description || "")}</textarea></label>
    ${c.kind === "lost" ? f("reward", "fReward", c.reward, 'maxlength="60"') : ""}
    ${c.status === "open" ? `${f("public_whatsapp", "fWhatsapp", c.public_whatsapp, 'type="tel" dir="ltr" maxlength="20"')}
    <label class="check"><input type="checkbox" id="e_waOk" ${c.public_whatsapp ? "checked" : ""}><span>${esc(t("waConsent"))}</span></label>`
      : `<p class="help" id="waClosedNote">${esc(t("waClosedNote"))}</p>`}
    <p class="err" id="eErr" role="alert" hidden></p>
    <div class="row"><button class="btn primary" type="submit">${esc(t("saveChanges"))}</button><a class="btn" href="#case-${esc(c.id)}">${esc(t("cancel"))}</a></div></form></div>`;
  document.getElementById("ef").onsubmit = async ev => {
    ev.preventDefault();
    const v = k => { const el = document.getElementById("e_" + k); return el ? el.value.trim() : undefined; };
    const wa = (v("public_whatsapp") || "").replace(/[^\d+]/g, "");
    const err = document.getElementById("eErr");
    if (wa && !(document.getElementById("e_waOk") || {}).checked) { err.textContent = t("waConsentNeed"); err.hidden = false; return; }
    if (rowHasPhone(Object.fromEntries(["pet_name", "breed", "colors", "eye_color", "markings", "district", "description", "reward"].map(k => [k, v(k)])))) { err.textContent = t("errPhoneText"); err.hidden = false; return; }
    const patch = { breed: v("breed") || null, colors: v("colors") || c.colors, eye_color: v("eye_color") || null, markings: v("markings") || null,
      district: v("district") || null, description: v("description") || null, public_whatsapp: wa || null };
    if (c.kind === "lost") { patch.pet_name = v("pet_name") || null; patch.reward = v("reward") || null; }
    try {
      await store.updateCase(c.id, patch); // v1.36: the database writes the linked WhatsApp consent row itself
      const after = await store.getCase(c.id).catch(() => null);
      toast(after && after.held_for ? t("heldToast") : t("saved2")); location.hash = "#case-" + c.id;
    }
    catch (e) { console.error(e); err.textContent = t("errSave"); err.hidden = false; }
  };
}

async function viewAdmin() {
  if (!(await requireAccount("#admin"))) return;
  const p = await store.getProfile();
  if (!p || !p.is_admin) { app.innerHTML = emptyHtml(t("adminOnly")); return; }
  const [flags, hidden, modlog, held] = await Promise.all([store.listFlags(), store.listHidden(), store.listRemovalLog().catch(e => { console.error(e); return []; }),
    store.listHeld().catch(e => { console.error(e); return []; })]);
  const cases = {};
  for (const id of [...new Set(flags.map(f => f.case_id))].slice(0, 50)) { try { cases[id] = await store.getCase(id); } catch (e) { /* gone */ } }
  app.innerHTML = `<h1>${esc(t("adminTitle"))}</h1>
    <p><a class="link-arrow" href="#dashboard" id="modToDash">${icon("sparkle")} ${esc(t("dashTitle"))} ${icon("arrow", "ic flip")}</a></p>
    <div class="section-head"><div><h2>${esc(t("adminReports"))}</h2><p>${esc(t("adminReportsHelp"))}</p></div></div>
    <div class="list">${flags.length ? flags.map(f => { const c = cases[f.case_id]; return `<div class="msg"><div class="who"><bdi>${esc((f.created_at || "").slice(0, 16).replace("T", " "))}</bdi></div>
      <p style="margin:.3em 0">${esc(f.reason)}</p>
      ${f.message ? `<blockquote class="reported-msg"><div class="who">${esc(t("adminMsgFrom"))} ${esc(t("visitor"))} ${esc(shortId(f.message.from_id))}</div><p dir="auto" style="margin:.3em 0; white-space:pre-wrap">${esc(f.message.body)}</p></blockquote>` : ""}
      ${c ? `<a href="#case-${esc(c.id)}">${esc(titleOf(c))}</a> <span class="pill soft">${esc(t(c.status))}</span>` : `<span class="muted">${esc(t("notFound"))}</span>`}
      <div class="row" style="margin-top:8px">${f.message ? `<button class="btn sm lost" data-block="${esc(f.message.from_id)}" type="button">${esc(t("adminBlockSender"))}</button>` : `${c && c.status !== "hidden" ? `<button class="btn sm lost" data-hide="${esc(c.id)}" type="button">${esc(t("adminHide"))}</button>` : ""}
      ${c ? `<button class="btn sm" data-block="${esc(c.owner_id)}" type="button">${esc(t("adminBlock"))}</button>` : ""}`}
      <button class="btn sm" data-clear="${esc(f.id)}" type="button">${esc(t("adminClear"))}</button></div></div>`; }).join("") : emptyHtml(t("adminNoReports"))}</div>
    <div class="section-head"><div><h2 id="heldTitle">${esc(t("adminHeld"))}</h2><p>${esc(t("adminHeldHelp"))}</p></div></div>
    <div class="list" id="heldList">${held.length ? held.map(c => `<div class="msg" data-held="${esc(c.id)}"><a href="#case-${esc(c.id)}"><bdi>${esc(titleOf(c))}</bdi></a>
      <span class="pill held">${esc(t("heldReason_" + c.held_for) || c.held_for)}</span>
      ${c.description ? `<p dir="auto" class="clamp" style="margin:.3em 0">${esc(c.description)}</p>` : ""}
      <div class="row" style="margin-top:8px"><button class="btn sm found" data-approve="${esc(c.id)}" type="button">${esc(t("adminApprove"))}</button>
      <button class="btn sm lost" data-keephidden="${esc(c.id)}" type="button">${esc(t("adminKeepHidden"))}</button></div></div>`).join("") : `<p class="muted" id="heldNone">${esc(t("adminHeldNone"))}</p>`}</div>
    <div class="section-head"><div><h2>${esc(t("adminHidden"))}</h2></div></div>
    <div class="list">${hidden.length ? hidden.map(c => `<div class="msg"><a href="#case-${esc(c.id)}">${esc(titleOf(c))}</a>
      <div class="row" style="margin-top:8px"><button class="btn sm" data-unhide="${esc(c.id)}" type="button">${esc(t("adminUnhide"))}</button></div></div>`).join("") : `<p class="muted">—</p>`}</div>
    <div class="section-head"><div><h2 id="modLogTitle">${esc(t("adminLog"))}</h2><p>${esc(t("adminLogHelp"))}</p></div></div>
    ${modlog.length ? `<table class="legal" id="modLog" aria-labelledby="modLogTitle"><thead><tr><th scope="col">${esc(t("logDate"))}</th><th scope="col">${esc(t("logPost"))}</th><th scope="col">${esc(t("logAction"))}</th><th scope="col">${esc(t("logReason"))}</th></tr></thead><tbody>
      ${modlog.map(l => `<tr><td><bdi>${esc((l.at || "").slice(0, 16).replace("T", " "))}</bdi></td><td><a href="#case-${esc(l.case_id)}"><bdi>${esc(shortId(l.case_id))}</bdi></a></td>
      <td>${esc(t(l.action === "hidden" ? "logHidden" : "logRestored"))}</td><td dir="auto">${esc(l.reason === "moderator decision" ? t("logModDecision") : l.reason === "shown again by a moderator" ? t("logShownAgain")
        : String(l.reason).startsWith("held for review: ") ? t("logHeld") + ": " + (t("heldReason_" + l.reason.slice(17)) || l.reason.slice(17)) : l.reason)}</td></tr>`).join("")}</tbody></table>` : `<p class="muted" id="modLogEmpty">${esc(t("adminLogEmpty"))}</p>`}
    <div id="moreAdmin"></div>`;
  const act = (sel, fn) => app.querySelectorAll(sel).forEach(b => b.onclick = async () => { try { await fn(b); toast(t("saved2")); route(); } catch (e) { console.error(e); toast(t("errSave")); } });
  act("[data-hide]", b => store.updateCase(b.dataset.hide, { status: "hidden" }));
  act("[data-unhide]", b => store.updateCase(b.dataset.unhide, { status: "open", held_for: null }));
  act("[data-approve]", b => store.updateCase(b.dataset.approve, { held_for: null }));
  act("[data-keephidden]", b => store.updateCase(b.dataset.keephidden, { status: "hidden" }));
  act("[data-block]", b => store.setBlocked(b.dataset.block, true));
  act("[data-clear]", b => store.clearFlag(b.dataset.clear));
  await needMore();
  await drawMoreAdmin(document.getElementById("moreAdmin")); // v1.18: held care and adoption items, photo reuse, ratings, suggested places, reports
}

/* ---------- header account button + alert badge ---------- */
function refreshHeader() {
  const tools = document.querySelector(".tools");
  let a = document.getElementById("acctBtn");
  if (!a && tools) { a = document.createElement("a"); a.id = "acctBtn"; a.className = "lang"; tools.prepend(a); }
  if (a) { a.href = store.uid ? "#account" : "#signin"; a.innerHTML = `${icon("user")}<span class="tool-label">${esc(t(store.uid ? "accountShort" : "signinShort"))}</span>`; a.title = t(store.uid ? "accountShort" : "signinShort");
    a.setAttribute("aria-label", t(store.uid ? "accountShort" : "signinShort")); }
  const foot = document.querySelector(".foot");
  if (foot && !document.getElementById("legalLinks")) { const p = document.createElement("p"); p.id = "legalLinks"; foot.append(p); }
  const ll = document.getElementById("legalLinks");
  if (ll) ll.innerHTML = `<a href="#poster">${esc(t("makePoster"))}</a> · <a href="#privacy">${esc(t("privacyTitle"))}</a> · <a href="#terms">${esc(t("termsTitle"))}</a>${cfg.contactEmail ? ` · <bdi>${esc(cfg.contactEmail)}</bdi>` : ""}`;
}

// "New since your last visit": unread messages + new posts that match one of my open posts.
function seenKey() { return "lpf-seen-" + (store.uid || ""); }
function getSeen() { try { return JSON.parse(localStorage.getItem(seenKey()) || "null") || { at: new Date(0).toISOString() }; } catch (e) { return { at: new Date(0).toISOString() }; } }
function markSeen() { try { localStorage.setItem(seenKey(), JSON.stringify({ at: new Date().toISOString() })); } catch (e) { /* optional */ } }
async function computeNews() {
  if (!store.uid) return { msgs: 0, posts: 0, sightings: 0 };
  await needMatch();
  const seen = getSeen().at;
  const [mine, msgs] = await Promise.all([store.myCases(), store.myMessages()]);
  const unread = msgs.filter(m => m.to_id === store.uid && (m.created_at || "") > seen).length;
  const sights = await store.sightingsForMe(mine.map(c => c.id)).catch(() => []);
  const fresh = new Set();
  for (const c of mine.filter(x => x.status === "open")) {
    const others = inCountry(await store.listCases({ kind: c.kind === "lost" ? "found" : "lost", species: c.species, limit: 200 }), countryOf(c.city));
    others.filter(o => (o.created_at || "") > seen).forEach(o => { const r = c.kind === "lost" ? scoreMatch(eff(c), eff(o)) : scoreMatch(eff(o), eff(c)); if (r && r.score >= 40) fresh.add(o.id); });
  }
  return { msgs: unread, posts: fresh.size, sightings: sights.filter(x => (x.created_at || "") > seen).length, sightsByCase: countBy(sights, "case_id") };
}
function countBy(list, k) { const o = {}; list.forEach(x => { o[x[k]] = (o[x[k]] || 0) + 1; }); return o; }
async function updateBadge() {
  let n = 0;
  try { const x = await computeNews(); n = x.msgs + x.posts + x.sightings; } catch (e) { n = 0; }
  document.querySelectorAll('[data-nav="mine"]').forEach(a => {
    let b = a.querySelector(".badge");
    if (!n) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement("span"); b.className = "badge"; a.append(b); }
    b.textContent = n > 9 ? "9+" : String(n); b.setAttribute("aria-label", t("newItems").replace("{n}", n));
  });
}

const GOOGLE_G = `<svg class="ic" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

/* ---------- router ---------- */
async function route() {
  killMap();
  document.body.classList.remove("in-wizard", "fab-away");
  refreshHeader();
  const h = (location.hash || "#home").slice(1) || "home";
  document.body.classList.toggle("no-fab", /^(case-|consent|signin)/.test(h)); // v1.29: these pages have their own action buttons
  document.querySelectorAll("[data-nav]").forEach(a => a.classList.toggle("on", h === a.dataset.nav || (a.dataset.nav === "home" && h === "home") || (h.startsWith("report-") && a.dataset.nav === "browse-" + h.slice(7)) || (a.dataset.nav === "more" && isMoreRoute(h))));
  app.innerHTML = `<p class="muted">${esc(t("loading"))}</p>`;
  try {
    if (h === "home" || h === "") await viewHome();
    else if (h === "browse-lost" || h === "browse-found") await viewBrowse(h.slice(7));
    else if (h.startsWith("report-found?tag=")) { // v1.44: a finder scanned a collar tag
      const code = decodeURIComponent(h.slice(17)).toUpperCase().trim();
      try { sessionStorage.setItem("lpf-tag", code); } catch (e) { /* the post still works without the code */ }
      try { history.replaceState(null, "", location.pathname + location.search + "#report-found"); } catch (e) { /* fine */ }
      if (await requireAccount("#report-found")) viewReport("found");
    }
    else if (h === "report-lost" || h === "report-found") { if (await requireAccount("#" + h)) viewReport(h.slice(7)); }
    else if (h.startsWith("case-")) await viewCase(h.slice(5));
    else if (h.startsWith("edit-")) await viewEdit(h.slice(5));
    else if (h === "mine") { if (await requireAccount("#mine")) await viewMine(); }
    else if (h === "pets" || h.startsWith("pets-")) { const [m] = await Promise.all([needPets(), loadExtra(lang)]); m.viewPets({ t, app, icon, toast, speciesWord, writeDraft, tagLink, foundPosts: () => store.listCases({ kind: "found", limit: 500 }) }, h.startsWith("pets-") ? h.slice(5) : null); }
    else if (h === "signin") viewSignin();
    else if (h === "consent") await viewConsent();
    else if (h === "account") await viewAccount();
    else if (h === "privacy" || h === "terms") await viewLegal(h);
    else if (h === "admin") await viewAdmin();
    else if (isDashRoute(h)) { await Promise.all([needAdmin(), loadExtra(lang)]); await routeDash(h); } // v1.22: administrator dashboard
    else if (h === "poster" || h.startsWith("poster-")) await viewPosterMaker(h.startsWith("poster-") ? h.slice(7) : null);
    else if (isMoreRoute(h)) { await needMore(); await routeMore(h); } // v1.18: More, Pet care, Adopt, Vets & health, Emergency, Health tips, Help
    else await viewHome();
  } catch (e) {
    console.error(e);
    app.innerHTML = `<p class="err">${esc(t("errSave"))}</p>`;
  }
}

/* ---------- install as an app (PWA) ---------- */
let installEvt = null;
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; const b = document.getElementById("installCard"); if (b) b.hidden = installDismissed(); });
window.addEventListener("appinstalled", () => { installEvt = null; const b = document.getElementById("installCard"); if (b) b.hidden = true; });
const isStandalone = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
function installDismissed() { try { return localStorage.getItem("lpf-install-off") === "1"; } catch (e) { return false; } }
function installCardHtml() {
  return `<div class="install-card" id="installCard" hidden>${icon("home")}<div><b>${esc(t("installTitle"))}</b><span id="installHelp">${esc(t("installSub"))}</span></div>
    <button class="btn sm primary" type="button" id="installBtn">${esc(t("installBtn"))}</button><button class="icon-btn" type="button" id="installX" aria-label="${esc(t("installLater"))}">${icon("x")}</button></div>`;
}
function wireInstall() {
  const card = document.getElementById("installCard"); if (!card) return;
  if (isStandalone() || installDismissed()) return;
  if (installEvt) card.hidden = false;
  else if (isIOS()) { card.hidden = false; document.getElementById("installHelp").textContent = t("installIOS"); document.getElementById("installBtn").hidden = true; }
  document.getElementById("installBtn").onclick = async () => { if (!installEvt) return; installEvt.prompt(); try { await installEvt.userChoice; } catch (e) { /* ignore */ } installEvt = null; card.hidden = true; };
  document.getElementById("installX").onclick = () => { card.hidden = true; try { localStorage.setItem("lpf-install-off", "1"); } catch (e) { /* optional */ } };
}

/* ---------- home ---------- */
async function viewHome() {
  const [allLost, allFound] = (await Promise.all([
    store.listCases({ kind: "lost", limit: 1000 }), store.listCases({ kind: "found", limit: 1000 })])).map(r => inCountry(r));
  const lost = allLost.slice(0, 8), found = allFound.slice(0, 8);
  const reunited = store.countReunited ? await store.countReunited() : 0;
  // v1.32 noticeboard: the newest open posts, lost and found taking turns, pinned in the hero (at most 3).
  const pinned = []; for (let i = 0; pinned.length < 3 && (i < lost.length || i < found.length); i++) { if (lost[i]) pinned.push(lost[i]); if (found[i] && pinned.length < 3) pinned.push(found[i]); }
  const stories = store.listStories ? (await store.listStories(12).catch(() => [])).filter(x => countryOf(x.case.city) === getCountry()).slice(0, 3) : [];
  app.innerHTML = `
  <section class="hero" aria-labelledby="heroTitle"><div class="hero-in">
    <div class="hero-text">
      <h1 id="heroTitle">${esc(t("heroTitle"))}</h1>
      <p class="lead">${esc(t("heroLine"))}</p>
      <div class="cta-grid">
        <a class="cta lost" href="#report-lost">${icon("search")}<div><b>${esc(t("iLost"))}</b><span>${esc(t("lostSub"))}</span></div></a>
        <a class="cta found" href="#report-found">${icon("heart")}<div><b>${esc(t("iFound"))}</b><span>${esc(t("foundSub"))}</span></div></a>
      </div>
      <a class="cta-mini" href="#poster">${icon("poster")}<span><b>${esc(t("makePoster"))}</b> <span class="cta-mini-sub">${esc(t("pmHomeSub"))}</span></span></a>
      ${installCardHtml()}
      <ul class="trust"><li>${icon("check")}${esc(t("trustFree"))}</li><li>${icon("check")}${esc(t("trustNoSignup"))}</li><li>${icon("check")}${esc(t("trustPrivate"))}</li></ul>
    </div>
    <section class="board" aria-labelledby="boardTitle">
      <h2 id="boardTitle" class="board-title">${esc(t("boardTitle"))}</h2>
      <div class="board-pins">${pinned.length ? pinned.map(pinHtml).join("") : boardEmptyHtml()}</div>
      <div class="stats" role="list">
        <div class="stat lost" role="listitem">${icon("search")}<div><b>${allLost.length}</b><span>${esc(plural("statLost", allLost.length))}</span></div></div>
        <div class="stat found" role="listitem">${icon("heart")}<div><b>${allFound.length}</b><span>${esc(plural("statFound", allFound.length))}</span></div></div>
        ${reunited ? `<div class="stat reunited" role="listitem">${icon("sparkle")}<div><b>${reunited}</b><span>${esc(plural("statReunited", reunited))}</span></div></div>`
          : `<div class="stat reunited hope" role="listitem">${icon("sparkle")}<div><span class="hope-line">${esc(t("statHope"))}</span></div></div>`}
      </div>
    </section>
  </div></section>
  ${countryLine("countryHome")}
  ${stories.length ? `<section class="stories" id="storiesHome" aria-labelledby="storiesTitle">
    <div class="section-head"><div><h2 id="storiesTitle">${esc(t("storyTitle"))}</h2><p>${esc(t("storySub"))}</p></div></div>
    <div class="story-grid">${stories.map(storyCardHtml).join("")}</div></section>` : ""}
  <section class="home-more" aria-labelledby="homeMoreTitle">
    <div class="section-head"><div><h2 id="homeMoreTitle">${esc(t("homeMoreTitle"))}</h2><p>${esc(t("homeMoreSub"))}</p></div></div>
    <div class="more-grid">${[["#care", "heart", "care", "homeCare"], ["#adopt", "home", "adopt", "homeAdopt"], ["#vets", "vet", "vets", "homeVets"], ["#help", "help", "help", "homeHelp"]]
      .map(([href, ic, k, id]) => `<a class="more-card" id="${id}" href="${href}">${icon(ic)}<div><b>${esc(t(k + "Title"))}</b><span>${esc(t(k + "Sub"))}</span></div>${icon("arrow", "ic flip")}</a>`).join("")}</div>
    <a class="more-card emerg" href="#emergency" id="homeEmergency">${icon("alert")}<div><b>${esc(t("emergencyBtn"))}</b><span>${esc(t("emergencyHomeSub"))}</span></div>${icon("arrow", "ic flip")}</a>
  </section>
  <div class="section-head"><div><h2>${esc(t("recentFound"))}</h2><p>${esc(t("recentFoundSub"))}</p></div><a class="link-arrow" href="#browse-found">${esc(t("seeAll"))} ${icon("arrow", "ic flip")}</a></div>
  <div class="grid">${found.map(cardHtml).join("") || emptyHtml(t("emptyFound"), "#report-found", t("iFound"), "found")}</div>
  <div class="section-head"><div><h2>${esc(t("recentLost"))}</h2><p>${esc(t("recentLostSub"))}</p></div><a class="link-arrow" href="#browse-lost">${esc(t("seeAll"))} ${icon("arrow", "ic flip")}</a></div>
  <div class="grid">${lost.map(cardHtml).join("") || emptyHtml(t("emptyLost"), "#report-lost", t("iLost"), "lost")}</div>
  <div class="section-head"><div><h2>${esc(t("howTitle"))}</h2></div></div>
  <div class="tips" role="list">
    <div class="tip" role="listitem">${icon("camera")}<h3>${esc(t("how1t"))}</h3><p>${esc(t("how1"))}</p></div>
    <div class="tip" role="listitem">${icon("sparkle")}<h3>${esc(t("how2t"))}</h3><p>${esc(t("how2"))}</p></div>
    <div class="tip" role="listitem">${icon("message")}<h3>${esc(t("how3t"))}</h3><p>${esc(t("how3"))}</p></div>
  </div>`;
  wireInstall();
}

/* ---------- poster maker (open to everyone; nothing leaves the browser) ---------- */
const PM_KEY = "lpf-poster-draft";
// v1.36 (B20261128184949): unsent report and poster drafts stay in this browser for at most 7 days (privacy notice says so).
const DRAFT_DAYS = 7;
const readDraft = key => {
  try {
    const o = JSON.parse(localStorage.getItem(key) || "null");
    if (o && typeof o === "object" && typeof o._at === "number" && Date.now() - o._at < DRAFT_DAYS * 864e5) { delete o._at; return o; }
    if (o !== null) localStorage.removeItem(key); // too old, or saved before v1.36 without a date
  } catch (e) { try { localStorage.removeItem(key); } catch (e2) { /* optional */ } }
  return {};
};
const writeDraft = (key, o) => { try { localStorage.setItem(key, JSON.stringify({ ...o, _at: Date.now() })); } catch (e) { /* optional */ } };
// v1.44: the address a collar tag's QR opens (the live site's address when set, else this page).
const tagLink = code => (cfg.siteUrl ? cfg.siteUrl.replace(/\/$/, "") + "/" : location.origin + location.pathname) + "#report-found?tag=" + encodeURIComponent(code);
const TAG_OK = /^LPF-[A-HJKMNP-Z2-9]{6}$/;
const readTag = () => { try { return sessionStorage.getItem("lpf-tag") || ""; } catch (e) { return ""; } };
const hasPets = () => { try { return (localStorage.getItem("lpf-pets-v1") || "[]").length > 2; } catch (e) { return false; } };
const waLink = phone => { const dg = String(phone || "").replace(/[^\d]/g, "").replace(/^00/, "").replace(/^0/, countryById(getCountry()).dial); return dg.length >= 9 ? "https://wa.me/" + dg : ""; };

async function viewPosterMaker(caseId) {
  await needPoster();
  const c = caseId ? await store.getCase(caseId) : null;
  let draft = {};
  if (!c) draft = readDraft(PM_KEY);
  const st = c ? {
    kind: c.kind, species: c.species, name: c.pet_name || "", breed: c.breed || "", sex: c.sex || "unknown", colors: c.colors || "",
    eyes: c.eye_color || "", marks: c.markings || "", note: "", city: c.city || defaultCity(), district: c.district || "", date: c.event_date || today(),
    reward: c.reward || "", phone: "", qr: "post", size: "a4", plang: "both", theme: "auto", tear: false, // v1.43 (B20261227215403): private by default, no phone unless the owner adds it
  } : Object.assign({ kind: "lost", species: "cat", name: "", breed: "", sex: "unknown", colors: "", eyes: "", marks: "", note: "", city: defaultCity(),
    district: "", date: today(), reward: "", phone: "", qr: "whatsapp", size: "a4", plang: "both", theme: "auto", tear: true }, draft);
  let photos = c ? (c.photos || []).map(safeImg).filter(Boolean).slice(0, 3) : [];
  const chip = (name, value, label, checked) => `<label class="chip"><input type="radio" name="${name}" value="${esc(value)}"${checked ? " checked" : ""}><span>${esc(label)}</span></label>`;
  const optional = `<small class="opt">${esc(t("optional"))}</small>`;
  const inp = (id, label, extra = "") => `<label><span class="lbl">${esc(t(label))} ${optional}</span><input id="pm_${id}" value="${esc(st[id])}" dir="auto" ${extra}></label>`;
  const districts = districtOpts();

  app.innerHTML = `<div class="pm">
  <div class="form-intro ${esc(st.kind)}" id="pmIntro">${icon("poster")}<div><h1>${esc(t("pmTitle"))}</h1><p>${esc(t("pmSub"))}</p></div></div>
  ${c ? `<p class="notice">${icon("check")}<span>${esc(t("pmFromPost"))}</span></p>` : ""}
  <div class="pm-grid">
  <form id="pmForm" class="stack" novalidate>
    <fieldset class="panel"><legend>${esc(t("pmKind"))}</legend>
      <div class="chips">${chip("kind", "lost", t("lost"), st.kind === "lost")}${chip("kind", "found", t("found"), st.kind === "found")}</div>
      <div class="fieldset-q">${esc(t("fSpecies"))}</div>
      <div class="chips">${SPECIES.map(x => chip("species", x, speciesWord(x), st.species === x)).join("")}</div>
    </fieldset>
    <fieldset class="panel"><legend>${esc(t("pmPhotos"))}</legend>
      <label class="drop" for="pmPhotos">${icon("camera")}<b>${esc(t("addPhotos"))}</b><span>${esc(t("pmPhotosHelp"))}</span>
        <input id="pmPhotos" type="file" accept="image/*" multiple></label>
      <div class="previews" id="pmPrev"></div>
    </fieldset>
    <fieldset class="panel"><legend>${esc(t("pmDetails"))}</legend>
      ${inp("name", "fName", 'maxlength="40" autocomplete="off"')}
      ${inp("breed", "fBreed", `maxlength="60" list="breeds"`)}<datalist id="breeds">${BREEDS.map(b => `<option value="${esc(b)}">`).join("")}</datalist>
      <div class="fieldset-q">${esc(t("fSex"))}</div>
      <div class="chips">${["male", "female", "unknown"].map(x => chip("sex", x, t(x), st.sex === x)).join("")}</div>
      ${inp("colors", "fColors", `maxlength="80" placeholder="${esc(t("fColorsPh"))}"`)}
      ${inp("eyes", "fEyes", 'maxlength="40"')}
      ${inp("marks", "fMarks", `maxlength="90" placeholder="${esc(t("fMarksPh"))}"`)}
      <label><span class="lbl">${esc(t("pmNote"))} ${optional}</span><textarea id="pm_note" maxlength="160" rows="2" dir="auto" placeholder="${esc(t("pmNotePh"))}">${esc(st.note)}</textarea></label>
    </fieldset>
    <fieldset class="panel"><legend>${esc(t("pmWhere"))}</legend>
      <label>${esc(t("fCity"))}<select id="pm_city">${citiesIn(countryOf(st.city)).map(x => `<option value="${x.id}"${x.id === st.city ? " selected" : ""}>${esc(x[lang])}</option>`).join("")}</select></label>
      <label>${esc(t("fDistrict"))}<input id="pm_district" list="pmdl" maxlength="60" dir="auto" value="${esc(st.district)}" autocomplete="off"><datalist id="pmdl">${districts}</datalist></label>
      <label>${esc(t("date"))}<input id="pm_date" type="date" value="${esc(st.date)}" max="${today()}"></label>
    </fieldset>
    <fieldset class="panel"><legend>${esc(t("pmContact"))}</legend>
      ${c ? `<p class="notice" id="pmPrivate">${icon("shield")}<span>${esc(t("pmPrivateNote"))}</span></p>` : ""}
      <details class="pm-phone" id="pmPhoneBox"${!c || st.phone ? " open" : ""}><summary>${esc(t(c ? "pmAddPhone" : "pmPhone"))}</summary>
      <label><span class="lbl">${esc(t("pmPhone"))}</span><input id="pm_phone" type="tel" inputmode="tel" dir="ltr" maxlength="20" placeholder="05xxxxxxxx" value="${esc(st.phone)}" autocomplete="tel"></label>
      <p class="notice warn">${icon("shield")}<span>${esc(t("pmPhoneWarn"))}</span></p></details>
      ${inp("reward", "fReward", 'maxlength="40"')}
      <div class="fieldset-q">${esc(t("pmQr"))}</div>
      <div class="chips">${c ? chip("qr", "post", t("pmQrPost"), st.qr === "post") : ""}${chip("qr", "whatsapp", t("pmQrWa"), st.qr === "whatsapp")}${chip("qr", "none", t("pmQrNone"), st.qr === "none")}</div>
    </fieldset>
    <fieldset class="panel"><legend>${esc(t("pmDesign"))}</legend>
      <div class="fieldset-q">${esc(t("pmSize"))}</div>
      <div class="chips">${[["a4", "sizeA4"], ["a5", "sizeA5"], ["square", "sizeSquare"], ["story", "sizeStory"]].map(([v, k]) => chip("size", v, t(k), st.size === v)).join("")}</div>
      <div class="fieldset-q">${esc(t("pmLang"))}</div>
      <div class="chips">${[["both", "langBoth"], ["ar", "langAr"], ["en", "langEn"]].map(([v, k]) => chip("plang", v, t(k), st.plang === v)).join("")}</div>
      <div class="fieldset-q">${esc(t("pmTheme"))}</div>
      <div class="chips">${[["auto", "themeAuto"], ["teal", "themeTeal"], ["bold", "themeBold"]].map(([v, k]) => chip("theme", v, t(k), st.theme === v)).join("")}</div>
      <label class="check" id="pmTearWrap"><input type="checkbox" id="pm_tear"${st.tear ? " checked" : ""}><span>${esc(t("pmTear"))}<small class="muted" style="display:block">${esc(t("pmTearHelp"))}</small></span></label>
    </fieldset>
    <button class="btn primary pm-jump" type="button" id="pmJump">${icon("poster")}${esc(t("pmPreview"))}</button>
    <button class="btn ghost" type="button" id="pmReset">${esc(t("pmReset"))}</button>
  </form>
  <aside class="pm-side" aria-labelledby="pmPrevTitle">
    <div class="panel pm-preview">
      <h2 id="pmPrevTitle">${esc(t("pmPreview"))}</h2>
      <div class="pm-canvas" id="pmCanvas" role="img" aria-label="${esc(t("pmPreview"))}"></div>
      <p class="err" id="pmWarn" hidden></p>
      <div class="pm-actions" id="pmActions">
        <button class="btn primary" type="button" id="pmDl">${icon("download")}${esc(t("pmDownload"))}</button>
        <button class="btn" type="button" id="pmPrint">${icon("printer")}${esc(t("pmPrint"))}</button>
        <button class="btn" type="button" id="pmShare" hidden>${icon("share")}${esc(t("pmShare"))}</button>
      </div>
      <p class="muted small">${esc(t("pmPrintTip"))}</p>
      <p class="muted small">${icon("shield")} ${esc(t("pmPrivacy"))}</p>
      ${c ? "" : `<p class="small"><a href="#report-${esc(st.kind)}" id="pmAlso">${esc(t("pmAlsoPost"))}</a></p>`}
    </div>
  </aside>
  </div></div>`;

  const form = document.getElementById("pmForm");
  const val = id => (document.getElementById("pm_" + id)?.value || "").trim();
  const radio = n => (form.querySelector(`input[name="${n}"]:checked`) || {}).value;
  const read = () => ({
    kind: radio("kind"), species: radio("species"), sex: radio("sex"), qr: radio("qr"), size: radio("size"), plang: radio("plang"), theme: radio("theme"),
    name: val("name"), breed: val("breed"), colors: val("colors"), eyes: val("eyes"), marks: val("marks"), note: val("note"),
    city: val("city"), district: val("district"), date: val("date"), reward: val("reward"), phone: val("phone"), tear: document.getElementById("pm_tear").checked,
  });
  let current = null, seq = 0, timer = null;
  const fileName = v => `poster-${v.kind}-${(v.name || speciesWord(v.species)).replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 30)}.png`.toLowerCase();

  async function draw() {
    const v = read(), my = ++seq;
    if (!c) writeDraft(PM_KEY, v);
    document.getElementById("pmIntro").className = "form-intro " + v.kind;
    const also = document.getElementById("pmAlso"); if (also) also.href = "#report-" + v.kind;
    const print = v.size === "a4" || v.size === "a5";
    document.getElementById("pmTearWrap").hidden = !print;
    const qrUrl = v.qr === "post" && c ? caseLink(c.id) : v.qr === "whatsapp" ? waLink(v.phone) : "";
    const cityObj = city(v.city);
    const d = { kind: v.kind, species: v.species, name: v.name, breed: v.breed, sex: v.sex, colors: v.colors, eyes: v.eyes, marks: v.marks, note: v.note,
      district: v.district, cityEn: cityObj.en, cityAr: cityObj.ar, date: v.date, reward: v.reward, phone: v.phone, qrUrl, qrKind: v.qr, photos };
    const cv = await renderPoster(d, { size: v.size, lang: v.plang, theme: v.theme, tear: v.tear }, STRINGS);
    if (my !== seq) return; // a newer draw started
    current = { cv, v };
    const box = document.getElementById("pmCanvas"); box.replaceChildren(cv);
    box.dataset.size = v.size;
    // A poster without a photo is not recognised: Download, Print and Share wait for one (B20261203111807).
    const warn = document.getElementById("pmWarn"), noPhoto = !photos.length;
    ["pmDl", "pmPrint", "pmShare"].forEach(id => { const b = document.getElementById(id); if (b) b.disabled = noPhoto; });
    warn.textContent = noPhoto ? t("pmNeedPhoto") : t("pmNoContact"); warn.hidden = !noPhoto && !!(v.phone || qrUrl);
  }
  const later = () => { clearTimeout(timer); timer = setTimeout(draw, 200); };
  form.addEventListener("input", later);
  form.addEventListener("change", later);

  function drawThumbs() {
    const box = document.getElementById("pmPrev");
    box.innerHTML = photos.map((p, i) => `<div class="pv${i === 0 ? " main" : ""}"><button type="button" class="pv-img" data-main="${i}" aria-label="${esc(t("pmMain"))} ${i + 1}"><img src="${esc(p)}" alt=""></button>
      ${i === 0 ? `<span class="pv-tag">${esc(t("pmMain"))}</span>` : ""}<button type="button" class="pv-x" data-rm="${i}" aria-label="${esc(t("pmRemove"))}">${icon("x")}</button></div>`).join("");
    box.querySelectorAll("[data-main]").forEach(b => b.onclick = () => { const i = +b.dataset.main; photos.unshift(...photos.splice(i, 1)); drawThumbs(); draw(); });
    box.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { photos.splice(+b.dataset.rm, 1); drawThumbs(); draw(); });
  }
  document.getElementById("pmPhotos").onchange = async e => {
    for (const file of [...e.target.files].slice(0, 3)) {
      try { const blob = await shrink(file, 1600, 0.88); photos.push(await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); })); }
      catch (err) { toast(t("errSave")); }
    }
    photos = photos.slice(-3); e.target.value = ""; drawThumbs(); draw();
  };
  document.getElementById("pmJump").onclick = () => document.getElementById("pmPrevTitle").scrollIntoView({ behavior: "smooth", block: "start" });
  document.getElementById("pmReset").onclick = () => { try { localStorage.removeItem(PM_KEY); } catch (e) { /* optional */ } photos = []; viewPosterMaker(caseId); };

  async function blobNow() { if (!current) await draw(); return canvasBlob(current.cv); }
  document.getElementById("pmDl").onclick = async () => {
    const blob = await blobNow(); if (!blob) { toast(t("errSave")); return; }
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = fileName(current.v);
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };
  document.getElementById("pmPrint").onclick = async () => {
    if (!current) await draw();
    const sz = SIZES[current.v.size] || SIZES.a4;
    let area = document.getElementById("printArea");
    if (!area) { area = document.createElement("div"); area.id = "printArea"; document.body.append(area); }
    area.innerHTML = `<style>@page { size: ${sz.print || "auto"}; margin: ${sz.print ? "0" : "10mm"}; }</style><img alt="" src="${current.cv.toDataURL("image/png")}">`;
    document.body.classList.add("printing");
    const done = () => { document.body.classList.remove("printing"); window.removeEventListener("afterprint", done); };
    window.addEventListener("afterprint", done);
    setTimeout(() => { window.print(); setTimeout(done, 1500); }, 150);
  };
  const shareBtn = document.getElementById("pmShare");
  try { shareBtn.hidden = !(navigator.canShare && navigator.canShare({ files: [new File([new Blob(["x"], { type: "image/png" })], "p.png", { type: "image/png" })] })); } catch (e) { shareBtn.hidden = true; }
  shareBtn.onclick = async () => {
    const blob = await blobNow(); if (!blob) return;
    try { await navigator.share({ files: [new File([blob], fileName(current.v), { type: "image/png" })], text: c ? caseLink(c.id) : "" }); } catch (e) { /* cancelled */ }
  };
  drawThumbs();
  await draw();
}

/* ---------- browse ---------- */
async function viewBrowse(kind) {
  const all = inCountry(await store.listCases({ kind, limit: 500 }));
  const speciesOpts = SPECIES.map(s => `<option value="${s}">${esc(speciesWord(s))}</option>`).join("");
  app.innerHTML = `
  <div class="page-head"><div><h1>${esc(t(kind === "lost" ? "navLost" : "navFound"))}</h1><p>${esc(t(kind === "lost" ? "browseLostSub" : "browseFoundSub"))}</p></div>
    <a class="btn ${kind}" href="#report-${kind}">${icon(kind === "lost" ? "search" : "heart")}${esc(t(kind === "lost" ? "iLost" : "iFound"))}</a></div>
  <div class="filters" role="search">
    <div class="search-field">${icon("search")}<input id="fText" type="search" placeholder="${esc(t("searchPh"))}" aria-label="${esc(t("searchPh"))}"></div>
    <select id="fSpecies" aria-label="${esc(t("fSpecies"))}"><option value="">${esc(t("allSpecies"))}</option>${speciesOpts}</select>
    <select id="fCity" aria-label="${esc(t("fCity"))}"><option value="">${esc(t("allCities"))}</option>${cityOpts("")}</select>
    <div class="seg" role="group" aria-label="${esc(t("viewAs"))}"><button class="on" id="vList" type="button" aria-pressed="true">${esc(t("listView"))}</button><button id="vMap" type="button" aria-pressed="false">${icon("pin")}${esc(t("mapView"))}</button></div>
  </div>
  <div class="count-row"><p class="count" id="count" aria-live="polite"></p>${countryLine("countryBrowse")}</div>
  <div id="mapBox" class="map" hidden></div>
  <div id="results" class="grid"></div>`;
  let mode = "list";
  const draw = () => {
    const sp = document.getElementById("fSpecies").value, ct = document.getElementById("fCity").value;
    const q = document.getElementById("fText").value.trim().toLowerCase();
    const rows = all.filter(c => (!sp || c.species === sp) && (!ct || c.city === ct) &&
      (!q || [c.pet_name, c.breed, c.colors, c.eye_color, c.markings, c.district, c.description, ...Object.values(c.ar || {}), ...(c.example ? [] : [swapList(c.colors), swapWord(c.eye_color), swapWord(c.district)])].join(" ").toLowerCase().includes(q)));
    // "1 post", "2 posts"; Arabic has six plural forms (منشور واحد، منشوران، 3 منشورات، 11 منشوراً…).
    let pr = "other"; try { pr = new Intl.PluralRules(lang === "ar" ? "ar" : "en").select(rows.length); } catch (e) { /* fallback */ }
    const key = (STRINGS[lang] || {})["results_" + pr] ? "results_" + pr : "resultsCount";
    document.getElementById("count").textContent = t(key).replace("{n}", rows.length);
    const other = kind === "lost" ? "found" : "lost";
    document.getElementById("results").innerHTML = rows.map(cardHtml).join("") || (all.length
      ? `<div class="empty">${icon("search")}<p>${esc(t("noResults"))}</p><div class="row" style="justify-content:center;gap:10px;flex-wrap:wrap">
        <button type="button" class="btn" id="clearF">${esc(t("clearSearch"))}</button><a class="btn ${other}" href="#report-${other}">${esc(t(other === "found" ? "iFound" : "iLost"))}</a></div></div>`
      : emptyHtml(t(kind === "lost" ? "emptyLost" : "emptyFound"), `#report-${kind}`, t(kind === "lost" ? "iLost" : "iFound"), kind));
    const cf = document.getElementById("clearF");
    if (cf) cf.onclick = () => { ["fText", "fSpecies", "fCity"].forEach(id => { document.getElementById(id).value = ""; }); draw(); document.getElementById("fText").focus(); };
    const box = document.getElementById("mapBox");
    box.hidden = mode !== "map";
    if (mode === "map") drawMap(box, rows);
  };
  const setOn = () => [["vList", "list"], ["vMap", "map"]].forEach(([id, m]) => { const b = document.getElementById(id); b.classList.toggle("on", mode === m); b.setAttribute("aria-pressed", String(mode === m)); });
  ["fSpecies", "fCity", "fText"].forEach(id => document.getElementById(id).addEventListener("input", draw));
  document.getElementById("vList").onclick = () => { mode = "list"; setOn(); draw(); };
  document.getElementById("vMap").onclick = () => { mode = "map"; setOn(); draw(); };
  if (!window.L) document.querySelector(".seg").hidden = true;
  draw();
}

function drawMap(box, rows) {
  if (!window.L) { box.hidden = true; return; }
  killMap();
  // v1.30: pins are public, so they are drawn as an area of about 150 m around a point rounded to ~100 m, never as an exact spot.
  const withPin = rows.filter(c => typeof c.lat === "number" && typeof c.lng === "number").map(c => ({ ...c, lat: roundPin(c.lat), lng: roundPin(c.lng) }));
  const center = withPin[0] ? [withPin[0].lat, withPin[0].lng] : [countryById(getCountry()).lat, countryById(getCountry()).lng];
  activeMap = L.map(box).setView(center, 11);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(activeMap);
  const pts = [];
  withPin.forEach(c => {
    const col = c.kind === "lost" ? "#B4232A" : "#1F6F4A";
    L.circle([c.lat, c.lng], { radius: 150, color: col, weight: 1, fillOpacity: .15, interactive: false, className: "pin-area" }).addTo(activeMap);
    const m = L.circleMarker([c.lat, c.lng], { radius: 9, color: col, fillOpacity: .7 }).addTo(activeMap);
    const div = document.createElement("div");
    const a = document.createElement("a"); a.href = "#case-" + c.id; a.textContent = titleOf(c);
    const p = document.createElement("div"); p.textContent = placeLine(c) + " · " + fmtDay(c.event_date);
    div.append(a, p); m.bindPopup(div); pts.push([c.lat, c.lng]);
  });
  if (pts.length > 1) activeMap.fitBounds(pts, { padding: [30, 30], maxZoom: 14 });
}

/* ---------- report form: 4 short steps (photos → looks → where/when → contact & publish) ---------- */
const COLOUR_CHIPS = ["cCream", "cWhite", "cBlack", "cGrey", "cBrown", "cOrange", "cTabby", "cPoint", "cCalico", "cGolden"];
const EYE_CHIPS = ["eBlue", "eGreen", "eYellow", "eBrown", "eOdd"];
const SPECIES = ["cat", "dog", "bird", "other"];

function viewReport(kind) {
  const lost = kind === "lost";
  const DKEY = "lpf-draft-" + kind;
  const draft = readDraft(DKEY);
  const restored = Object.keys(draft).length > 0;
  const d = k => (draft[k] != null ? draft[k] : "");
  const chip = (name, value, label, type, checked) =>
    `<label class="chip"><input type="${type}" name="${name}" value="${esc(value)}"${checked ? " checked" : ""}><span>${esc(label)}</span></label>`;
  const opt = (v, label, sel) => `<option value="${v}"${sel ? " selected" : ""}>${esc(label)}</option>`;
  const districts = districtOpts();
  const optional = `<small class="opt">${esc(t("optional"))}</small>`;
  const colours = Array.isArray(draft.colourChips) ? draft.colourChips : [];
  const yest = new Date(Date.now() - 864e5).toISOString().slice(0, 10);

  app.innerHTML = `<div class="form-wrap">
  <div class="form-intro ${kind}">${icon(lost ? "search" : "heart")}<div><h1>${esc(t(lost ? "reportLostTitle" : "reportFoundTitle"))}</h1><p>${esc(t(lost ? "reportLostSub" : "reportFoundSub"))}</p></div></div>
  ${restored ? `<p class="notice" id="draftNote">${esc(t(lost && draft.fromPet ? "petsFromProfile" : "draftRestored"))}</p>` : ""}
  ${lost && !draft.fromPet && hasPets() ? `<a class="btn sm" id="usePet" href="#pets">${icon("paw")}${esc(t("petsUseSaved"))}</a>` : ""}
  ${!lost && readTag() ? `<p class="notice${TAG_OK.test(readTag()) ? "" : " warn"}" id="tagNote">${icon("check")}<span>${esc(TAG_OK.test(readTag()) ? t("tagOnReport").replace("{code}", readTag()) : t("tagBad"))}</span></p>` : ""}
  <ol class="progress" aria-label="${esc(t("stepOf").replace("{n}", "1").replace("{total}", "4"))}">
    ${["stepPhotos", "stepLooks", "stepWhere", "stepPublish"].map((k, i) => `<li data-p="${i + 1}"><span>${i + 1}</span>${esc(t(k))}</li>`).join("")}
  </ol>
  <form id="rf" novalidate>
   <fieldset class="step panel" data-step="1">
     <legend>${esc(t("stepPhotos"))}</legend>
     <div class="fieldset-q">${esc(t("fSpecies"))}</div>
     <div class="chips">${SPECIES.map(s => chip("species", s, speciesWord(s), "radio", (d("species") || "cat") === s)).join("")}</div>
     <label class="drop" for="photos">${icon("camera")}<b>${esc(t("addPhotos"))}</b><span>${esc(t("addPhotosHelp"))}</span>
       <input id="photos" type="file" accept="image/*" multiple></label>
     <div class="previews" id="prev"></div>
     <p class="err" data-err="1" hidden role="alert"></p>
   </fieldset>

   <fieldset class="step panel" data-step="2" hidden>
     <legend>${esc(t("stepLooks"))}</legend>
     ${lost ? `<label><span class="lbl">${esc(t("fName"))} ${optional}</span><input id="pet_name" maxlength="60" dir="auto" value="${esc(d("pet_name"))}" autocomplete="off"></label>` : ""}
     <div class="fieldset-q">${esc(t("fSex"))}</div>
     <div class="chips">${["male", "female", "unknown"].map(s => chip("sex", s, t(s), "radio", (d("sex") || "unknown") === s)).join("")}</div>
     <div class="fieldset-q">${esc(t("fAge"))}</div>
     <div class="chips">${["young", "adult", "senior", "unknown"].map(s => chip("age_group", s, t(s), "radio", (d("age_group") || "unknown") === s)).join("")}</div>
     <div class="fieldset-q">${esc(t("colourChips"))}</div>
     <div class="chips" id="colourChips" role="group" aria-describedby="colourErr">${COLOUR_CHIPS.map(k => chip("colour", t(k), t(k), "checkbox", colours.includes(t(k)))).join("")}</div>
     <p class="err" id="colourErr" hidden role="alert"></p>
     <label><span class="lbl">${esc(t("fColors"))} ${optional}</span><input id="colors" maxlength="160" dir="auto" placeholder="${esc(t("fColorsPh"))}" value="${esc(d("colors"))}"></label>
     <div class="fieldset-q">${esc(t("fEyes"))} ${optional}</div>
     <div class="chips">${EYE_CHIPS.map(k => chip("eyes", t(k), t(k), "radio", d("eyes") === t(k))).join("")}</div>
     <label><span class="lbl">${esc(t("fBreed"))} ${optional}</span><input id="breed" maxlength="80" dir="auto" list="breeds" value="${esc(d("breed"))}"><datalist id="breeds">${BREEDS.map(b => `<option value="${esc(b)}">`).join("")}</datalist></label>
     <label><span class="lbl">${esc(t("fMarks"))} ${optional}</span><input id="markings" maxlength="300" dir="auto" placeholder="${esc(t("fMarksPh"))}" value="${esc(d("markings"))}"></label>
     <p class="err" data-err="2" hidden role="alert"></p>
   </fieldset>

   <fieldset class="step panel" data-step="3" hidden>
     <legend>${esc(t("stepWhere"))}</legend>
     <div class="addr" id="addrBox">
       <label for="addrQ"><span class="lbl">${esc(t("addrLabel"))} ${optional}</span></label>
       <div class="addr-row"><input id="addrQ" type="search" enterkeyhint="search" maxlength="120" autocomplete="off" placeholder="${esc(t("addrPh"))}">
         <button class="btn sm" type="button" id="addrGo">${icon("search")}${esc(t("addrFind"))}</button></div>
       <button class="btn sm" type="button" id="useLoc">${icon("pin")}${esc(t("useLoc"))}</button>
       <p class="meta" id="addrMsg" role="status" aria-live="polite"></p>
       <ul class="addr-res" id="addrRes" hidden></ul>
       <small class="muted">${esc(t("addrHelp"))}</small>
     </div>
     <label>${esc(t("fCity"))}<select id="city">${citiesIn(getCountry()).map(c => opt(c.id, c[lang], c.id === (countryOf(d("city")) === getCountry() && d("city") ? d("city") : defaultCity()))).join("")}<option value="__country">${esc(t("countryOther"))}</option></select></label>
     <label>${esc(t("fDistrict"))}<input id="district" list="dl" maxlength="80" dir="auto" value="${esc(d("district"))}" autocomplete="off"><datalist id="dl">${districts}</datalist></label>
     <label>${esc(t(lost ? "fDateLost" : "fDateFound"))}<input id="event_date" type="date" value="${esc(d("event_date") || today())}" max="${today()}"></label>
     <div class="chips"><button type="button" class="chip-btn" data-date="${today()}">${esc(t("today"))}</button><button type="button" class="chip-btn" data-date="${yest}">${esc(t("yesterday"))}</button></div>
     <div id="pinWrap"><div class="fieldset-q">${esc(t("fPin"))} ${optional}</div><div id="pickMap" class="map small"></div>
       <small class="muted" id="pinPrivacy">${icon("shield")} ${esc(t("fPinPrivacy"))}</small>
       <button class="btn sm" type="button" id="clearPin" hidden>${esc(t("fPinClear"))}</button></div>
     <p class="err" data-err="3" hidden role="alert"></p>
   </fieldset>

   <fieldset class="step panel" data-step="4" hidden>
     <legend>${esc(t("stepPublish"))}</legend>
     <label><span class="lbl">${esc(t("fDesc"))} ${optional}</span><textarea id="description" maxlength="2000" dir="auto" placeholder="${esc(t(lost ? "fDescPhLost" : "fDescPhFound"))}">${esc(d("description"))}</textarea></label>
     ${lost ? `<label><span class="lbl">${esc(t("fReward"))} ${optional}</span><input id="reward" maxlength="60" dir="auto" value="${esc(d("reward"))}"></label>` : ""}
     <label><span class="lbl">${esc(t("fWhatsapp"))} ${optional}</span><input id="public_whatsapp" type="tel" inputmode="tel" dir="ltr" maxlength="20" placeholder="05xxxxxxxx" value="${esc(d("public_whatsapp"))}" autocomplete="tel"><small>${esc(t("fWhatsappHelp"))}</small></label>
     <label class="check" id="waOkWrap"><input type="checkbox" id="waOk"><span>${esc(t("waConsent"))}</span></label>
     <div class="review" id="review"></div>
     <label class="check"><input type="checkbox" id="consent"><span>${esc(t("fConsent"))}</span></label>
     <p class="err" data-err="4" hidden role="alert"></p>
   </fieldset>

   <div class="wizard-bar">
     <button class="btn" type="button" id="prevBtn">${esc(t("prev"))}</button>
     <span class="step-count" id="stepCount"></span>
     <button class="btn ${kind}" type="button" id="nextBtn">${esc(t("next"))}</button>
   </div>
  </form></div>`;
  document.body.classList.add("in-wizard");

  // ---- state ----
  let step = 1, pin = (draft.lat != null && draft.lng != null) ? { lat: roundPin(draft.lat), lng: roundPin(draft.lng) } : null, marker = null, files = [];
  const form = document.getElementById("rf");
  const val = id => { const el = document.getElementById(id); return el ? el.value.trim() : ""; };
  const radio = name => { const el = form.querySelector(`input[name="${name}"]:checked`); return el ? el.value : ""; };
  const checks = name => Array.from(form.querySelectorAll(`input[name="${name}"]:checked`)).map(x => x.value);
  const saveDraft = () => {
    const o = { species: radio("species"), pet_name: val("pet_name"), sex: radio("sex"), age_group: radio("age_group"), colourChips: checks("colour"),
      colors: val("colors"), eyes: radio("eyes"), breed: val("breed"), markings: val("markings"), city: val("city"), district: val("district"),
      event_date: val("event_date"), description: val("description"), reward: val("reward"), public_whatsapp: val("public_whatsapp"),
      lat: pin ? pin.lat : null, lng: pin ? pin.lng : null };
    writeDraft(DKEY, o);
  };
  form.addEventListener("input", saveDraft);
  form.addEventListener("change", saveDraft);
  // The "pick a colour" message sits right under the colour chips and goes away as soon as a colour is given.
  const clearColourErr = () => { document.getElementById("colourErr").hidden = true; document.getElementById("colourChips").classList.remove("need"); };
  document.getElementById("colourChips").addEventListener("change", clearColourErr);
  document.getElementById("colors").addEventListener("input", () => { if (val("colors")) clearColourErr(); });
  form.querySelectorAll("[data-date]").forEach(b => b.onclick = () => { document.getElementById("event_date").value = b.dataset.date; saveDraft(); });

  // ---- photos with remove buttons ----
  const drawPrev = () => {
    const prev = document.getElementById("prev"); prev.innerHTML = "";
    files.forEach((f, i) => {
      const w = document.createElement("div"); w.className = "pv";
      const img = document.createElement("img"); img.alt = ""; img.src = URL.createObjectURL(f);
      const x = document.createElement("button"); x.type = "button"; x.className = "pv-x"; x.innerHTML = icon("x"); x.setAttribute("aria-label", t("removePhoto"));
      x.onclick = () => { files.splice(i, 1); drawPrev(); };
      w.append(img, x); prev.append(w);
    });
  };
  // v1.42: "My pet is lost" on a saved pet profile brings its photos along (kept only in this browser until now).
  if (lost && draft.fromPet) needPets().then(m => { const r = m.takePetForReport(); if (r && r.files.length && !files.length) { files = r.files.slice(0, 4); drawPrev(); } }).catch(() => null);
  document.getElementById("photos").addEventListener("change", ev => {
    const add = Array.from(ev.target.files || []).filter(f => f.type.startsWith("image/"));
    files = files.concat(add).slice(0, 4); ev.target.value = ""; drawPrev();
    // v1.32 (B20261210112038): a photo was added, so the "Add at least one photo" error goes away at once.
    if (files.length) { const e1 = form.querySelector('[data-err="1"]'); if (e1) { e1.hidden = true; e1.textContent = ""; } }
  });

  // ---- address search, "use my location" and map pick (step 3) ----
  let autoDistrict = ""; // last district we filled in ourselves, so we never overwrite what the person typed
  const addrMsg = m => { document.getElementById("addrMsg").textContent = m || ""; };
  const fillFrom = (place, force) => {
    if (!place) return;
    const dEl = document.getElementById("district");
    if (place.district && (force || !dEl.value.trim() || dEl.value.trim() === autoDistrict)) { dEl.value = place.district; autoDistrict = place.district; }
    const here = citiesIn(document.getElementById("city") ? countryOf(document.getElementById("city").value) : getCountry());
    const cid = matchCity(place.cityName, here) || matchCity(place.label, here);
    const cEl = document.getElementById("city");
    if (cid && cEl.value !== cid) cEl.value = cid;
    saveDraft();
  };
  const setPin = (lat, lng, zoom) => {
    pin = { lat: roundPin(lat), lng: roundPin(lng) }; // v1.30: ~100 m, the pin is public
    if (activeMap && window.L) {
      if (marker) marker.setLatLng([pin.lat, pin.lng]); else marker = L.marker([pin.lat, pin.lng]).addTo(activeMap);
      activeMap.setView([pin.lat, pin.lng], zoom || Math.max(activeMap.getZoom(), 15));
    }
    document.getElementById("clearPin").hidden = false; saveDraft();
  };
  const reverseFill = async (lat, lng) => {
    try { fillFrom(await reversePlace(lat, lng, lang), false); } catch (e) { /* the pin is enough */ }
  };
  const runSearch = async () => {
    const q = val("addrQ"), list = document.getElementById("addrRes");
    if (q.length < 2) { addrMsg(t("addrShort")); return; }
    list.hidden = true; list.innerHTML = ""; addrMsg(t("addrSearching"));
    let res = [];
    try { res = await searchPlaces(q, lang, document.getElementById("city") ? countryOf(document.getElementById("city").value) : getCountry()); } catch (e) { addrMsg(t("addrErr")); return; }
    if (!res.length) { addrMsg(t("addrNone")); return; }
    addrMsg(t("addrPick"));
    list.innerHTML = res.map((r, i) => `<li><button type="button" class="addr-opt" data-i="${i}">${icon("pin")}<span>${esc(r.label)}</span></button></li>`).join("");
    list.hidden = false;
    list.querySelectorAll("[data-i]").forEach(b => b.onclick = () => {
      const r = res[+b.dataset.i]; list.hidden = true;
      setPin(r.lat, r.lng, 16); fillFrom(r, true); addrMsg(t("addrPicked"));
    });
  };
  document.getElementById("addrGo").onclick = runSearch;
  document.getElementById("addrQ").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); runSearch(); } });
  document.getElementById("useLoc").onclick = async () => {
    addrMsg(t("locBusy"));
    try { const p = await myLocation(); setPin(p.lat, p.lng, 16); addrMsg(t("addrPicked")); await reverseFill(p.lat, p.lng); }
    catch (e) { addrMsg(t("locDenied")); }
  };
  document.getElementById("clearPin").onclick = () => { pin = null; if (marker) { marker.remove(); marker = null; } document.getElementById("clearPin").hidden = true; addrMsg(""); saveDraft(); };

  // ---- map (step 3) ----
  const initMap = () => {
    if (activeMap || !window.L) { if (!window.L) document.getElementById("pinWrap").hidden = true; return; }
    const c0 = pin ? [pin.lat, pin.lng] : [city(val("city")).lat, city(val("city")).lng];
    activeMap = L.map(document.getElementById("pickMap")).setView(c0, pin ? 14 : 11);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(activeMap);
    if (pin) { marker = L.marker(c0).addTo(activeMap); document.getElementById("clearPin").hidden = false; }
    activeMap.on("click", e => {
      pin = { lat: roundPin(e.latlng.lat), lng: roundPin(e.latlng.lng) }; // v1.30: ~100 m, the pin is public
      if (marker) marker.setLatLng([pin.lat, pin.lng]); else marker = L.marker([pin.lat, pin.lng]).addTo(activeMap);
      document.getElementById("clearPin").hidden = false; saveDraft();
      reverseFill(pin.lat, pin.lng);
    });
    document.getElementById("city").addEventListener("change", ev => { if (!pin) { const c = city(ev.target.value); activeMap.setView([c.lat, c.lng], 11); } });
  };

  // ---- validation per step ----
  // v1.40 (B20261217112034): a phone number in a field is shown right under THAT field, named, focused and marked; the
  // message goes as soon as the field changes. A number split across fields keeps the step's own message.
  const phoneIn = keys => keys.map(k => document.getElementById(k)).find(el => el && hasPhone(el.value));
  const showPhone = (n, el) => {
    const err = form.querySelector(`[data-err="${n}"]`), box = el.closest("label") || el;
    const lb = box.querySelector(".lbl"), name = ((lb || box).childNodes[0]?.textContent || "").trim();
    if (!err._home) err._home = [err.parentNode, err.nextSibling];
    err.id = err.id || "stepErr" + n; err.textContent = t("errPhoneIn").replace("{f}", name); err.hidden = false;
    box.insertAdjacentElement("afterend", err);
    el.setAttribute("aria-invalid", "true"); el.setAttribute("aria-describedby", err.id);
    el.addEventListener("input", () => { el.removeAttribute("aria-invalid"); el.removeAttribute("aria-describedby"); err.hidden = true; }, { once: true });
    el.scrollIntoView({ block: "center", behavior: "smooth" }); el.focus({ preventScroll: true });
    return false;
  };
  const check = n => {
    const err = form.querySelector(`[data-err="${n}"]`); let msg = "";
    if (err._home) err._home[0].insertBefore(err, err._home[1]); // back to its usual place before showing another message
    if (n === 1 && !files.length) msg = t("errPhoto");
    if (n === 2) clearColourErr();
    if (n === 2 && !checks("colour").length && !val("colors")) {
      const ce = document.getElementById("colourErr"), cc = document.getElementById("colourChips");
      ce.textContent = t("errColours"); ce.hidden = false; cc.classList.add("need"); err.hidden = true;
      cc.scrollIntoView({ block: "center", behavior: "smooth" });
      return false;
    }
    if (n === 2 && !msg) { const f = phoneIn(["pet_name", "breed", "colors", "markings"]); if (f) return showPhone(2, f); }
    if (n === 3 && !val("event_date")) msg = t("errRequired") + t("fDate");
    if (n === 3 && !msg) { const f = phoneIn(["district"]); if (f) return showPhone(3, f); }
    if (n === 4 && !document.getElementById("consent").checked) msg = t("errConsent");
    if (n === 4 && !msg && val("public_whatsapp") && !document.getElementById("waOk").checked) msg = t("waConsentNeed");
    if (n === 4 && !msg) { const f = phoneIn(["description", "reward"]); if (f) return showPhone(4, f); }
    if (n === 4 && !msg && rowHasPhone(Object.fromEntries(["pet_name", "breed", "colors", "eye_color", "markings", "district", "description", "reward"].map(k => [k, val(k)])))) msg = t("errPhoneText"); // also catches a number split across fields
    err.textContent = msg; err.hidden = !msg;
    if (msg) err.scrollIntoView({ block: "center", behavior: "smooth" });
    return !msg;
  };

  const colourText = () => [checks("colour").join(lang === "ar" ? "، " : ", "), val("colors")].filter(Boolean).join(lang === "ar" ? "؛ " : "; ");
  const drawReview = () => {
    const src = files[0] ? URL.createObjectURL(files[0]) : null;
    const title = val("pet_name") || val("breed") || speciesWord(radio("species"));
    const place = [val("district"), cityLabel(val("city"))].filter(Boolean).join(lang === "ar" ? "، " : ", ");
    document.getElementById("review").innerHTML = `<div class="fieldset-q">${esc(t("reviewTitle"))}</div>
      <div class="match">${src ? `<div class="thumb"><img src="${esc(src)}" alt=""></div>` : `<div class="thumb"></div>`}
      <div class="stack" style="gap:4px"><div><span class="pill ${kind}">${esc(t(kind))}</span></div><b>${esc(title)}</b>
      <div class="meta">${esc(place)} · <bdi>${esc(fmtDay(val("event_date")))}</bdi></div><div class="meta">${esc(colourText())}${radio("eyes") ? " · " + esc(radio("eyes")) : ""}</div></div></div>`;
  };

  const show = n => {
    step = n;
    form.querySelectorAll(".step").forEach(s => { s.hidden = +s.dataset.step !== n; });
    document.querySelectorAll(".progress li").forEach(li => { const p = +li.dataset.p; li.classList.toggle("on", p === n); li.classList.toggle("done", p < n); });
    document.getElementById("stepCount").textContent = t("stepOf").replace("{n}", n).replace("{total}", "4");
    document.getElementById("prevBtn").style.visibility = n === 1 ? "hidden" : "visible";
    document.getElementById("nextBtn").textContent = n === 4 ? t("submit") : t("next");
    if (n === 3) initMap();
    if (n === 4) drawReview();
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  document.getElementById("prevBtn").onclick = () => show(Math.max(1, step - 1));
  document.getElementById("nextBtn").onclick = async () => {
    if (!check(step)) return;
    if (step < 4) { show(step + 1); return; }
    const btn = document.getElementById("nextBtn"); btn.disabled = true; btn.textContent = t("saving");
    const photos = [];
    try {
      const prof = store.demo ? null : await store.getProfile().catch(() => null);
      if (!(prof && prof.is_admin) && (await store.postsToday()) >= LIMITS.posts) { const e = new Error("rate_limit: posts"); e.code = "limit"; throw e; }
      for (const f of files) photos.push(await store.uploadPhoto(await shrink(f, 1280, 0.8)));
      const row = {
        kind, species: radio("species") || "cat", pet_name: val("pet_name") || null, breed: val("breed") || null,
        sex: radio("sex") || "unknown", age_group: radio("age_group") || "unknown",
        colors: colourText(), eye_color: radio("eyes") || null, markings: val("markings") || null, description: val("description") || null,
        city: val("city"), district: val("district") || null, lat: pin ? pin.lat : null, lng: pin ? pin.lng : null,
        event_date: val("event_date"), photos, public_whatsapp: val("public_whatsapp").replace(/[^\d+]/g, "") || null, reward: val("reward") || null
      };
      if (!lost && TAG_OK.test(readTag())) row.tag_hash = await (await needPets()).tagHash(readTag()); // v1.44: only the hash leaves the browser
      const id = await store.createCase(row);
      try { if (!lost) sessionStorage.removeItem("lpf-tag"); } catch (e) { /* optional */ }
      // v1.36 (B20261128184948): the consent rows are written by the database in the same step as the post (schema.sql
      // section 28), so a post can never exist without them; the page no longer writes them itself.
      try { localStorage.removeItem(DKEY); } catch (e) { /* optional */ }
      const saved = await store.getCase(id).catch(() => null);
      toast(saved && saved.held_for ? t("heldToast") : t("saved"));
      location.hash = "#case-" + id;
    } catch (e) {
      if (needLogin(e, "#report-" + kind)) return;
      console.error(e);
      if (photos.length) store.removePhotos(photos);
      const err = form.querySelector('[data-err="4"]'); err.textContent = errMsg(e); err.hidden = false;
      btn.disabled = false; btn.textContent = t("submit");
    }
  };
  show(1);
}

const BREEDS = ["Persian / شيرازي", "Himalayan / هملايا", "Scottish Fold / سكوتش فولد", "British Shorthair / بريتش", "Siamese / سيامي", "Ragdoll / راغدول",
  "Maine Coon / ماين كون", "Mixed / مختلط", "Husky / هاسكي", "German Shepherd / جيرمن شيبرد", "Golden Retriever / جولدن", "Pomeranian / بومرينيان", "Shih Tzu / شيتزو"];

// Checklist shown to the owner of an open post: the first things to do.
function todoPanel(c) {
  const items = (t(c.kind === "lost" ? "todoLost" : "todoFound") || "").split("|").filter(Boolean);
  const list = k => (t(k) || "").split("|").filter(Boolean).map(x => `<li>${esc(x)}</li>`).join("");
  // v1.43 (B20261227215401): where to look first, by species, and what to do in hot weather (lost posts only).
  const sp = ["cat", "dog", "bird"].includes(c.species) ? c.species : "other";
  const guide = c.kind === "lost" ? `<div class="search-guide" id="searchGuide"><h4>${icon("search")}${esc(t("guideTitle"))}</h4><ul>${list("guide_" + sp)}</ul>
    <h4>${icon("sparkle")}${esc(t("guideHeatTitle"))}</h4><ul>${list("guideHeat")}</ul></div>` : "";
  // v1.43 (B20261227215402): scam shield.
  return `<div class="panel todo"><h3>${icon("check")}${esc(t("todoTitle"))}</h3><ol>${items.map(x => `<li>${esc(x)}</li>`).join("")}</ol>${guide}
    <p class="notice warn" id="scamShield">${icon("shield")}<span>${esc(t("scamShield"))}</span></p></div>`;
}

/* ---------- case page ---------- */
// The text shared on WhatsApp and other apps for a post (post page and My posts).
function shareTextOf(c) { const v = shown(c); return `${t(c.kind)}: ${titleOf(v)} – ${placeLine(v)} – ${caseLink(c.id)}`; }

async function viewCase(id) {
  const c = await store.getCase(id);
  if (!c) { app.innerHTML = emptyHtml(t("notFound"), "#home", t("back")); return; }
  if (store.uid && c.owner_id === store.uid) await loadExtra(lang); // v1.44: the owner's guide and "seen here again" steps
  const v = shown(c); // what is shown on screen (Arabic wording of the example posts); matching uses c
  const mine = !!store.uid && c.owner_id === store.uid;
  const photos = (c.photos || []).map(safeImg).filter(Boolean);
  const fact = (k, val) => val ? `<dt>${esc(t(k))}</dt><dd dir="auto">${esc(val)}</dd>` : "";
  const waDigits = c.status === "open" ? (c.public_whatsapp || "").replace(/[^\d]/g, "").replace(/^00/, "").replace(/^0/, dialOf(c.city)) : ""; // B20261125211823
  const link = caseLink(c.id);
  const shareText = shareTextOf(c);
  const sub = `${c.kind === "lost" ? t("lostIn") : t("foundIn")} ${placeLine(v)} · ${ago(c.event_date)}`;
  const canSight = c.kind === "lost" && c.status === "open" && !c.held_for && !c.example && !mine;
  // v1.44 (B20261227215404, owner condition 28 Dec): a place the owner took from a sighting is always marked as not checked.
  const seenAgain = c.seen_again_area ? `<p class="seen-again" id="seenAgain">${icon("pin")}<span><b>${esc(t("seenAgain").replace("{area}", swapWord(c.seen_again_area)).replace("{date}", fmtDay(c.seen_again_at)))}</b> · ${esc(t("seenAgainUnverified"))}</span>${mine ? ` <button type="button" class="btn sm" id="seenAgainUndo">${esc(t("seenAgainUndo"))}</button>` : ""}</p>` : "";

  app.innerHTML = `
  <a class="crumb" href="#browse-${c.kind}">${icon("arrow", "ic flip-back")} ${esc(t(c.kind === "lost" ? "navLost" : "navFound"))}</a>
  <div class="case-grid">
    <div class="gallery">
      <div class="flyer-photo">${bandHtml(v)}<div class="main" id="mainPhoto">${photos[0] ? `<img src="${esc(photos[0])}" alt="${esc(titleOf(v))}">` : `<div class="ph">${icon("paw")}<span>${esc(speciesWord(c.species))}</span></div>`}</div></div>
      ${photos.length > 1 ? `<div class="thumbs">${photos.map((p, i) => `<button type="button" data-i="${i}" class="${i === 0 ? "on" : ""}" aria-label="${esc(t("photo"))} ${i + 1}"><img src="${esc(p)}" alt=""></button>`).join("")}</div>` : ""}
    </div>
    <div class="stack">
      <div class="case-head"><div class="row">${pills(c)}</div><h1><bdi>${esc(titleOf(v))}</bdi></h1><p class="muted" style="margin:0">${esc(sub)}</p>${seenAgain}</div>
      ${mine && c.held_for && c.status !== "hidden" ? `<p class="notice" id="heldNote" role="note">${icon("shield")}<span>${esc(t("heldNote").replace("{r}", t("heldReason_" + c.held_for)))}</span></p>` : ""}
      ${v.reward ? `<p class="notice">${icon("sparkle")}<span><b>${esc(t("reward"))}:</b> <bdi>${esc(v.reward)}</bdi></span></p>` : ""}
      <div class="action-row">
        <a class="btn" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(shareText)}">${icon("whatsapp")}${esc(t("shareWhatsapp"))}</a>
        <button class="btn" id="copyBtn" type="button">${icon("link")}${esc(t("copyLink"))}</button>
        <a class="btn" id="posterBtn" href="#poster-${esc(c.id)}">${icon("poster")}${esc(t("poster"))}</a>
      </div>
      <div class="share-more" aria-label="${esc(t("shareOn"))}">
        <span class="muted">${esc(t("shareOn"))}</span>
        <button class="btn sm" id="nativeShare" type="button" hidden>${icon("share")}${esc(t("shareNative"))}</button>
        <a class="btn sm" target="_blank" rel="noopener" id="shTelegram" href="https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(shareText.replace(" – " + link, ""))}">Telegram</a>
        <a class="btn sm" target="_blank" rel="noopener" id="shX" href="https://x.com/intent/post?text=${encodeURIComponent(shareText.replace(" – " + link, ""))}&url=${encodeURIComponent(link)}">X</a>
        <a class="btn sm" target="_blank" rel="noopener" id="shFacebook" href="https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}">Facebook</a>
      </div>
      <button type="button" class="match-banner" id="matchBanner" hidden></button>
      ${mine && c.status === "open" ? todoPanel(c) : ""}
      <dl class="facts">
        ${fact("fSpecies", speciesWord(c.species))}${fact("fBreed", v.breed)}${fact("fSex", c.sex !== "unknown" ? t(c.sex) : "")}
        ${fact("fAge", c.age_group !== "unknown" ? t(c.age_group) : "")}${fact("fColors", v.colors)}${fact("fEyes", v.eye_color)}
        ${fact("fMarks", v.markings)}${fact("area", placeLine(v))}${fact("date", fmtDay(c.event_date))}
      </dl>
      ${v.description ? `<div class="panel"><h3>${esc(t("fDesc"))}</h3><p dir="auto" style="margin:0;white-space:pre-wrap">${esc(v.description)}</p></div>` : ""}
      ${mine && c.kind === "lost" ? `<div class="panel stack" id="ownerSights"><h3>${icon("pin")} ${esc(t("sightingsTitle"))}</h3><div class="list" id="sightList"></div></div>` : ""}
      ${canSight ? sightPanel(c) : ""}
      ${c.status === "reunited" && !c.held_for && !c.example ? `<div id="storyBox" hidden></div>` : ""}
      ${mine && cfg.boostTest === true && c.status === "open" && !c.held_for && !c.example ? `<div id="boostBox"></div>` : ""}
      ${mine ? ownerPanel(c) : (c.example ? "" : contactPanel(c, waDigits))}
      <p class="notice">${icon("shield")}<span>${esc(t("safety"))}</span></p>
    </div>
  </div>
  <div class="section-head"><div><h2>${esc(t("matchesTitle"))}</h2><p>${esc(t("matchesHelp"))}</p></div>${mine ? `<label class="check" style="padding:8px 12px"><input type="checkbox" id="showHidden"> <span>${esc(t("showHidden"))}</span></label>` : ""}</div>
  <div class="ai-box"><div class="ai-head">${icon("sparkle")}<div><b>${esc(t("aiTitle"))}</b><p>${esc(t(c.kind === "lost" ? "aiIntroLost" : "aiIntroFound"))}</p></div></div>
    <p class="ai-checked" id="aiChecked" hidden><span id="aiCheckedText"></span> <button type="button" class="ai-how" id="aiCheckedHow">${icon("help")}<span>${esc(t("aiHowLink"))}</span></button></p>
    <p class="ai-status" id="aiStatus" role="status" aria-live="polite"></p></div>
  <div id="matches" class="list"><p class="muted">${esc(t("loading"))}</p></div>
  ${c.status === "open" ? otherSitesPanel(c) : ""}`;

  app.querySelectorAll(".thumbs button").forEach(b => b.addEventListener("click", () => {
    const p = photos[+b.dataset.i]; const img = document.querySelector("#mainPhoto img"); if (img && p) img.src = p;
    app.querySelectorAll(".thumbs button").forEach(x => x.classList.toggle("on", x === b));
  }));
  const ns = document.getElementById("nativeShare");
  if (navigator.share) { ns.hidden = false; ns.onclick = async () => { try { await navigator.share({ title: titleOf(c), text: shareText.replace(" – " + link, ""), url: link }); } catch (e) { /* cancelled */ } }; }
  document.getElementById("copyBtn").onclick = async () => {
    try { await navigator.clipboard.writeText(link); toast(t("copied")); } catch (e) { toast(link); }
  };
  if (mine) wireOwner(c); else if (!c.example) wireContact(c);
  if (mine && c.kind === "lost") drawOwnerSightings(c);
  const undo = document.getElementById("seenAgainUndo");
  if (undo) undo.onclick = async () => { try { await store.clearSeenAgain(c.id); toast(t("seenAgainUndone")); await route(); } catch (e) { console.error(e); toast(t("errSave")); } };
  if (canSight) wireSighting(c);
  const bb = document.getElementById("boostBox");
  if (bb) needBoost().then(m => m.mountBoost(bb, c, { store, lang, esc, icon, needLogin })).catch(() => { /* optional */ });
  if (c.status === "reunited" && !c.held_for && !c.example) await drawStory(c, mine);
  await drawMatches(c, mine);
}

/* ---------- "I saw this pet" sightings on lost posts (B005) ---------- */
const fmtWhen = iso => { try { return new Intl.DateTimeFormat(lang === "ar" ? "ar-SA-u-nu-latn" : "en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(iso)); } catch (e) { return String(iso).slice(0, 16).replace("T", " "); } };
function sightingHtml(x, actions, warn) {
  const pills = warn ? msgWarns([x.area, x.note].filter(Boolean).join(" ")) : "";
  return `<div class="msg sighting" data-sid="${esc(x.id)}"><div class="who">${icon("clock")} ${esc(t("sightSeen"))} <bdi>${esc(fmtWhen(x.seen_at))}</bdi>${pills ? " " + pills : ""}</div>
    <p style="margin:.2em 0"><b>${icon("pin")} <bdi>${esc(x.area)}</bdi></b></p>
    ${x.note ? `<p dir="auto" style="margin:.2em 0;white-space:pre-wrap">${esc(x.note)}</p>` : ""}
    ${x.lat != null && x.lng != null ? `<p class="meta">${esc(t("sightMapPoint"))}: <bdi>${(+x.lat).toFixed(4)}, ${(+x.lng).toFixed(4)}</bdi></p>` : ""}
    <p class="meta sight-unverified">${icon("shield")} ${esc(t("sightUnverified"))}</p>
    ${actions ? `<div class="row">${actions}</div>` : ""}</div>`;
}
function sightPanel(c) {
  const local = new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
  const districts = districtOpts();
  return `<div class="panel stack" id="sightPanel"><h3>${icon("pin")} ${esc(t("sightTitle"))}</h3><p class="muted" style="margin:0">${esc(t("sightIntro"))}</p>
    <div><button class="btn found" id="sightOpen" type="button">${icon("pin")}${esc(t("sightBtn"))}</button></div>
    <form class="stack" id="sightForm" novalidate hidden>
      <label><span class="lbl">${esc(t("sightArea"))}</span><input id="s_area" maxlength="120" dir="auto" list="sdl" autocomplete="off" value="${esc(shown(c).district || "")}"><datalist id="sdl">${districts}</datalist></label>
      <label><span class="lbl">${esc(t("sightWhen"))}</span><input id="s_when" type="datetime-local" value="${local}" max="${local}"></label>
      <label><span class="lbl">${esc(t("sightNote"))} <small class="opt">${esc(t("optional"))}</small></span><textarea id="s_note" maxlength="500" dir="auto" rows="3" placeholder="${esc(t("sightNotePh"))}"></textarea></label>
      <div id="sightMapWrap"><div class="fieldset-q">${esc(t("sightPin"))} <small class="opt">${esc(t("optional"))}</small></div><div id="sightMap" class="map small"></div>
        <button class="btn sm" type="button" id="sightClearPin" hidden>${esc(t("fPinClear"))}</button></div>
      <p class="help" id="sightPrivacy">${icon("shield")} ${esc(t("sightPrivacy"))} ${esc(t("sightShown"))}</p>
      <p class="err" id="sightErr" role="alert" hidden></p>
      <div><button class="btn primary" type="submit" id="sightSend">${esc(t("sightSend"))}</button></div>
    </form>
    <div class="stack" id="mySights"></div></div>`;
}
async function drawMySightings(c) {
  const box = document.getElementById("mySights"); if (!box || !store.uid) return;
  const mineS = (await store.listSightings(c.id).catch(() => [])).filter(x => x.reporter_id === store.uid);
  box.innerHTML = mineS.length ? `<h4 style="margin:0">${esc(t("sightMine"))}</h4><div class="list">${mineS.map(x => sightingHtml(x,
    `<button class="btn sm" type="button" data-delsight="${esc(x.id)}">${esc(t("sightDelete"))}</button>`)).join("")}</div>` : "";
  box.querySelectorAll("[data-delsight]").forEach(b => b.onclick = async () => {
    try { await store.deleteSighting(b.dataset.delsight); toast(t("sightDeleted")); drawMySightings(c); } catch (e) { console.error(e); toast(t("errSave")); }
  });
}
function wireSighting(c) {
  let pin = null, marker = null;
  const form = document.getElementById("sightForm"), err = document.getElementById("sightErr");
  document.getElementById("sightOpen").onclick = async () => {
    if (!(await requireAccount("#case-" + c.id))) return;
    form.hidden = false; document.getElementById("sightOpen").hidden = true; document.getElementById("s_area").focus();
    if (!window.L) { document.getElementById("sightMapWrap").hidden = true; return; }
    killMap();
    const c0 = c.lat != null && c.lng != null ? [c.lat, c.lng] : [city(c.city).lat, city(c.city).lng];
    activeMap = L.map(document.getElementById("sightMap")).setView(c0, 13);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "&copy; OpenStreetMap contributors" }).addTo(activeMap);
    activeMap.on("click", e => {
      pin = { lat: +e.latlng.lat.toFixed(5), lng: +e.latlng.lng.toFixed(5) };
      if (marker) marker.setLatLng(e.latlng); else marker = L.marker(e.latlng).addTo(activeMap);
      document.getElementById("sightClearPin").hidden = false;
    });
  };
  document.getElementById("sightClearPin").onclick = () => { pin = null; if (marker) { marker.remove(); marker = null; } document.getElementById("sightClearPin").hidden = true; };
  form.onsubmit = async ev => {
    ev.preventDefault();
    const area = document.getElementById("s_area").value.trim(), note = document.getElementById("s_note").value.trim();
    const when = Date.parse(document.getElementById("s_when").value);
    const say = m => { err.textContent = m; err.hidden = !m; };
    if (!area) return say(t("errSightArea"));
    if (isNaN(when) || when > Date.now() + 36e5 || when < Date.now() - 365 * 864e5) return say(t("errSightTime"));
    if (hasPhone(area) || hasPhone(note) || hasPhone([edgeDigits(area), edgeDigits(note)].filter(Boolean).join(" "))) return say(t("errPhoneText"));
    say("");
    const btn = document.getElementById("sightSend"); btn.disabled = true;
    try {
      await store.addSighting(c.id, { area, note: note || null, seen_at: new Date(when).toISOString(), lat: pin ? pin.lat : null, lng: pin ? pin.lng : null });
      document.getElementById("s_note").value = ""; toast(t("sightSent")); await drawMySightings(c);
    } catch (e) {
      if (!needLogin(e, "#case-" + c.id)) { console.error(e); say(/bad_time/.test(String(e && e.message)) ? t("errSightTime") : errMsg(e)); }
    } finally { btn.disabled = false; }
  };
  drawMySightings(c);
}
async function drawOwnerSightings(c) {
  const box = document.getElementById("sightList"); if (!box) return;
  const list = (await store.listSightings(c.id).catch(() => [])).filter(x => !x.hidden && x.reporter_id !== store.uid);
  // v1.40 (B20261216093808): the same warning pills as the inbox, the safety line, and Report next to Hide (moderators see it).
  const canUse = c.status === "open" && !c.example;
  box.innerHTML = list.length ? `<p class="notice" id="sightSafety">${icon("shield")} ${esc(t("msgSafety"))}</p>` + list.map(x => sightingHtml(x, `${canUse ? `<button class="btn sm" type="button" data-usesight="${esc(x.id)}">${icon("pin")}${esc(t("seenAgainUse"))}</button>` : ""}<button class="btn sm" type="button" data-hidesight="${esc(x.id)}">${esc(t("sightHide"))}</button>
      <details class="msg-report"><summary>${esc(t("reportItem"))}</summary><div class="stack"><textarea data-srtext="${esc(x.id)}" maxlength="300" placeholder="${esc(t("reportItemPh"))}" aria-label="${esc(t("reportItemPh"))}"></textarea>
      <button class="btn sm" type="button" data-sreport="${esc(x.id)}">${esc(t("reportItem"))}</button></div></details>`, true)).join("")
    : `<p class="muted" style="margin:0" id="sightNone">${esc(t("sightingsNone"))}</p>`;
  box.querySelectorAll("[data-hidesight]").forEach(b => b.onclick = async () => {
    try { await store.hideSighting(b.dataset.hidesight); toast(t("sightHidden")); drawOwnerSightings(c); } catch (e) { console.error(e); toast(t("errSave")); }
  });
  // v1.44: "Use as last seen" asks first, with the owner's disclaimer, then shows the place on the post (Undo on the post).
  box.querySelectorAll("[data-usesight]").forEach(b => b.onclick = () => {
    const id = b.dataset.usesight, row = b.closest(".row");
    row.insertAdjacentHTML("afterend", `<div class="seen-confirm notice warn" role="group" aria-label="${esc(t("seenAgainUse"))}" data-confirm="${esc(id)}"><p style="margin:0">${icon("shield")} ${esc(t("seenAgainConfirm"))}</p>
      <div class="row"><button class="btn sm primary" type="button" data-useyes>${esc(t("seenAgainYes"))}</button><button class="btn sm" type="button" data-useno>${esc(t("petsCancel"))}</button></div></div>`);
    b.disabled = true;
    const box2 = row.nextElementSibling;
    box2.querySelector("[data-useno]").onclick = () => { box2.remove(); b.disabled = false; };
    box2.querySelector("[data-useyes]").onclick = async () => {
      try { await store.useSighting(id); toast(t("seenAgainDone")); await route(); }
      catch (e) { console.error(e); toast(/not_allowed/.test(String(e && e.message)) ? t("seenAgainOld") : t("errSave")); box2.remove(); b.disabled = false; }
    };
  });
  box.querySelectorAll("[data-sreport]").forEach(b => b.onclick = async () => {
    const ta = box.querySelector(`[data-srtext="${CSS.escape(b.dataset.sreport)}"]`);
    try { await store.reportItem("sighting", b.dataset.sreport, (ta && ta.value.trim()) || "unspecified"); if (ta) ta.value = ""; b.closest("details").open = false; toast(t("reported")); }
    catch (e) { console.error(e); toast(errKind(e) === "limit" ? errMsg(e) : t("errSave")); }
  });
}

// Ready-made searches on other sites where people in the post's country post lost and found pets (v1.24: Saudi Arabia, UAE, Pakistan).
// Each link only opens that site's own search page in a new tab; nothing from the post is sent anywhere.
const SP_WORDS = {
  cat: { lostAr: "قطة مفقودة", foundAr: "قطة معثور عليها", en: "cat" },
  dog: { lostAr: "كلب مفقود", foundAr: "كلب معثور عليه", en: "dog" },
  bird: { lostAr: "طائر مفقود", foundAr: "طائر معثور عليه", en: "bird" },
  other: { lostAr: "حيوان أليف مفقود", foundAr: "حيوان أليف معثور عليه", en: "pet" },
};
function otherSiteLinks(c) {
  const w = SP_WORDS[c.species] || SP_WORDS.other;
  const want = c.kind === "lost" ? "found" : "lost"; // a lost pet is looked for among found posts, and the other way round
  const country = countryById(countryOf(c.city));
  const cc = CITIES.find(x => x.id === c.city && x.id !== country.other);
  const arQ = [want === "found" ? w.foundAr : w.lostAr, cc ? cc.ar : ""].filter(Boolean).join(" ");
  const enQ = [want, w.en, cc ? cc.en : country.en].join(" ");
  const tag = (want === "found" ? w.foundAr : w.lostAr).replace(/\s+/g, "_");
  const e = encodeURIComponent;
  // Pakistan: people post in English or Urdu, so the English words lead there.
  const q = country.id === "pk" ? enQ : arQ;
  const local = {
    sa: [{ id: "haraj", name: t("siteHaraj"), href: `https://haraj.com.sa/search/${e(arQ)}` },
         { id: "expatriates", name: "Expatriates.com", href: `https://www.google.com/search?q=${e("site:expatriates.com " + enQ)}&tbs=qdr:m` }],
    ae: [{ id: "dubizzle", name: "Dubizzle", href: `https://www.google.com/search?q=${e("site:dubizzle.com " + enQ)}&tbs=qdr:m` }],
    pk: [{ id: "olx", name: "OLX Pakistan", href: `https://www.google.com/search?q=${e("site:olx.com.pk " + enQ)}&tbs=qdr:m` }]
  }[country.id] || [];
  return [
    ...local.slice(0, 1),
    { id: "instagram", name: "Instagram", href: `https://www.instagram.com/explore/tags/${e(country.id === "pk" ? (want + w.en + (cc ? cc.en : "")).toLowerCase().replace(/[^a-z]/g, "") : tag)}/` },
    { id: "x", name: "X", href: `https://x.com/search?q=${e(country.id === "pk" ? enQ : `(${arQ}) OR (${enQ})`)}&f=live` },
    { id: "facebook", name: "Facebook", href: `https://www.facebook.com/search/posts/?q=${e(q)}` },
    { id: "tiktok", name: "TikTok", href: `https://www.tiktok.com/search?q=${e(q)}` },
    ...local.slice(1),
    { id: "google", name: "Google", href: `https://www.google.com/search?q=${e(country.id === "pk" ? enQ : `${arQ} OR ${enQ}`)}&tbs=qdr:m` },
  ];
}
function otherSitesPanel(c) {
  return `<div class="panel stack other-sites" id="otherSites"><h3>${icon("search")} ${esc(t("otherSitesTitle"))}</h3>
    <p class="muted" style="margin:0">${esc(t(c.kind === "lost" ? "otherSitesLost" : "otherSitesFound"))}</p>
    <div class="row">${otherSiteLinks(c).map(l => `<a class="btn sm" target="_blank" rel="noopener noreferrer" data-site="${l.id}" href="${esc(l.href)}">${esc(l.name)}</a>`).join("")}</div>
    <small class="muted">${esc(t("otherSitesNote"))}</small></div>`;
}

// v1.25 reunion stories (B008): opt-in, with its own consent; public only while the post is reunited (schema.sql section 23).
function storyCardHtml(s) {
  const c = shown(s.case), photo = s.show_photo ? safeImg((c.photos || [])[0]) : null;
  return `<article class="story-card" data-story="${esc(c.id)}">${photo ? `<img src="${esc(photo)}" alt="${esc(titleOf(c))}" loading="lazy">` : `<div class="ph">${icon("heart")}</div>`}
    <div class="story-body"><h3><bdi>${esc(titleOf(c))}</bdi></h3><p class="meta">${icon("pin")}<span>${esc(placeLine(c))}</span></p>
    <blockquote dir="auto">${esc(s.story)}</blockquote><a class="link-arrow" href="#case-${esc(c.id)}">${esc(t("storyRead"))} ${icon("arrow", "ic flip")}</a></div></article>`;
}
async function drawStory(c, mine) {
  const box = document.getElementById("storyBox"); if (!box) return;
  const s = await store.getStory(c.id).catch(() => null);
  const admin = !mine && !!store.uid && !!((await store.getProfile().catch(() => null)) || {}).is_admin;
  if (s) {
    box.hidden = false;
    box.innerHTML = `<div class="panel stack story-panel" id="storyPanel"><h3>${icon("heart")} ${esc(t("storyOnPost"))}</h3>
      <blockquote dir="auto" id="storyText">${esc(s.story)}</blockquote>
      ${mine ? `<p class="small muted" id="storyMine">${esc(t("storyMine"))}</p><div class="row"><button class="btn sm" type="button" id="storyDel">${esc(t("storyRemove"))}</button></div>`
        : admin ? `<div class="row"><button class="btn sm" type="button" id="storyDel">${esc(t("storyModRemove"))}</button></div>` : ""}</div>`;
    const del = document.getElementById("storyDel");
    if (del) del.onclick = async () => { try { await store.removeStory(c.id); toast(t("storyRemoved")); drawStory(c, mine); } catch (e) { console.error(e); toast(t("errSave")); } };
    return;
  }
  if (!mine) { box.hidden = true; box.innerHTML = ""; return; }
  box.hidden = false;
  box.innerHTML = `<form class="panel stack story-panel" id="storyForm" novalidate><h3>${icon("heart")} ${esc(t("storyShare"))}</h3>
    <p class="muted" style="margin:0" id="storyHelp">${esc(t("storyHelp"))}</p>
    <label><span class="lbl">${esc(t("storyLabel"))}</span><textarea id="storyBody" maxlength="400" dir="auto" aria-describedby="storyHelp storyErr"></textarea></label>
    ${(c.photos || []).length ? `<label class="check"><input type="checkbox" id="storyPhoto"> <span>${esc(t("storyPhoto"))}</span></label>` : ""}
    <label class="check"><input type="checkbox" id="storyOk"> <span id="storyConsentText">${esc(t("storyConsent"))}</span></label>
    <p class="err" id="storyErr" role="alert" hidden></p>
    <div class="row"><button class="btn sm primary" type="submit" id="storySend">${esc(t("storySend"))}</button></div></form>`;
  document.getElementById("storyForm").onsubmit = async ev => {
    ev.preventDefault();
    const err = document.getElementById("storyErr"), text = document.getElementById("storyBody").value.trim();
    const ph = document.getElementById("storyPhoto");
    const say = m => { err.textContent = m; err.hidden = !m; };
    say("");
    if (text.length < 10 || text.length > 400) { say(t("storyErrShort")); return; }
    if (!document.getElementById("storyOk").checked) { say(t("storyErrConsent")); return; }
    try { await store.addStory(c.id, { story: text, show_photo: !!(ph && ph.checked), consent: true }); toast(t("storyPublished")); drawStory(c, mine); }
    catch (e) {
      const m = String((e && (e.message || e.details)) || "");
      if (needLogin(e, "#case-" + c.id)) return;
      say(/story_screened/.test(m) ? t("storyErrScreen") : /story_exists|duplicate key/.test(m) ? t("storyErrExists") : /story_length/.test(m) ? t("storyErrShort") : errMsg(e));
    }
  };
}

function ownerPanel(c) {
  return `<div class="panel stack"><h3>${esc(t("ownerTools"))}</h3><div class="row">
    ${c.status === "open" ? `<button class="btn sm primary" data-status="reunited" type="button">${esc(t("markReunited"))}</button>
      <button class="btn sm" data-status="closed" type="button">${esc(t("closePost"))}</button>`
      : c.status === "hidden" ? `<p class="muted" id="hiddenNote" role="note">${esc(t("hiddenByMod"))}</p>`
      : `<button class="btn sm" data-status="open" type="button">${esc(t("reopen"))}</button>`}
    <a class="btn sm" href="#edit-${esc(c.id)}">${esc(t("editPost"))}</a>
    <button class="btn sm" id="delBtn" type="button">${esc(t("deletePost"))}</button></div></div>`;
}
function wireOwner(c) {
  app.querySelectorAll("[data-status]").forEach(b => b.onclick = async () => {
    await store.updateCase(c.id, { status: b.dataset.status }); route();
  });
  const del = document.getElementById("delBtn");
  del.onclick = async () => {
    if (!del.dataset.armed) { del.dataset.armed = "1"; del.textContent = t("confirmDelete"); return; }
    await store.deleteCase(c.id); location.hash = "#mine";
  };
}
function contactPanel(c, waDigits) {
  return `<div class="panel stack"><h3>${esc(t("contactTitle"))}</h3>
    <textarea id="msgBody" maxlength="1000" placeholder="${esc(t("msgPh"))}"></textarea>
    <div class="row"><button class="btn sm primary" id="msgBtn" type="button">${esc(t("sendMsg"))}</button>
    ${waDigits ? `<a class="btn sm" target="_blank" rel="noopener" href="https://wa.me/${esc(waDigits)}">${esc(t("whatsappDirect"))}</a>` : ""}</div>
    <details><summary>${esc(t("report"))}</summary><div class="stack"><p class="small muted report-time" id="reportTime">${esc(t("reportTime"))}</p><textarea id="flagBody" maxlength="300" placeholder="${esc(t("reportPh"))}" aria-label="${esc(t("reportPh"))}"></textarea>
    <button class="btn sm" id="flagBtn" type="button">${esc(t("report"))}</button></div></details></div>`;
}
function wireContact(c) {
  document.getElementById("msgBtn").onclick = async () => {
    const body = document.getElementById("msgBody").value.trim(); if (!body) return;
    try { await store.sendMessage(c.id, c.owner_id, body); document.getElementById("msgBody").value = ""; toast(t("msgSent")); }
    catch (e) { if (!needLogin(e, "#case-" + c.id)) { console.error(e); toast(errMsg(e)); } }
  };
  document.getElementById("flagBtn").onclick = async () => {
    const reason = document.getElementById("flagBody").value.trim() || "unspecified";
    try { await store.flag(c.id, reason); toast(t("reported")); } catch (e) { if (!needLogin(e, "#case-" + c.id)) toast(errMsg(e)); }
  };
}

// Matches = attribute rules (match.js) + AI photo similarity (ai.js), shown together and re-ranked.
async function drawMatches(c, mine) {
  await Promise.all([needMatch(), needAI()]);
  const box = document.getElementById("matches");
  const other = c.kind === "lost" ? "found" : "lost";
  const cands = inCountry(await store.listCases({ kind: other, species: c.species, limit: 500 }), countryOf(c.city));
  const byId = {}; cands.forEach(x => { byId[x.id] = x; });
  const marks = mine ? await store.getMarks(c.id) : {};
  let visual = {}; // case id -> { pct, model }
  let ranked = combine(c, cands, visual);

  const show = () => {
    const showHidden = mine && document.getElementById("showHidden") && document.getElementById("showHidden").checked;
    const rows = ranked.filter(r => showHidden || marks[r.other.id] !== "not");
    if (!rows.length) { box.innerHTML = emptyHtml(t("matchesNone")); return; }
    box.innerHTML = rows.map(r => {
      const o = shown(r.other), st = marks[o.id] || "";
      const reasons = r.reasons.map(k => (REASONS[k] || {})[lang]).filter(Boolean);
      if (r.photo != null && r.photo >= 65) reasons.unshift(t("reasonPhoto"));
      const why = reasons.map(w => `<span>${icon("check")}${esc(w)}</span>`).join("");
      const km = r.km != null ? ` · ${r.km < 1 ? "<1" : Math.round(r.km)} ${t("km")}` : "";
      const extra = extraPills(o);
      return `<div class="match ${st}">${bandHtml(o)}<a class="match-photo" href="#case-${esc(o.id)}">${thumbHtml(o)}</a>
        <div class="stack" style="gap:6px"><div class="row">${extra}${extra ? " " : ""}<span class="pill score">${esc(t("score"))} ${r.score}%</span>
          ${r.photo != null ? `<span class="pill ai">${icon("sparkle")}${esc(t("photoMatch"))} ${r.photo}%</span>` : ""}</div>
        <div class="meter" aria-hidden="true"><i style="width:${r.score}%"></i></div>
        <a href="#case-${esc(o.id)}"><b><bdi>${esc(titleOf(o))}</bdi></b></a>
        <div class="meta"><span>${esc(placeLine(o))} · ${esc(ago(o.event_date))}${esc(km)}</span></div>
        ${o.colors ? `<div class="meta"><span dir="auto">${esc(o.colors)}${o.eye_color ? " · " + esc(o.eye_color) : ""}</span></div>` : ""}
        ${why ? `<div class="why">${why}</div>` : ""}
        ${mine ? `<div class="row">${["opened", "possible", "not"].map(s => `<button type="button" class="btn sm ${st === s ? "on" : ""}" data-mark="${s}" data-other="${esc(o.id)}">${esc(t(s === "opened" ? "markOpened" : s === "possible" ? "markPossible" : "markNot"))}</button>`).join("")}</div>` : ""}
        </div></div>`;
    }).join("");
    box.querySelectorAll("[data-mark]").forEach(b => b.onclick = async () => {
      const o = b.dataset.other, s = marks[o] === b.dataset.mark ? null : b.dataset.mark;
      if (s) marks[o] = s; else delete marks[o];
      show();
      try { await store.setMark(c.id, o, s); } catch (e) { if (!needLogin(e, "#case-" + c.id)) toast(t("errSave")); }
    });
  };
  if (mine) document.getElementById("showHidden").onchange = show;
  show();
  banner(ranked);
  aiChecked(ranked, cands.filter(o => o.id !== c.id).length);

  // ---- AI photo search (runs after the page is shown, never blocks it) ----
  const panel = document.getElementById("aiStatus");
  const say = (msg, kind = "") => { if (panel) { panel.className = "ai-status " + kind; panel.innerHTML = msg; } };
  if (!(c.photos || []).length) { say(esc(t("aiNoPhoto"))); return; }
  try {
    let saved = await store.getVectors(c.id);
    let note = "";
    if (mine) {
      const work = missingWork(c, saved);
      if (work.needBasic.length || work.needAI.length) {
        const res = await computeFingerprints(c, saved, s => {
          if (s.stage === "loading") say(`${spinner()}${esc(t(s.pct ? "aiLoadingPct" : "aiLoading").replace("{p}", s.pct))}`, "busy");
          if (s.stage === "analysing") say(`${spinner()}${esc(t("aiAnalysing").replace("{n}", s.n).replace("{total}", s.total))}`, "busy");
        });
        if (res.rows.length) { try { await store.saveVectors(c, res.rows); } catch (e) { console.warn("save fingerprints", e); } }
        saved = saved.concat(res.rows);
        if (res.aiError && work.needAI.length) note = t("aiBasic");
      }
    }
    if (!saved.length) { say(esc(t(mine ? "aiOff" : "aiOwnerOnly"))); return; }
    say(`${spinner()}${esc(t("aiSearching").replace("{n}", cands.length))}`, "busy");
    // Search with every model this post has fingerprints for; the strongest model's verdict wins per candidate.
    const models = [...new Set(saved.map(r => r.model))];
    for (const m of models) {
      const hits = await store.searchVectors(saved.filter(r => r.model === m), other, c.species, m);
      for (const [id, sim] of Object.entries(hits)) {
        const pct = photoMatchPct(m, sim);
        const prev = visual[id];
        const strong = m !== BASIC_MODEL;
        if (!prev || (strong && prev.model === BASIC_MODEL) || (strong === (prev.model !== BASIC_MODEL) && pct > prev.pct)) visual[id] = { pct, model: m };
      }
    }
    ranked = combine(c, cands, visual);
    show();
    banner(ranked);
    aiChecked(ranked, cands.filter(o => o.id !== c.id).length);
    const similar = Object.values(visual).filter(v => v.pct >= 65).length;
    const done = similar ? t("aiDone").replace("{n}", similar) : t("aiDoneNone");
    say(`${icon("sparkle")}<span>${esc(done)}${note ? " " + esc(note) : ""} ${esc(t("aiNote"))}</span>`, note ? "warn" : "ok");
  } catch (e) {
    console.warn("AI photo search", e);
    say(`${esc(t("aiFailed"))} <button type="button" class="btn sm" id="aiRetry">${esc(t("aiRetry"))}</button>`, "warn");
    const rb = document.getElementById("aiRetry"); if (rb) rb.onclick = () => drawMatches(c, mine);
  }
}

// v1.41 (B20261219001503): "AI checked 128 posts · 2 possible matches" on every post, counted from this match run
// (nothing new is stored). "Possible" uses the same 50% line as the banner below.
function aiChecked(ranked, n) {
  const p = document.getElementById("aiChecked"), s = document.getElementById("aiCheckedText"); if (!p || !s) return;
  const m = ranked.filter(r => r.score >= 50).length;
  s.textContent = t(n === 1 ? "aiChecked_one" : "aiChecked").replace("{n}", n).replace("{m}", m);
  p.hidden = false;
  const h = document.getElementById("aiCheckedHow"); if (h) h.onclick = aiHow;
}
function aiHow() { needHelp().then(() => help && help.ask(t("aiHowQ"))); }

// Short banner near the top of a post: "3 possible matches – see them".
function banner(ranked) {
  const b = document.getElementById("matchBanner"); if (!b) return;
  const strong = ranked.filter(r => r.score >= 50).length;
  if (!strong) { b.hidden = true; return; }
  b.hidden = false;
  b.innerHTML = `${icon("sparkle")}<span>${esc(t("bannerMatches").replace("{n}", strong))}</span>${icon("arrow", "ic flip")}`;
  b.onclick = () => document.getElementById("matches").scrollIntoView({ behavior: "smooth", block: "start" });
}

function spinner() { return `<span class="spin" aria-hidden="true"></span>`; }

// Merge rule scores with photo scores into one ranked list.
// v1.44 (B20261227215404): a post with "seen here again" is matched on that newer place.
const eff = c => c && c.seen_again_area ? { ...c, district: c.seen_again_area, lat: c.seen_again_lat ?? null, lng: c.seen_again_lng ?? null } : c;
function combine(c, cands, visual) {
  const out = [];
  for (const o of cands) {
    if (o.id === c.id) continue;
    const r = c.kind === "lost" ? scoreMatch(eff(c), eff(o)) : scoreMatch(eff(o), eff(c));
    if (!r) continue; // different animal, or found before it was lost
    const v = visual[o.id];
    // Photos only ever raise a match: different angles or light can make the same pet look different.
    // AI fingerprints carry real weight; basic colour fingerprints only add a small bonus.
    let score = r.score;
    if (v && v.model !== BASIC_MODEL) score = Math.max(r.score, Math.round(0.6 * v.pct + 0.4 * r.score));
    else if (v) score = Math.min(100, r.score + Math.round(v.pct * 0.2));
    if (score < 20 && !(v && v.pct >= 55)) continue;
    const showPhoto = v && (v.model !== BASIC_MODEL || v.pct >= 30);
    out.push({ other: o, score, photo: showPhoto ? v.pct : null, km: r.km, reasons: r.reasons });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 30);
}

// Self-healing in the background: make any missing fingerprints for this visitor's own open posts.
async function healMyPosts(cases) {
  await needAI();
  const chip = document.getElementById("healChip");
  for (const c of cases.filter(x => x.status === "open" && (x.photos || []).length)) {
    try {
      const saved = await store.getVectors(c.id);
      const work = missingWork(c, saved);
      if (!work.needBasic.length && !work.needAI.length) continue;
      if (chip) chip.hidden = false;
      const res = await computeFingerprints(c, saved);
      if (res.rows.length) await store.saveVectors(c, res.rows);
    } catch (e) { console.warn("heal", c.id, e); }
  }
  if (chip) chip.hidden = true;
}

// "Posts found on other sites" (external_leads) is switched off by owner decision 2026-11-27 (backlog B20261125211822):
// nothing fills or reads that table. The free one-tap searches in otherSitesPanel() stay.

/* ---------- my posts ---------- */
// Money-for-return scams: received messages that mention money get a warning pill (EN + AR words; Arabic letters normalised;
// "S.A.R" and "S A R" read as "sar"). Fake "support" asking for a code gets a second pill (B20261202092318). Lists in step EN/AR.
const MONEY_RE = /(\bsar\b|riyals?\b|\baed\b|dirhams?\b|\bpkr\b|\brs\.?\s?\d|rupees?\b|jazz ?cash|easy ?paisa|\bpay(ment|ing)?\b|\btransfer\b|stc ?pay|urpay|\biban\b|\bdeposit\b|\bfee\b|western union|moneygram|bank transfer|send money|\bsr\b|(?<![ء-ي])ر\.? ?س(?![ء-ي])|﷼|\bcash\b|\bmoney\b|\baccount\b|petrol|gift ?cards?|itunes|google play card|bitcoin|\bbtc\b|usdt|crypto|ريال|درهم|روبيه|تحويل|ادفع|دفع|عربون|رسوم|مبلغ|ايبان|اس تي سي|حواله|ويسترن يونيون|فلوس|حسابي|كاش|بطاقه شحن|شحن سوا|بنزين|(عطني|اعطني|حط) [0-9]+|reward (first|before)|(المكافاه|مكافاه) (اول|قبل)|(send|your|the) (card|bank)|card number|bank details|pay ?pal|paise|bhej|(give me|i want) [0-9]{2,}|(ابي|ابغي|ابغى|حول لي|حولي) [0-9]+)/i;
// Codes: one-time codes and "verify your account", or a message that claims to be the site. "The code on her collar tag" alone is not a warning.
const CODE_RE = /(\botp\b|verification code|verify your account|(send|give|share|tell)( me| us)?( the| your)? code|code (we|i) (sent|texted)|support team|\badmin\b|\bsms\b|text message you (got|received)|numbers? (we|i) sent|digit (number|code)|absher|nafath|confirm your account|pet finder team|رمز التحقق|تحقق من حسابك|(ارسل|ارسلي|اعطني|عطني) (لي )?(الرمز|الكود|رمز|كود)|فريق الدعم|اداره الموقع|(رمز|كود|حساب) (في )?ابشر|ابشر (رمز|كود)|نفاذ|الرقم اللي (وصلك|جاك)|الرساله اللي وصلتك|what is the code|o\.t\.p|pin code|(وش|ايش) (الكود|الرمز)|(الكود|الرمز) اللي|رمز الواتساب|(national |your )id (number|photo)|iqama|رقم الهويه|رقم الاقامه)/i;
const normMsg = text => String(text || "").normalize("NFKC").replace(/[\u064B-\u065F\u0670]/g, "").replace(/[إأآ]/g, "ا").replace(/ة/g, "ه")
  .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6F0)) // v1.29: Arabic digits
  .replace(/\bs[\s.]*a[\s.]*r\b\.?/gi, "sar");
function mentionsMoney(text) { return MONEY_RE.test(normMsg(text)); }
function asksForCode(text) { return CODE_RE.test(normMsg(text)); }
// v1.40 (B20261216093807): a link (maps links excepted) and "no live video" excuses get their own pills; one helper draws every
// warning pill for a message, a chat line or a sighting note, so the inbox, Pet care / Adoption chats and sightings stay in step.
const LINK_RE = /https?:\/\/(?!(www\.)?(google\.[a-z.]+\/maps|maps\.app\.goo\.gl|maps\.google|openstreetmap))|(?<!https?:\/\/)www\.(?!google\.[a-z.]+\/maps)|bit\.ly|الرابط|الباركود|scan (this|the) qr/i;
const NOVIDEO_RE = /(camera|cam) (is )?(broken|not working)|(can'?t|cannot|won'?t|no) (do )?(a )?video|الكاميرا (خرب|ما)|(ما|لا) (اقدر|استطيع|ابي|ابغى) (اسوي )?(فيديو|مكالمه)/i;
function msgWarns(text) {
  const n = normMsg(text);
  return [MONEY_RE.test(n) ? ["money-warn", "moneyWarn"] : null, CODE_RE.test(n) ? ["code-warn", "codeWarn"] : null, LINK_RE.test(n) ? ["link-warn", "linkWarn"] : null,
    NOVIDEO_RE.test(n) ? ["video-warn", "videoWarn"] : null, redFlag(text) ? ["red-warn", "redWarn"] : null, feeClaim(text) ? ["fee-warn", "feeWarn"] : null]
    .filter(Boolean).map(([c, k]) => `<span class="pill lost ${c}">${esc(t(k))}</span>`).join(" ");
}

// One of my posts on My posts: the card plus the three things owners do most (share, poster, "We are reunited!").
// "We are reunited!" opens the post, where the owner tools make the change (no new write path).
function mineItem(c, sightings) {
  return `<div class="mine-item">${cardHtml(c)}<div class="mine-actions">
    <a class="btn sm" target="_blank" rel="noopener" data-mine="share" href="https://wa.me/?text=${encodeURIComponent(shareTextOf(c))}">${icon("whatsapp")}${esc(t("shareWhatsapp"))}</a>
    <a class="btn sm" data-mine="poster" href="#poster-${esc(c.id)}">${icon("poster")}${esc(t("poster"))}</a>
    ${c.status === "open" ? `<a class="btn sm primary" data-mine="reunited" href="#case-${esc(c.id)}">${esc(t("markReunited"))}</a>` : ""}
    ${sightings ? `<a class="btn sm" data-mine="sightings" href="#case-${esc(c.id)}">${icon("pin")}${esc(t("sightCount").replace("{n}", sightings))}</a>` : ""}</div></div>`;
}

async function viewMine() {
  const [cases, msgs] = await Promise.all([store.myCases(), store.myMessages()]);
  const caseIds = [...new Set(msgs.map(m => m.case_id))].slice(0, 30);
  const known = {}; cases.forEach(c => { known[c.id] = c; });
  for (const id of caseIds) if (!known[id]) { try { known[id] = await store.getCase(id); } catch (e) { /* skip */ } }
  const news = await computeNews();
  app.innerHTML = `
  <h1>${esc(t("mineTitle"))}</h1>
  <a class="more-card" id="minePets" href="#pets">${icon("paw")}<div><b>${esc(t("petsTitle"))}</b><span>${esc(t("petsCardSub"))}</span></div>${icon("arrow", "ic flip")}</a>
  <p class="ai-status busy" id="healChip" hidden>${spinner()}${esc(t("aiHealing"))}</p>
  ${news.msgs || news.posts || news.sightings ? `<button type="button" class="match-banner" id="newsBanner">${icon("sparkle")}<span>${esc(t("newsLine").replace("{m}", news.msgs).replace("{p}", news.posts))}${news.sightings ? " " + esc(t("newsSightings").replace("{s}", news.sightings)) : ""}</span></button>` : ""}
  <div class="grid" id="mineGrid" style="margin-top:14px">${cases.map(c => mineItem(c, (news.sightsByCase || {})[c.id] || 0)).join("") ||
    `<div class="empty" id="mineEmpty">${icon("paw")}<p>${esc(t("mineEmpty"))}</p><div class="row" style="justify-content:center;gap:10px;flex-wrap:wrap"><a class="btn lost" href="#report-lost">${esc(t("iLost"))}</a><a class="btn found" href="#report-found">${esc(t("iFound"))}</a></div></div>`}</div>
  <div class="section-head"><h2>${esc(t("inbox"))}</h2></div>
  <div class="list" id="inbox"><p class="notice" id="msgSafety">${icon("shield")} ${esc(t("msgSafety"))} ${esc(t("scamShield"))}</p>${msgs.length ? msgs.map(m => {
    const fromMe = m.from_id === store.uid, c = known[m.case_id];
    const otherParty = fromMe ? m.to_id : m.from_id;
    return `<div class="msg ${fromMe ? "mine" : ""}"><div class="who">${esc(fromMe ? t("you") : t("visitor") + " " + shortId(m.from_id))} · ${esc((m.created_at || "").slice(0, 16).replace("T", " "))}
      · ${esc(t("aboutCase"))} ${c ? `<a href="#case-${esc(c.id)}">${esc(titleOf(c))}</a>` : ""}</div>
      ${!fromMe ? msgWarns(m.body) : ""}
      <p dir="auto" style="margin:.3em 0; white-space:pre-wrap">${esc(m.body)}</p>
      ${!fromMe ? `<details><summary>${esc(t("reply"))}</summary><div class="stack"><textarea data-reply="${esc(m.id)}" maxlength="1000" aria-label="${esc(t("reply"))}"></textarea>
      <button class="btn sm primary" type="button" data-send="${esc(m.id)}" data-case="${esc(m.case_id)}" data-to="${esc(otherParty)}">${esc(t("sendMsg"))}</button></div></details>
      <details class="msg-report"><summary>${esc(t("reportMsg"))}</summary><div class="stack"><p class="small muted report-time">${esc(t("reportTime"))}</p><textarea data-flagtext="${esc(m.id)}" maxlength="300" placeholder="${esc(t("reportMsgPh"))}" aria-label="${esc(t("reportMsgPh"))}"></textarea>
      <button class="btn sm" type="button" data-flagmsg="${esc(m.id)}" data-case="${esc(m.case_id)}">${esc(t("reportMsg"))}</button></div></details>` : ""}</div>`;
  }).join("") : `<p class="muted">${esc(t("inboxEmpty"))}</p>`}</div>`;

  healMyPosts(cases); // background: make missing AI fingerprints (self-healing)
  app.querySelectorAll("[data-send]").forEach(b => b.onclick = async () => {
    const ta = app.querySelector(`[data-reply="${CSS.escape(b.dataset.send)}"]`); const body = ta.value.trim(); if (!body) return;
    try { await store.sendMessage(b.dataset.case, b.dataset.to, body); toast(t("msgSent")); route(); } catch (e) { toast(errMsg(e)); }
  });
  app.querySelectorAll("[data-flagmsg]").forEach(b => b.onclick = async () => {
    const ta = app.querySelector(`[data-flagtext="${CSS.escape(b.dataset.flagmsg)}"]`);
    const reason = (ta && ta.value.trim()) || "message";
    try { await store.flag(b.dataset.case, reason, b.dataset.flagmsg); if (ta) ta.value = ""; b.closest("details").open = false; toast(t("reported")); }
    catch (e) { console.error(e); toast(errMsg(e)); }
  });
  const nb = document.getElementById("newsBanner");
  if (nb) nb.onclick = () => document.getElementById(news.msgs ? "inbox" : "mineGrid").scrollIntoView({ behavior: "smooth" });
  markSeen(); updateBadge();
}

/* ---------- start ---------- */
(async function start() {
  let saved = null;
  try { saved = localStorage.getItem("lpf-lang"); } catch (e) { /* optional */ }
  lang = saved || ((navigator.language || "").toLowerCase().startsWith("ar") ? "ar" : "en");
  lang = lang === "ar" ? "ar" : "en";
  await loadLang(lang); // v1.41: only the visitor's language is downloaded
  try { store = await openStore(cfg); }
  catch (e) { console.error(e); app.innerHTML = `<p class="err">${esc(STRINGS[lang].errSave)}</p>`; return; }
  // Back from Google: continue to the consent step (new users) or to the page they wanted.
  if (store.justSignedIn) {
    let dest = "#consent";
    try { await needLegal(); const p = await store.getProfile(); if (p && p.accepted_at && p.privacy_version === NOTICE_VERSION && p.is_adult) dest = takeNext(); } catch (e) { /* show consent */ }
    try { history.replaceState(null, "", location.pathname + dest); } catch (e) { location.hash = dest; }
  }
  setLang(lang);
  document.getElementById("langBtn").onclick = async () => { const next = lang === "ar" ? "en" : "ar"; await loadLang(next); setLang(next); refreshHeader(); route(); };
  // Text size: normal → large → extra large (remembered on this device).
  const sizes = ["", "lg", "xl"];
  let size = ""; try { size = localStorage.getItem("lpf-size") || ""; } catch (e) { /* optional */ }
  const applySize = () => { if (size) document.documentElement.dataset.size = size; else delete document.documentElement.dataset.size;
    document.getElementById("sizeLabel").textContent = t("textSize") + (size === "lg" ? " +" : size === "xl" ? " ++" : "");
    document.getElementById("sizeBtn").setAttribute("aria-label", t("textSize")); };
  applySize();
  document.getElementById("sizeBtn").onclick = () => { size = sizes.at((sizes.indexOf(size) + 1) % 3); try { localStorage.setItem("lpf-size", size); } catch (e) { /* optional */ } applySize(); };
  const skip = document.querySelector(".skip");
  if (skip) skip.onclick = e => { e.preventDefault(); app.focus(); };
  refreshHeader();
  window.addEventListener("hashchange", () => { route(); window.scrollTo(0, 0); });
  // v1.37: the Help button arrives once the first page is drawn (it is not needed to read the board).
  const idle = window.requestIdleCallback || (f => setTimeout(f, 300));
  route().finally(() => idle(() => needHelp().catch(e => console.error(e)), { timeout: 1500 }));
  updateBadge();
  if (store.authError) toast(t("errSignin") + " (" + String(store.authError).slice(0, 80) + ")");
  if ("serviceWorker" in navigator && location.protocol === "https:" && window.top === window) navigator.serviceWorker.register("/sw.js").catch(() => { /* optional */ });
  if (cfg.analyticsToken) { // Cloudflare Web Analytics: no cookies, counts visits in total
    const s = document.createElement("script"); s.defer = true; s.src = "https://static.cloudflareinsights.com/beacon.min.js";
    s.setAttribute("data-cf-beacon", JSON.stringify({ token: cfg.analyticsToken })); document.head.append(s);
  }
})();
