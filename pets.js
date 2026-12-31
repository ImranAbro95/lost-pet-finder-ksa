// v1.42 (B20261219001504, owner decision 27-28 Dec 2026): pet profiles saved BEFORE a loss, kept only in this browser.
// Nothing here is sent to the server: profiles live in localStorage ("lpf-pets-v1") until the owner taps "My pet is lost",
// which copies the details into the normal lost-report draft and hands the photos to the report form. The privacy notice
// (legal.js) and ropa.md row 25 say so. Loaded only on #pets and when a report starts from a profile.
import { shrink } from "./data.js";
import { hasPhone } from "./guard.js";

const KEY = "lpf-pets-v1", POST_KEY = "lpf-pet-to-post";
// v1.44 (B20261227215408): collar-tag codes. Easy-to-read letters (no I, L, O, 0, 1). The code stays in this browser and on the
// printed tag; a finder's post carries only its sha256 hash, which this page compares with the codes of the saved pets.
const TAG_ABC = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const TAG_RE = /^LPF-[A-HJKMNP-Z2-9]{6}$/;
export const newTagCode = () => { const a = new Uint8Array(6); crypto.getRandomValues(a); return "LPF-" + Array.from(a, x => TAG_ABC[x % TAG_ABC.length]).join(""); };
export async function tagHash(code) { const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(code)); return Array.from(new Uint8Array(b), x => x.toString(16).padStart(2, "0")).join(""); }
export const PET_LIMITS = { pets: 5, photos: 3, side: 800, quality: 0.75 };
const SPECIES = ["cat", "dog", "bird", "other"];
const COLOURS = ["cCream", "cWhite", "cBlack", "cGrey", "cBrown", "cOrange", "cTabby", "cPoint", "cCalico", "cGolden"];
const EYES = ["eBlue", "eGreen", "eYellow", "eBrown", "eOdd"];
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clean = (v, n) => String(v == null ? "" : v).slice(0, n);

export function listPets() {
  try { const a = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(a) ? a.filter(p => p && p.id) : []; } catch (e) { return []; }
}
function savePets(list) { localStorage.setItem(KEY, JSON.stringify(list)); } // throws when the browser is full
const newId = () => "pet" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const blobToDataUrl = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
const dataUrlToFile = (u, name) => { const [h, b64] = u.split(","); const type = (h.match(/data:([^;]+)/) || [])[1] || "image/jpeg"; const bin = atob(b64); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return new File([a], name, { type }); };

// The report form calls this: if the owner tapped "My pet is lost", give back the profile's photos as files (once).
export function takePetForReport() {
  let id = null; try { id = sessionStorage.getItem(POST_KEY); sessionStorage.removeItem(POST_KEY); } catch (e) { return null; }
  const p = id && listPets().find(x => x.id === id); if (!p) return null;
  return { pet: p, files: (p.photos || []).map((u, i) => dataUrlToFile(u, `pet-${i + 1}.jpg`)) };
}

// X: { t, lang, app, icon, toast, speciesWord, writeDraft, tagLink, foundPosts }
export function viewPets(X, editId) {
  const { t, app, icon } = X; const pets = listPets();
  if (editId && editId.startsWith("tag-")) return petTag(X, pets.find(p => p.id === editId.slice(4)));
  // v1.52 pet care lifecycle: care calendar and pet passport (care.js, also browser-only)
  if (editId && editId.startsWith("care-")) return import("./care.js").then(m => m.viewCare(X, pets.find(p => p.id === editId.slice(5))));
  if (editId && editId.startsWith("passport-")) return import("./care.js").then(m => m.viewPassport(X, pets.find(p => p.id === editId.slice(9))));
  if (editId) return petForm(X, editId === "new" ? null : pets.find(p => p.id === editId));
  app.innerHTML = `<div class="pets">
    <h1>${esc(t("petsTitle"))}</h1>
    <p class="lead">${esc(t("petsIntro"))}</p>
    <p class="notice" id="petsPrivacy">${icon("shield")}<span>${esc(t("petsPrivacy"))}</span></p>
    <div id="petsDue"></div>
    <div class="grid" id="petsGrid">${pets.map(p => `<article class="card pet-card" data-pet="${esc(p.id)}">
      <div class="thumb">${p.photos && p.photos[0] ? `<img src="${esc(p.photos[0])}" alt="">` : icon("paw")}</div>
      <div class="body"><h2 class="pet-name"><bdi>${esc(p.name || X.speciesWord(p.species))}</bdi></h2>
        <p class="meta">${esc(X.speciesWord(p.species))}${p.breed ? " · " + esc(p.breed) : ""} · ${esc(t((p.photos || []).length === 1 ? "petsPhotoCount_one" : "petsPhotoCount").replace("{n}", (p.photos || []).length))}</p>
        <div class="pet-tag-hit" data-taghit="${esc(p.id)}" hidden></div>
        <button type="button" class="btn lost block" data-lostnow="${esc(p.id)}">${icon("search")}${esc(t("petsLostNow"))}</button>
        <div class="row"><a class="btn sm primary" href="#pets-care-${esc(p.id)}" data-care="${esc(p.id)}">${icon("calendar")}${esc(t("pcOpen"))}</a><a class="btn sm" href="#pets-passport-${esc(p.id)}">${icon("shield")}${esc(t("passportOpen"))}</a></div>
        <div class="row"><a class="btn sm" href="#pets-tag-${esc(p.id)}">${icon("poster")}${esc(t("tagPrint"))}</a><a class="btn sm" href="#pets-${esc(p.id)}">${esc(t("petsEdit"))}</a>
          <button type="button" class="btn sm" data-del="${esc(p.id)}">${esc(t("petsDelete"))}</button></div></div></article>`).join("")
      || `<div class="empty" id="petsEmpty">${icon("paw")}<p>${esc(t("petsEmpty"))}</p></div>`}</div>
    ${pets.length < PET_LIMITS.pets ? `<a class="btn primary" id="petsAdd" href="#pets-new">${icon("paw")}${esc(t("petsAdd"))}</a>` : `<p class="muted">${esc(t("petsMax").replace("{n}", PET_LIMITS.pets))}</p>`}
  </div>`;
  if (pets.length) import("./care.js").then(m => { const box = document.getElementById("petsDue"); if (box) box.innerHTML = m.dueSummary(X, pets); }).catch(() => { /* the list works without it */ });
  app.querySelectorAll("[data-lostnow]").forEach(b => b.onclick = () => {
    const p = listPets().find(x => x.id === b.dataset.lostnow); if (!p) return;
    X.writeDraft("lpf-draft-lost", { species: p.species, pet_name: p.name || "", sex: p.sex || "unknown", age_group: p.age_group || "unknown",
      colourChips: (p.colourKeys || []).map(k => t(k)), colors: p.colors || "", eyes: p.eyeKey ? t(p.eyeKey) : "", breed: p.breed || "", markings: p.markings || "", fromPet: true });
    try { sessionStorage.setItem(POST_KEY, p.id); } catch (e) { /* the details still come through the draft */ }
    location.hash = "#report-lost";
  });
  // v1.44: did a finder report a pet with one of these tag codes? (found posts carry only the hash)
  if (X.foundPosts && pets.some(p => p.tagCode)) (async () => {
    try {
      const hashes = {}; for (const p of pets) if (p.tagCode) hashes[await tagHash(p.tagCode)] = p.id;
      for (const c of await X.foundPosts()) { const pid = c.tag_hash && hashes[c.tag_hash]; const box = pid && app.querySelector(`[data-taghit="${pid}"]`);
        if (box) { box.hidden = false; box.innerHTML = `<a class="notice warn pet-tag-alert" href="#case-${esc(c.id)}">${icon("alert")}<span>${esc(t("tagFound"))}</span></a>`; } }
    } catch (e) { /* the list still works without the check */ }
  })();
  app.querySelectorAll("[data-del]").forEach(b => b.onclick = () => {
    if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = t("petsDeleteConfirm"); b.classList.add("lost"); return; }
    try { savePets(listPets().filter(x => x.id !== b.dataset.del)); } catch (e) { /* removing never needs more space */ }
    import("./care.js").then(m => m.dropCare(b.dataset.del)).catch(() => { /* nothing to remove */ });
    X.toast(t("petsDeleted")); viewPets(X);
  });
}

function petForm(X, p) {
  const { t, app, icon } = X; p = p || { id: null, species: "cat", sex: "unknown", age_group: "unknown", colourKeys: [], photos: [] };
  let photos = (p.photos || []).slice();
  const chip = (name, value, label, type, on) => `<label class="chip"><input type="${type}" name="${name}" value="${esc(value)}"${on ? " checked" : ""}><span>${esc(label)}</span></label>`;
  app.innerHTML = `<div class="form-wrap pets">
    <h1>${esc(t(p.id ? "petsEditTitle" : "petsAdd"))}</h1>
    <p class="notice">${icon("shield")}<span>${esc(t("petsPrivacy"))}</span></p>
    <form id="petForm" class="panel stack" novalidate>
      <div class="fieldset-q">${esc(t("fSpecies"))}</div>
      <div class="chips">${SPECIES.map(s => chip("species", s, X.speciesWord(s), "radio", p.species === s)).join("")}</div>
      <label class="drop" for="petPhotos">${icon("camera")}<b>${esc(t("addPhotos"))}</b><span>${esc(t("petsPhotosHelp").replace("{n}", PET_LIMITS.photos))}</span>
        <input id="petPhotos" type="file" accept="image/*" multiple></label>
      <div class="previews" id="petPrev"></div>
      <label><span class="lbl">${esc(t("fName"))} <small class="opt">${esc(t("optional"))}</small></span><input id="petName" maxlength="60" dir="auto" autocomplete="off" value="${esc(p.name || "")}"></label>
      <div class="fieldset-q">${esc(t("fSex"))}</div>
      <div class="chips">${["male", "female", "unknown"].map(s => chip("sex", s, t(s), "radio", (p.sex || "unknown") === s)).join("")}</div>
      <div class="fieldset-q">${esc(t("fAge"))}</div>
      <div class="chips">${["young", "adult", "senior", "unknown"].map(s => chip("age", s, t(s), "radio", (p.age_group || "unknown") === s)).join("")}</div>
      <div class="fieldset-q">${esc(t("colourChips"))}</div>
      <div class="chips">${COLOURS.map(k => chip("colour", k, t(k), "checkbox", (p.colourKeys || []).includes(k))).join("")}</div>
      <label><span class="lbl">${esc(t("fColors"))} <small class="opt">${esc(t("optional"))}</small></span><input id="petColors" maxlength="160" dir="auto" value="${esc(p.colors || "")}"></label>
      <div class="fieldset-q">${esc(t("fEyes"))} <small class="opt">${esc(t("optional"))}</small></div>
      <div class="chips">${EYES.map(k => chip("eyes", k, t(k), "radio", p.eyeKey === k)).join("")}</div>
      <label><span class="lbl">${esc(t("fBreed"))} <small class="opt">${esc(t("optional"))}</small></span><input id="petBreed" maxlength="80" dir="auto" value="${esc(p.breed || "")}"></label>
      <label><span class="lbl">${esc(t("fMarks"))} <small class="opt">${esc(t("optional"))}</small></span><input id="petMarks" maxlength="300" dir="auto" placeholder="${esc(t("fMarksPh"))}" value="${esc(p.markings || "")}"></label>
      <p class="err" id="petErr" hidden role="alert"></p>
      <div class="row"><a class="btn" href="#pets">${esc(t("petsCancel"))}</a><button class="btn primary" type="submit" id="petSave">${esc(t("petsSave"))}</button></div>
    </form></div>`;
  const form = document.getElementById("petForm"), err = document.getElementById("petErr");
  const fail = m => { err.textContent = m; err.hidden = false; err.focus && err.scrollIntoView({ block: "center" }); };
  const draw = () => {
    const box = document.getElementById("petPrev"); box.innerHTML = "";
    photos.forEach((u, i) => { const w = document.createElement("div"); w.className = "pv"; const img = document.createElement("img"); img.alt = ""; img.src = u;
      const x = document.createElement("button"); x.type = "button"; x.className = "pv-x"; x.innerHTML = icon("x"); x.setAttribute("aria-label", t("removePhoto"));
      x.onclick = () => { photos.splice(i, 1); draw(); }; w.append(img, x); box.append(w); });
  };
  draw();
  document.getElementById("petPhotos").addEventListener("change", async ev => {
    const add = Array.from(ev.target.files || []).filter(f => f.type.startsWith("image/")); ev.target.value = "";
    for (const f of add) { if (photos.length >= PET_LIMITS.photos) break; try { photos.push(await blobToDataUrl(await shrink(f, PET_LIMITS.side, PET_LIMITS.quality))); } catch (e) { /* skip unreadable file */ } }
    draw(); if (photos.length) err.hidden = true;
  });
  form.onsubmit = ev => {
    ev.preventDefault();
    if (!photos.length) return fail(t("petsNeedPhoto"));
    // v1.54 (UAT-04): no phone number in a profile: it would print on the passport and pre-fill a public lost post.
    if (["petName", "petColors", "petBreed", "petMarks"].some(id => hasPhone(document.getElementById(id).value))) return fail(t("pcNoPhone"));
    const val = id => document.getElementById(id).value.trim(), radio = n => { const el = form.querySelector(`input[name="${n}"]:checked`); return el ? el.value : ""; };
    const row = { id: p.id || newId(), species: SPECIES.includes(radio("species")) ? radio("species") : "cat", name: clean(val("petName"), 60), sex: radio("sex") || "unknown",
      age_group: radio("age") || "unknown", colourKeys: Array.from(form.querySelectorAll('input[name="colour"]:checked')).map(x => x.value).filter(k => COLOURS.includes(k)),
      colors: clean(val("petColors"), 160), eyeKey: EYES.includes(radio("eyes")) ? radio("eyes") : "", breed: clean(val("petBreed"), 80), markings: clean(val("petMarks"), 300),
      photos: photos.slice(0, PET_LIMITS.photos), tagCode: p.tagCode && TAG_RE.test(p.tagCode) ? p.tagCode : newTagCode(), savedAt: new Date().toISOString() };
    const list = listPets().filter(x => x.id !== row.id); list.push(row);
    try { savePets(list.slice(-PET_LIMITS.pets)); } catch (e) { return fail(t("petsFull")); }
    X.toast(t("petsSaved")); location.hash = "#pets";
  };
}

// v1.44 (B20261227215408): printable collar tag in three sizes (3, 4 and 6 cm at 300 dpi): QR to "Found a pet? Report it here"
// with the code filled in, the code in letters, and "If found, scan me". No name, phone or address.
async function petTag(X, p) {
  const { t, app, icon } = X;
  if (!p) { location.hash = "#pets"; return; }
  if (!p.tagCode || !TAG_RE.test(p.tagCode)) { p.tagCode = newTagCode(); try { savePets(listPets().map(x => x.id === p.id ? { ...x, tagCode: p.tagCode } : x)); } catch (e) { /* the tag still prints */ } }
  const { drawQR } = await import("./poster.js");
  const I = await import("./i18n.js"); const S = await I.loadAll();
  const link = X.tagLink(p.tagCode);
  const cm = 118.11, sizes = [3, 4, 6].map(n => Math.round(n * cm)), gap = Math.round(0.6 * cm);
  const W = sizes.reduce((a, b) => a + b, 0) + gap * 4, H = sizes[2] + gap * 2;
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const g = cv.getContext("2d");
  g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, W, H);
  let x = gap;
  for (const s of sizes) {
    const y = gap + (sizes[2] - s), r = s * 0.12;
    g.save(); g.setLineDash([12, 10]); g.strokeStyle = "#9AA5AD"; g.lineWidth = 3; g.beginPath(); g.roundRect(x, y, s, s, r); g.stroke(); g.restore();
    const big = s >= sizes[2], mid = s >= sizes[1];
    const top = Math.round(s * (big ? 0.2 : mid ? 0.15 : 0.12)), bottom = Math.round(s * 0.16), q = s - top - bottom - Math.round(s * 0.08);
    g.fillStyle = "#0E3B36"; g.textAlign = "center"; g.direction = "ltr";
    g.font = `700 ${Math.round(s * (big ? 0.075 : 0.085))}px system-ui, sans-serif`; g.fillText(big || mid ? S.en.tagScan : "SCAN ME", x + s / 2, y + Math.round(s * (big ? 0.1 : 0.1)));
    if (big) { g.direction = "rtl"; g.font = `700 ${Math.round(s * 0.07)}px system-ui, sans-serif`; g.fillText(S.ar.tagScan, x + s / 2, y + Math.round(s * 0.18)); g.direction = "ltr"; }
    drawQR(g, link, x + (s - q) / 2, y + top, q);
    g.fillStyle = "#0E3B36"; g.font = `800 ${Math.round(s * 0.1)}px ui-monospace, monospace`; g.fillText(p.tagCode, x + s / 2, y + s - Math.round(s * 0.06));
    x += s + gap;
  }
  const url = cv.toDataURL("image/png");
  app.innerHTML = `<div class="pets tag-sheet">
    <h1>${esc(t("tagTitle").replace("{name}", p.name || X.speciesWord(p.species)))}</h1>
    <p class="lead">${esc(t("tagIntro"))}</p>
    <p class="notice">${icon("shield")}<span>${esc(t("tagNoContact"))}</span></p>
    <img id="tagImg" src="${url}" alt="${esc(t("tagScan"))}: ${esc(p.tagCode)}">
    <p class="muted">${esc(t("tagSizes"))} ${esc(t("tagCodeLabel"))}: <b><bdi id="tagCode">${esc(p.tagCode)}</bdi></b></p>
    <div class="row"><a class="btn primary" id="tagDl" download="collar-tag-${esc(p.tagCode)}.png" href="${url}">${icon("download")}${esc(t("tagDownload"))}</a>
      <button class="btn" type="button" id="tagPrint">${icon("printer")}${esc(t("tagPrintBtn"))}</button><a class="btn" href="#pets">${esc(t("back"))}</a></div></div>`;
  document.getElementById("tagPrint").onclick = () => {
    let area = document.getElementById("printArea"); if (!area) { area = document.createElement("div"); area.id = "printArea"; document.body.append(area); }
    area.innerHTML = `<style>@page { size: A4 portrait; margin: 15mm; } #printArea img { width: ${(W / cm).toFixed(2)}cm !important; }</style><img alt="" src="${url}">`;
    document.body.classList.add("printing");
    const done = () => { document.body.classList.remove("printing"); window.removeEventListener("afterprint", done); };
    window.addEventListener("afterprint", done); setTimeout(() => { window.print(); setTimeout(done, 1500); }, 150);
  };
}
