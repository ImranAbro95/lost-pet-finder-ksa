// v1.52 (B20261231180000, owner decision in chat 2026-12-31): pet care lifecycle, phase 1.
// A care calendar, reminders, food stock, cost log and a printable pet passport for each saved pet. Like the pet profiles
// (pets.js), everything stays ONLY in this browser (localStorage "lpf-care-v1"): nothing is sent to us. Reminders reach the
// owner through the calendar file they download (.ics, their own phone calendar alerts them) and the "due" list on My pets.
// Default intervals come from published guidelines (WSAVA 2024, AAHA, AAFP, ESCCAP, CAPC; see the research report of
// 31 Dec 2026). They are starting points the owner can change, never medical advice: the vet's card always wins.
// Loaded only on #pets pages.

import { hasPhone } from "./guard.js";

const KEY = "lpf-care-v1";
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clean = (v, n) => String(v == null ? "" : v).replace(/[\u0000-\u001F]/g, " ").slice(0, n);
export const CARE_LIMITS = { items: 40, history: 300, note: 200, owner: 60, chip: 20 };
// v1.54 (UAT-04): the passport promises "no phone number is printed". Text with a phone number is refused when saved, and
// anything saved before v1.54 that holds one is left off the passport.
const noPhone = v => (v && hasPhone(String(v)) ? "" : v || "");
export const CURRENCY = { sa: "SAR", ae: "AED", pk: "PKR" };

// ---------- dates (local calendar days, "YYYY-MM-DD") ----------
const pad = n => String(n).padStart(2, "0");
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const parse = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ""); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const isDate = s => !!parse(s) && fmt(parse(s)) === s;
export function addEvery(date, every) {
  const d = parse(date); if (!d || !every) return null; const n = Math.max(1, Math.min(120, +every.n || 1));
  if (every.u === "d") d.setDate(d.getDate() + n); else if (every.u === "w") d.setDate(d.getDate() + 7 * n);
  else { const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + (every.u === "y" ? 12 * n : n)); const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); d.setDate(Math.min(day, last)); }
  return fmt(d);
}
export const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);
const ageWeeks = (birth, at) => (isDate(birth) ? daysBetween(birth, at || today()) / 7 : null);

// ---------- care types and default schedules (owner can change every one) ----------
// every: {n, u} with u = d(ays) w(eeks) m(onths) y(ears). src: where the default comes from (shown in the info box).
export const TYPES = {
  vacCore: { icon: "shield", species: ["dog", "cat"], every: { n: 3, u: "y" }, src: "WSAVA 2024 / AAHA", vet: true },
  rabies: { icon: "shield", species: ["dog", "cat"], every: { n: 1, u: "y" }, src: "Local law + vaccine label", vet: true },
  deworm: { icon: "check", species: ["dog", "cat"], every: { n: 3, u: "m" }, src: "ESCCAP", vet: true },
  fleaTick: { icon: "check", species: ["dog", "cat"], every: { n: 1, u: "m" }, src: "CAPC 2025 (year-round in hot climates)", vet: true },
  vetCheck: { icon: "heart", species: ["dog", "cat", "bird", "other"], every: { n: 1, u: "y" }, src: "AAHA / AAFP" },
  neuter: { icon: "heart", species: ["dog", "cat"], every: null, src: "AAFP (cats by 5 months); dogs: ask your vet (UC Davis 2020)", vet: true, once: true },
  bath: { icon: "sparkle", species: ["dog"], every: { n: 4, u: "w" }, src: "AKC / Humane World for Animals (coat-dependent)" },
  nails: { icon: "sparkle", species: ["dog", "cat", "other"], every: { n: 4, u: "w" }, src: "Humane World for Animals (3-4 weeks for dogs)" },
  groom: { icon: "sparkle", species: ["dog", "cat"], every: { n: 6, u: "w" }, src: "AKC (long or curly coats)" },
  custom: { icon: "calendar", species: ["dog", "cat", "bird", "other"], every: { n: 1, u: "m" }, src: "" }
};
const ON_BY_DEFAULT = { dog: ["vacCore", "rabies", "deworm", "fleaTick", "vetCheck", "neuter", "bath", "nails"], cat: ["vacCore", "rabies", "deworm", "fleaTick", "vetCheck", "neuter"], bird: ["vetCheck"], other: ["vetCheck"] };
const isSenior = (species, birth) => { const w = ageWeeks(birth); return w != null && w / 52.18 >= (species === "cat" ? 10 : 8); };

// The next due date for a care type, from the pet's age, using the guideline rules. null = "add the date from your vet card".
export function suggestNext(type, pet, care, from) {
  const at = from || today(), birth = care.birth, w = ageWeeks(birth, at);
  const after = d => (d && d >= at ? d : null);
  if (type === "vacCore") { // puppy / kitten series every 2-4 weeks from 6-8 weeks to 16+ weeks, then a booster at 26 weeks (WSAVA)
    if (w == null) return null;
    for (const wk of [8, 12, 16, 26]) { const d = addEvery(birth, { n: wk, u: "w" }); if (d >= at) return d; }
    return null;
  }
  if (type === "rabies") { if (w != null && w < 12) return addEvery(birth, { n: 12, u: "w" }); return null; }
  if (type === "neuter") {
    if (care.neutered === "yes") return null;
    if (pet.species === "cat" && w != null) return after(addEvery(birth, { n: 5, u: "m" })) || at; // AAFP: by 5 months
    return null; // dogs: talk to your vet (breed and size matter)
  }
  if (type === "deworm" && w != null && w < 26) return addEvery(at, { n: 1, u: "m" }); // monthly until 6 months (ESCCAP)
  return addEvery(at, intervalFor(type, pet, care, at));
}
export function intervalFor(type, pet, care, at) {
  const w = ageWeeks(care.birth, at);
  if (type === "vacCore" && w != null && w < 16) return { n: 4, u: "w" };
  if (type === "deworm" && w != null && w < 26) return { n: 1, u: "m" };
  if (type === "vetCheck" && isSenior(pet.species, care.birth)) return { n: 6, u: "m" };
  return TYPES[type] && TYPES[type].every;
}

// ---------- storage ----------
export function loadCare() { try { const o = JSON.parse(localStorage.getItem(KEY) || "{}"); return o && typeof o === "object" && !Array.isArray(o) ? o : {}; } catch (e) { return {}; } }
function saveCare(all) { localStorage.setItem(KEY, JSON.stringify(all)); } // throws when the browser is full
const newId = () => "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
export function pcFor(pet, all) {
  all = all || loadCare(); let c = all[pet.id];
  if (!c) { c = { birth: "", neutered: "unknown", owner: "", chip: "", coat: "short", items: [], history: [], food: null }; }
  if (!Array.isArray(c.items) || !c.items.length) c.items = defaultItems(pet, c);
  return c;
}
export function defaultItems(pet, c) {
  const on = ON_BY_DEFAULT[pet.species] || ON_BY_DEFAULT.other;
  return Object.keys(TYPES).filter(k => k !== "custom" && TYPES[k].species.includes(pet.species)).map(k => ({
    id: newId(), type: k, state: on.includes(k) && !(k === "neuter" && c.neutered === "yes") ? "on" : "off", next: on.includes(k) ? suggestNext(k, pet, c) : null, every: TYPES[k].every, cost: null }));
}
export function putCare(petId, c) { const all = loadCare(); all[petId] = c; saveCare(all); }
export function dropCare(petId) { const all = loadCare(); if (all[petId]) { delete all[petId]; try { saveCare(all); } catch (e) { /* removing never needs space */ } } }

// Mark a task done on a date: write it to the history and roll the next date on from the day it was DONE (not the day it was due).
export function markDone(pet, c, itemId, date, cost, note) {
  const it = c.items.find(x => x.id === itemId); if (!it || !isDate(date)) return c;
  c.history = [{ id: newId(), type: it.type, label: it.label || "", date, cost: cost > 0 ? Math.round(cost * 100) / 100 : null, note: clean(note, CARE_LIMITS.note) }, ...(c.history || [])].slice(0, CARE_LIMITS.history);
  if (it.type === "neuter") { c.neutered = "yes"; it.state = "done"; it.next = null; return c; }
  const every = it.custom ? it.every : intervalFor(it.type, pet, c, date) || it.every;
  it.next = it.type === "vacCore" ? (suggestNext("vacCore", pet, c, addEvery(date, { n: 1, u: "d" })) || addEvery(date, every)) : addEvery(date, every);
  it.last = date; return c;
}
export function snooze(c, itemId, days) { const it = c.items.find(x => x.id === itemId); if (it && it.next) it.next = addEvery(it.next < today() ? today() : it.next, { n: days || 7, u: "d" }); return c; }

// ---------- food stock ----------
// Calories (resting energy x a life-stage factor) are only a cross-check: the owner's real portion decides the run-out date.
export function dailyKcal(species, kg, neutered) { if (!(kg > 0)) return null; const rer = 70 * Math.pow(kg, 0.75); return Math.round(rer * (species === "cat" ? (neutered === "yes" ? 1.2 : 1.4) : (neutered === "yes" ? 1.6 : 1.8))); }
export function foodPlan(f) {
  if (!f || !(f.bagKg > 0) || !(f.gPerDay > 0) || !isDate(f.opened)) return null;
  const days = Math.floor(f.bagKg * 1000 / f.gPerDay), runOut = addEvery(f.opened, { n: Math.max(1, days), u: "d" });
  return { days, runOut, buyBy: shift(runOut, -5), perDay: f.price > 0 ? Math.round(f.price / days * 100) / 100 : null };
}
const shift = (date, n) => { const d = parse(date); d.setDate(d.getDate() + n); return fmt(d); };

// ---------- what is due ----------
export function dueList(pets, all) {
  all = all || loadCare(); const out = [], now = today();
  for (const p of pets) {
    const c = all[p.id]; if (!c) continue;
    for (const it of c.items || []) if (it.state === "on" && it.next) out.push({ pet: p, item: it, days: daysBetween(now, it.next) });
    const fp = foodPlan(c.food); if (fp) out.push({ pet: p, item: { id: "food", type: "food", next: fp.buyBy }, days: daysBetween(now, fp.buyBy) });
  }
  return out.sort((a, b) => a.days - b.days);
}

// ---------- calendar file (.ics, RFC 5545): the phone's own calendar sends the reminders ----------
const icsText = s => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const fold = line => { const out = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = " " + s.slice(74); } out.push(s); return out.join("\r\n"); };
export function buildIcs(entries, stamp) {
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Lost Pet Finder//Pet care//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"];
  for (const e of entries) {
    const d = e.date.replace(/-/g, ""), end = shift(e.date, 1).replace(/-/g, "");
    lines.push("BEGIN:VEVENT", `UID:${e.uid}@lpf-care`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${d}`, `DTEND;VALUE=DATE:${end}`, fold("SUMMARY:" + icsText(e.title)),
      fold("DESCRIPTION:" + icsText(e.desc || "")), "TRANSP:TRANSPARENT", "BEGIN:VALARM", "ACTION:DISPLAY", fold("DESCRIPTION:" + icsText(e.title)), "TRIGGER:-PT15H", "END:VALARM", "END:VEVENT");
  }
  lines.push("END:VCALENDAR"); return lines.join("\r\n") + "\r\n";
}

// ---------- typical prices (estimates only: dated, with source; the owner's own costs come first) ----------
// From the research of 31 Dec 2026. Shown as ranges, "confirm with your vet"; not an offer or an endorsement.
export const PRICE_NOTES = [
  { c: "ae", cur: "AED", src: "City Vet Clinic price list (updated 29 Oct 2026, VAT incl.) and Comparesies (23 Nov 2026)", rows: { vetCheck: "120-278", vacCore: "199-255", rabies: "200-250", neuter: "450-895 (cat), from 687 (small dog)", groom: "from 130-150", chip: "228" } },
  { c: "sa", cur: "SAR", src: "Bissah Riyadh guide (estimates, Nov 2026) and IAcare Jeddah price page (undated)", rows: { vetCheck: "50-150", vacCore: "120-250", rabies: "100-150", neuter: "300-800 (cat)", groom: "from 100" } },
  { c: "pk", cur: "PKR", src: "MatchVet Lahore medians from 21 vets (2026)", rows: { vetCheck: "500-3,000 (median 1,000)", vacCore: "3,000 (dog), 4,000 (cat)", deworm: "900-1,000", neuter: "8,000-14,000 (cat), 15,000-20,000 (dog)", groom: "3,000 (dog)" } }
];

// ---------- views ----------
// X: { t, lang, app, icon, toast, speciesWord, tagLink, country, countryName }
export function dueSummary(X, pets) {
  const { t, icon } = X; const due = dueList(pets).filter(d => d.days <= 14);
  if (!due.length) return "";
  return `<section class="panel care-due" id="pcDue" aria-labelledby="pcDueH"><h2 id="pcDueH">${icon("calendar")}${esc(t("pcDueTitle"))}</h2><ul class="care-list">${due.slice(0, 8).map(d => `<li class="${d.days < 0 ? "late" : d.days <= 7 ? "soon" : ""}">
    <a href="#pets-care-${esc(d.pet.id)}"><b><bdi>${esc(d.pet.name || X.speciesWord(d.pet.species))}</bdi></b> · ${esc(itemName(t, d.item))} · <span>${esc(whenText(t, d.days))}</span></a></li>`).join("")}</ul></section>`;
}
const itemName = (t, it) => it.type === "custom" ? (it.label || t("pcCustom")) : t("pc_" + it.type);
function whenText(t, days) { if (days < 0) return t("pcLate").replace("{n}", -days); if (days === 0) return t("pcToday"); if (days === 1) return t("pcTomorrow"); return t("pcInDays").replace("{n}", days); }
const everyText = (t, e) => e ? t("pcEvery_" + e.u).replace("{n}", e.n) : t("pcOnce");
function showDate(X, s) {
  if (!isDate(s)) return "";
  const d = parse(s); const g = new Intl.DateTimeFormat(X.lang === "ar" ? "ar-SA-u-ca-gregory-nu-latn" : "en-GB", { day: "numeric", month: "short", year: "numeric" }).format(d);
  let h = ""; try { h = new Intl.DateTimeFormat(X.lang === "ar" ? "ar-SA-u-ca-islamic-umalqura-nu-latn" : "en-u-ca-islamic-umalqura", { day: "numeric", month: "short", year: "numeric" }).format(d); } catch (e) { h = ""; }
  return `${esc(g)}${h ? ` <small class="hijri">(${esc(h)})</small>` : ""}`;
}

export function viewCare(X, pet) {
  const { t, app, icon } = X; if (!pet) { location.hash = "#pets"; return; }
  let c = pcFor(pet); const name = pet.name || X.speciesWord(pet.species);
  const save = () => { try { putCare(pet.id, c); return true; } catch (e) { X.toast(t("petsFull")); return false; } };
  const draw = () => {
    const items = c.items.filter(i => i.state === "on").sort((a, b) => (a.next || "9999") < (b.next || "9999") ? -1 : 1), off = c.items.filter(i => i.state === "off");
    const fp = foodPlan(c.food), year = today().slice(0, 4), spent = (c.history || []).filter(h => h.date.startsWith(year) && h.cost > 0).reduce((s, h) => s + h.cost, 0);
    const cur = CURRENCY[X.country] || "SAR", summer = /-(0[5-9])-/.test(today());
    app.innerHTML = `<div class="pets care">
      <p><a href="#pets" class="back-link">${esc(t("back"))}</a></p>
      <h1>${esc(t("pcTitle").replace("{name}", name))}</h1>
      <p class="notice" id="pcPrivacy">${icon("shield")}<span>${esc(t("pcPrivacy"))}</span></p>
      <p class="notice warn" id="pcVet">${icon("alert")}<span>${esc(t("pcVetFirst"))}</span></p>
      <section class="panel stack" aria-labelledby="pcAboutH"><h2 id="pcAboutH">${esc(t("pcAbout"))}</h2>
        <div class="grid2">
          <label><span class="lbl">${esc(t("pcBirth"))} <small class="opt">${esc(t("pcBirthHelp"))}</small></span><input type="date" id="pcBirth" max="${today()}" value="${esc(c.birth || "")}"></label>
          <label><span class="lbl">${esc(t("pcNeutered"))}</span><select id="pcNeutered">${["unknown", "yes", "no"].map(v => `<option value="${v}"${c.neutered === v ? " selected" : ""}>${esc(t("pcN_" + v))}</option>`).join("")}</select></label>
        </div>
        <button class="btn sm" type="button" id="pcRedo">${esc(t("pcRedo"))}</button>
      </section>
      ${summer && pet.species === "dog" ? `<details class="panel care-heat" open><summary>${icon("alert")}<b>${esc(t("pcHeatTitle"))}</b></summary><ul>${["pcHeat1", "pcHeat2", "pcHeat3", "pcHeat4"].map(k => `<li>${esc(t(k))}</li>`).join("")}</ul><p class="muted small">${esc(t("pcHeatSrc"))}</p></details>` : ""}
      <section class="panel" aria-labelledby="pcTasksH"><h2 id="pcTasksH">${icon("calendar")}${esc(t("pcTasks"))}</h2>
        <ul class="care-items" id="pcItems">${items.map(it => itemRow(X, it)).join("") || `<li class="muted">${esc(t("pcNone"))}</li>`}</ul>
        <div class="row"><button class="btn primary" type="button" id="pcIcs">${icon("download")}${esc(t("pcIcs"))}</button></div>
        <p class="muted small">${esc(t("pcIcsHelp"))}</p>
        ${off.length ? `<details><summary>${esc(t("pcMore"))}</summary><ul class="care-off">${off.map(it => `<li><span>${esc(itemName(t, it))} · ${esc(everyText(t, it.every))}</span><button class="btn sm" type="button" data-on="${esc(it.id)}">${esc(t("pcTurnOn"))}</button></li>`).join("")}</ul></details>` : ""}
        <details id="pcAddBox"><summary>${esc(t("pcAdd"))}</summary><form class="stack" id="pcAddForm" novalidate>
          <label><span class="lbl">${esc(t("pcAddName"))}</span><input id="pcAddName" maxlength="60" dir="auto" required></label>
          <div class="grid2"><label><span class="lbl">${esc(t("pcNextLbl"))}</span><input type="date" id="pcAddDate" value="${today()}"></label>
            <label><span class="lbl">${esc(t("pcRepeat"))}</span><span class="row"><input type="number" id="pcAddN" min="1" max="120" value="1" inputmode="numeric" aria-label="${esc(t("pcRepeatN"))}"><select id="pcAddU" aria-label="${esc(t("pcRepeatU"))}">${["d", "w", "m", "y"].map(u => `<option value="${u}"${u === "m" ? " selected" : ""}>${esc(t("pcU_" + u))}</option>`).join("")}<option value="once">${esc(t("pcOnce"))}</option></select></span></label></div>
          <button class="btn" type="submit">${esc(t("pcAddBtn"))}</button></form></details>
      </section>
      <section class="panel stack" aria-labelledby="pcFoodH"><h2 id="pcFoodH">${icon("paw")}${esc(t("pcFood"))}</h2>
        <p class="muted small">${esc(t("pcFoodHelp"))}</p>
        <div class="grid2">
          <label><span class="lbl">${esc(t("pcBagKg"))}</span><input type="number" id="foodBag" min="0.1" max="50" step="0.1" inputmode="decimal" value="${esc(c.food && c.food.bagKg || "")}"></label>
          <label><span class="lbl">${esc(t("pcGPerDay"))}</span><input type="number" id="foodG" min="5" max="3000" step="1" inputmode="numeric" value="${esc(c.food && c.food.gPerDay || "")}"></label>
          <label><span class="lbl">${esc(t("pcOpened"))}</span><input type="date" id="foodOpened" max="${today()}" value="${esc(c.food && c.food.opened || today())}"></label>
          <label><span class="lbl">${esc(t("pcBagPrice"))} (${esc(cur)}) <small class="opt">${esc(t("optional"))}</small></span><input type="number" id="foodPrice" min="0" max="100000" step="0.01" inputmode="decimal" value="${esc(c.food && c.food.price || "")}"></label>
        </div>
        <div class="row"><button class="btn" type="button" id="foodSave">${esc(t("pcFoodSave"))}</button>${fp ? `<button class="btn sm" type="button" id="foodNew">${esc(t("pcFoodNewBag"))}</button>` : ""}</div>
        <p id="foodOut" role="status">${fp ? `${esc(t("pcFoodLasts").replace("{n}", fp.days))} ${esc(t("pcFoodBuyBy"))} <b>${showDate(X, fp.buyBy)}</b>${fp.perDay ? ` · ${esc(t("pcFoodPerDay").replace("{n}", fp.perDay).replace("{cur}", cur))}` : ""}` : ""}</p>
        <details><summary>${esc(t("pcKcalCheck"))}</summary><div class="stack"><label><span class="lbl">${esc(t("pcWeight"))}</span><input type="number" id="foodKg" min="0.1" max="100" step="0.1" inputmode="decimal" value="${esc(c.weightKg || "")}"></label>
          <label><span class="lbl">${esc(t("pcKcalKg"))}</span><input type="number" id="foodKcal" min="500" max="6000" step="1" inputmode="numeric" value="${esc(c.food && c.food.kcalKg || "")}"></label>
          <button class="btn sm" type="button" id="foodCalc">${esc(t("pcKcalBtn"))}</button><p id="foodCalcOut" role="status"></p><p class="muted small">${esc(t("pcKcalNote"))}</p></div></details>
        <details><summary>${esc(t("pcDietTitle"))}</summary><ul>${["pcDiet1", "pcDiet2", "pcDiet3", "pcDiet4", "pcDiet5"].map(k => `<li>${esc(t(k))}</li>`).join("")}</ul>
          <p><b>${esc(t("pcToxicTitle"))}</b> ${esc(t(pet.species === "cat" ? "pcToxicCat" : "pcToxicDog"))}</p><p class="muted small">${esc(t("pcDietSrc"))}</p></details>
      </section>
      <section class="panel stack" aria-labelledby="pcCostH"><h2 id="pcCostH">${esc(t("pcCosts"))}</h2>
        <p id="pcSpent">${esc(t("pcSpentYear").replace("{y}", year).replace("{n}", (Math.round(spent * 100) / 100).toLocaleString("en")).replace("{cur}", cur))}</p>
        <details><summary>${esc(t("pcHistory"))} (${(c.history || []).length})</summary><ul class="care-hist">${(c.history || []).slice(0, 60).map(h => `<li>${showDate(X, h.date)} · ${esc(h.type === "custom" ? h.label || t("pcCustom") : t("pc_" + h.type))}${h.cost ? ` · ${esc(h.cost)} ${esc(cur)}` : ""}${h.note ? ` · <bdi>${esc(h.note)}</bdi>` : ""}</li>`).join("") || `<li class="muted">${esc(t("pcNoHistory"))}</li>`}</ul></details>
        <details id="pcPrices"><summary>${esc(t("pcPrices"))}</summary><p class="muted small">${esc(t("pcPricesNote"))}</p>${PRICE_NOTES.map(n => `<div class="care-price"><h3>${esc(X.countryName(n.c))} (${esc(n.cur)})</h3><ul>${Object.entries(n.rows).map(([k, v]) => `<li>${esc(k === "chip" ? t("pcChipPrice") : t("pc_" + k))}: <bdi>${esc(v)}</bdi></li>`).join("")}</ul><p class="muted small">${esc(t("pcSource"))}: ${esc(n.src)}</p></div>`).join("")}</details>
      </section>
      <div class="row"><a class="btn" href="#pets-passport-${esc(pet.id)}">${icon("poster")}${esc(t("passportOpen"))}</a><a class="btn" href="#pets">${esc(t("back"))}</a></div>
    </div>`;
    wire();
  };
  const itemRow = (X, it) => {
    const days = it.next ? daysBetween(today(), it.next) : null, T = TYPES[it.type] || TYPES.custom;
    return `<li class="care-item ${days != null && days < 0 ? "late" : days != null && days <= 7 ? "soon" : ""}" data-item="${esc(it.id)}">
      <div class="care-head"><b>${esc(itemName(t, it))}</b><span class="muted">${esc(everyText(t, it.every))}</span></div>
      <div class="care-when">${it.next ? `${showDate(X, it.next)} · <span>${esc(whenText(t, days))}</span>` : `<span class="muted">${esc(t(it.type === "neuter" && pet.species === "dog" ? "pcAskVetDog" : "pcAddDate"))}</span>`}</div>
      ${it.last ? `<div class="muted small">${esc(t("pcLast"))}: ${showDate(X, it.last)}</div>` : ""}
      ${T.vet ? `<div class="muted small">${esc(t("pcAskVet"))}${T.src ? ` · ${esc(T.src)}` : ""}</div>` : T.src ? `<div class="muted small">${esc(T.src)}</div>` : ""}
      <div class="row care-actions"><button class="btn sm primary" type="button" data-done="${esc(it.id)}">${esc(t("pcDone"))}</button>
        ${it.next ? `<button class="btn sm" type="button" data-snooze="${esc(it.id)}">${esc(t("pcSnooze"))}</button>` : ""}
        <button class="btn sm" type="button" data-edit="${esc(it.id)}">${esc(t("pcEdit"))}</button>
        <button class="btn sm" type="button" data-na="${esc(it.id)}">${esc(t("pcNA"))}</button></div>
      <form class="care-form stack" data-form="${esc(it.id)}" hidden novalidate></form></li>`;
  };
  const wire = () => {
    const q = s => app.querySelector(s);
    q("#pcBirth").onchange = e => { c.birth = isDate(e.target.value) && e.target.value <= today() ? e.target.value : ""; save(); };
    q("#pcNeutered").onchange = e => { c.neutered = ["yes", "no", "unknown"].includes(e.target.value) ? e.target.value : "unknown"; const n = c.items.find(i => i.type === "neuter"); if (n && c.neutered === "yes") { n.state = "done"; n.next = null; } save(); draw(); };
    q("#pcRedo").onclick = () => { c.items = defaultItems(pet, c).map(d => { const old = c.items.find(o => o.type === d.type && o.type !== "custom"); return old && old.last ? { ...d, last: old.last } : d; }).concat(c.items.filter(i => i.type === "custom")); save(); X.toast(t("pcRedone")); draw(); };
    app.querySelectorAll("[data-on]").forEach(b => b.onclick = () => { const it = c.items.find(i => i.id === b.dataset.on); if (it) { it.state = "on"; it.next = it.next || suggestNext(it.type, pet, c); save(); draw(); } });
    app.querySelectorAll("[data-snooze]").forEach(b => b.onclick = () => { snooze(c, b.dataset.snooze, 7); save(); X.toast(t("pcSnoozed")); draw(); });
    app.querySelectorAll("[data-na]").forEach(b => b.onclick = () => { const it = c.items.find(i => i.id === b.dataset.na); if (!it) return; if (it.type === "custom") c.items = c.items.filter(i => i.id !== it.id); else it.state = "off"; save(); draw(); });
    app.querySelectorAll("[data-done]").forEach(b => b.onclick = () => openForm(b.dataset.done, "done"));
    app.querySelectorAll("[data-edit]").forEach(b => b.onclick = () => openForm(b.dataset.edit, "edit"));
    q("#pcIcs").onclick = () => {
      const due = dueList([pet], { [pet.id]: c }); if (!due.length) { X.toast(t("pcIcsNone")); return; }
      const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
      const ics = buildIcs(due.filter(d => d.days >= -30).map(d => ({ uid: pet.id + "-" + d.item.id, date: d.item.next < today() ? today() : d.item.next,
        title: `${name}: ${d.item.type === "food" ? t("pcFoodBuy") : itemName(t, d.item)}`, desc: t("pcIcsDesc") })), stamp);
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([ics], { type: "text/calendar" })); a.download = `pet-care-${(pet.name || pet.species).replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 30)}.ics`;
      document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); X.toast(t("pcIcsDone"));
    };
    q("#pcAddForm").onsubmit = ev => {
      ev.preventDefault(); const label = clean(q("#pcAddName").value.trim(), 60), date = q("#pcAddDate").value, u = q("#pcAddU").value, n = +q("#pcAddN").value;
      if (!label || !isDate(date)) { q("#pcAddName").focus(); return; }
      if (c.items.length >= CARE_LIMITS.items) { X.toast(t("pcTooMany")); return; }
      c.items.push({ id: newId(), type: "custom", custom: true, label, state: "on", next: date, every: u === "once" ? null : { n: Math.max(1, Math.min(120, n || 1)), u: ["d", "w", "m", "y"].includes(u) ? u : "m" } });
      save(); draw();
    };
    const num = id => { const v = parseFloat(q(id).value); return isFinite(v) ? v : null; };
    q("#foodSave").onclick = () => {
      const f = { bagKg: num("#foodBag"), gPerDay: num("#foodG"), opened: q("#foodOpened").value, price: num("#foodPrice"), kcalKg: c.food && c.food.kcalKg || null };
      if (!(f.bagKg > 0 && f.bagKg <= 50) || !(f.gPerDay >= 5 && f.gPerDay <= 3000) || !isDate(f.opened)) { q("#foodOut").textContent = t("pcFoodFix"); return; }
      c.food = f; save(); draw();
    };
    if (q("#foodNew")) q("#foodNew").onclick = () => { c.food.opened = today(); c.history = [{ id: newId(), type: "food", date: today(), cost: c.food.price > 0 ? c.food.price : null, note: "" }, ...(c.history || [])].slice(0, CARE_LIMITS.history); save(); draw(); };
    q("#foodCalc").onclick = () => {
      const kg = num("#foodKg"), kcalKg = num("#foodKcal"), kcal = dailyKcal(pet.species === "cat" ? "cat" : "dog", kg, c.neutered);
      if (!kcal || !(kcalKg >= 500)) { q("#foodCalcOut").textContent = t("pcFoodFix"); return; }
      c.weightKg = kg; c.food = { ...(c.food || {}), kcalKg }; save();
      q("#foodCalcOut").textContent = t("pcKcalOut").replace("{k}", kcal).replace("{g}", Math.round(kcal / (kcalKg / 1000)));
    };
  };
  const openForm = (id, mode) => {
    const it = c.items.find(i => i.id === id), form = app.querySelector(`[data-form="${id}"]`); if (!it || !form) return;
    const cur = CURRENCY[X.country] || "SAR";
    form.innerHTML = mode === "done" ? `<label><span class="lbl">${esc(t("pcDoneOn"))}</span><input type="date" name="d" max="${today()}" value="${today()}"></label>
      <label><span class="lbl">${esc(t("pcCost"))} (${esc(cur)}) <small class="opt">${esc(t("optional"))}</small></span><input type="number" name="cost" min="0" max="100000" step="0.01" inputmode="decimal"></label>
      <label><span class="lbl">${esc(t("pcNote"))} <small class="opt">${esc(t("optional"))}</small></span><input name="note" maxlength="${CARE_LIMITS.note}" dir="auto"></label>
      <p class="muted small">${esc(t("pcDoneHelp"))}</p><div class="row"><button class="btn primary sm" type="submit">${esc(t("pcSave"))}</button><button class="btn sm" type="button" data-cancel>${esc(t("petsCancel"))}</button></div>`
      : `<label><span class="lbl">${esc(t("pcNextLbl"))}</span><input type="date" name="next" value="${esc(it.next || "")}"></label>
      <label><span class="lbl">${esc(t("pcRepeat"))}</span><span class="row"><input type="number" name="n" min="1" max="120" value="${esc(it.every ? it.every.n : 1)}" inputmode="numeric" aria-label="${esc(t("pcRepeatN"))}"><select name="u" aria-label="${esc(t("pcRepeatU"))}">${["d", "w", "m", "y"].map(u => `<option value="${u}"${it.every && it.every.u === u ? " selected" : ""}>${esc(t("pcU_" + u))}</option>`).join("")}<option value="once"${!it.every ? " selected" : ""}>${esc(t("pcOnce"))}</option></select></span></label>
      <p class="muted small">${esc(t("pcEditHelp"))}</p><div class="row"><button class="btn primary sm" type="submit">${esc(t("pcSave"))}</button><button class="btn sm" type="button" data-cancel>${esc(t("petsCancel"))}</button></div>`;
    form.hidden = false; form.querySelector("input").focus();
    form.querySelector("[data-cancel]").onclick = () => { form.hidden = true; };
    form.onsubmit = ev => {
      ev.preventDefault(); const fd = new FormData(form);
      if (mode === "done") { const d = fd.get("d"); if (!isDate(d) || d > today()) return; if (hasPhone(String(fd.get("note") || ""))) { X.toast(t("pcNoPhone")); return; } c = markDone(pet, c, id, d, parseFloat(fd.get("cost")) || 0, fd.get("note")); X.toast(t("pcSaved")); }
      else { const nx = fd.get("next"), u = fd.get("u"), n = +fd.get("n"); it.next = isDate(nx) ? nx : null; it.every = u === "once" ? null : { n: Math.max(1, Math.min(120, n || 1)), u: ["d", "w", "m", "y"].includes(u) ? u : "m" }; it.custom = it.custom || it.type !== "vacCore"; }
      save(); draw();
    };
  };
  draw();
}

// ---------- pet passport: a printable personal ID card (NOT an official travel or health document) ----------
export async function viewPassport(X, pet) {
  const { t, app, icon } = X; if (!pet) { location.hash = "#pets"; return; }
  const c = pcFor(pet); const name = pet.name || X.speciesWord(pet.species);
  const vacc = (c.history || []).filter(h => ["vacCore", "rabies", "deworm", "fleaTick", "neuter"].includes(h.type)).slice(0, 12);
  const nextOf = k => { const it = c.items.find(i => i.type === k && i.state === "on"); return it && it.next; };
  let qr = "";
  if (pet.tagCode) try { const { drawQR } = await import("./poster.js"); const cv = document.createElement("canvas"); cv.width = cv.height = 220; const g = cv.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, 220, 220); if (drawQR(g, X.tagLink(pet.tagCode), 10, 10, 200) !== false) qr = cv.toDataURL("image/png"); } catch (e) { qr = ""; }
  const ageTxt = isDate(c.birth) ? (() => { const m = Math.floor(daysBetween(c.birth, today()) / 30.44); return m < 24 ? t("passMonths").replace("{n}", m) : t("passYears").replace("{n}", Math.floor(m / 12)); })() : "";
  const row = (k, v) => v ? `<tr><th scope="row">${esc(t(k))}</th><td><bdi>${v}</bdi></td></tr>` : "";
  app.innerHTML = `<div class="pets passport-page">
    <p><a href="#pets-care-${esc(pet.id)}" class="back-link">${esc(t("back"))}</a></p>
    <h1>${esc(t("passportTitle"))}</h1>
    <p class="notice warn" id="passNotOfficial">${icon("alert")}<span>${esc(t("passNotOfficial"))}</span></p>
    <section class="panel stack" aria-labelledby="passOwnerH"><h2 id="passOwnerH">${esc(t("passDetails"))}</h2>
      <label><span class="lbl">${esc(t("passOwner"))} <small class="opt">${esc(t("optional"))}</small></span><input id="passOwner" maxlength="${CARE_LIMITS.owner}" dir="auto" autocomplete="name" value="${esc(c.owner || "")}"></label>
      <label><span class="lbl">${esc(t("passChip"))} <small class="opt">${esc(t("optional"))}</small></span><input id="passChip" maxlength="${CARE_LIMITS.chip}" inputmode="numeric" pattern="[0-9]{9,15}" value="${esc(c.chip || "")}"></label>
      <label class="check"><input type="checkbox" id="passShowChip"${c.showChip ? " checked" : ""}> <span>${esc(t("passShowChip"))}</span></label>
      <p class="muted small">${esc(t("passPrivacy"))}</p>
      <button class="btn sm" type="button" id="passSave">${esc(t("pcSave"))}</button>
    </section>
    <article class="passport" id="passport" aria-label="${esc(t("passportTitle"))}">
      <header><span class="pp-logo">${icon("paw")}</span><div><b>${esc(t("passCardTitle"))}</b><small>${esc(t("passCardSub"))}</small></div></header>
      <div class="pp-body">
        <div class="pp-photo">${pet.photos && pet.photos[0] ? `<img src="${esc(pet.photos[0])}" alt="">` : icon("paw")}</div>
        <table class="pp-table"><tbody>
          ${row("fName", esc(noPhone(name)))}${row("fSpecies", esc(X.speciesWord(pet.species)))}${row("fBreed", esc(noPhone(pet.breed)))}${row("fSex", pet.sex && pet.sex !== "unknown" ? esc(t(pet.sex)) : "")}
          ${row("pcBirth", isDate(c.birth) ? `${showDate(X, c.birth)} · ${esc(ageTxt)}` : "")}${row("fColors", esc([...(pet.colourKeys || []).map(k => t(k)), noPhone(pet.colors)].filter(Boolean).join(", ")))}
          ${row("fMarks", esc(noPhone(pet.markings)))}${row("pcNeutered", c.neutered !== "unknown" ? esc(t("pcN_" + c.neutered)) : "")}
          ${row("passChip", c.showChip && /^[0-9]{9,15}$/.test(c.chip || "") ? esc(c.chip) : "")}${row("passOwner", esc(noPhone(c.owner)))}
        </tbody></table>
        ${qr ? `<div class="pp-qr"><img src="${qr}" alt="${esc(t("tagScan"))}"><small><bdi>${esc(pet.tagCode)}</bdi></small><small>${esc(t("passScan"))}</small></div>` : ""}
      </div>
      <h3>${esc(t("passVaccines"))}</h3>
      <table class="pp-vacc"><thead><tr><th>${esc(t("passWhat"))}</th><th>${esc(t("passGiven"))}</th><th>${esc(t("passNote"))}</th></tr></thead><tbody>
        ${vacc.map(h => `<tr><td>${esc(t("pc_" + h.type))}</td><td>${showDate(X, h.date)}</td><td><bdi>${esc(noPhone(h.note))}</bdi></td></tr>`).join("") || `<tr><td colspan="3" class="muted">${esc(t("passNoVacc"))}</td></tr>`}
      </tbody></table>
      <p class="pp-next">${["rabies", "vacCore"].map(k => nextOf(k) ? `${esc(t("pc_" + k))}: ${esc(t("passNextDue"))} ${showDate(X, nextOf(k))}` : "").filter(Boolean).join(" · ")}</p>
      <footer>${esc(t("passFooter"))}</footer>
    </article>
    <div class="row"><button class="btn primary" type="button" id="passPrint">${icon("printer")}${esc(t("passPrint"))}</button><a class="btn" href="#pets-care-${esc(pet.id)}">${esc(t("pcOpen"))}</a></div>
  </div>`;
  document.getElementById("passSave").onclick = () => {
    if (hasPhone(document.getElementById("passOwner").value)) { X.toast(t("pcNoPhone")); document.getElementById("passOwner").focus(); return; }
    const all = loadCare(), cc = pcFor(pet, all); cc.owner = clean(document.getElementById("passOwner").value.trim(), CARE_LIMITS.owner);
    const chip = document.getElementById("passChip").value.replace(/\D/g, "").slice(0, 15); cc.chip = chip.length >= 9 ? chip : ""; cc.showChip = document.getElementById("passShowChip").checked && !!cc.chip;
    try { putCare(pet.id, cc); X.toast(t("pcSaved")); viewPassport(X, pet); } catch (e) { X.toast(t("petsFull")); }
  };
  document.getElementById("passPrint").onclick = () => {
    let area = document.getElementById("printArea"); if (!area) { area = document.createElement("div"); area.id = "printArea"; document.body.append(area); }
    area.innerHTML = `<style>@page { size: A4 portrait; margin: 12mm; }</style>` + document.getElementById("passport").outerHTML.replace('id="passport"', 'id="passportPrint"');
    document.body.classList.add("printing");
    const done = () => { document.body.classList.remove("printing"); window.removeEventListener("afterprint", done); };
    window.addEventListener("afterprint", done); setTimeout(() => { window.print(); setTimeout(done, 1500); }, 150);
  };
}
