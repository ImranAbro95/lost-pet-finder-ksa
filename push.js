// Match alerts and neighbour helpers on this device (v1.48, B006 + B20261227215406). Loaded only on My posts and My account.
// Compliance condition (a): nothing is asked of the browser until the person taps; the browser's own permission question
// comes only after that tap. In the demo nothing is sent to a push service.
import { districtId } from "./match.js";
export const SPECIES = ["cat", "dog", "bird", "other"];
export const MAX_DISTRICTS = 5;

const unb64u = s => { const t = String(s).replace(/-/g, "+").replace(/_/g, "/"); return Uint8Array.from(atob(t + "===".slice((t.length + 3) % 4)), c => c.charCodeAt(0)); };
const demoKey = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_"[b & 63]).join("");

// Ask this browser for a push address. Throws Error("unsupported") or Error("denied").
export async function subscribeDevice(store, env = { nav: navigator, win: window }) {
  const { nav, win } = env;
  if (!win.Notification || !("serviceWorker" in nav) || !win.PushManager) throw new Error("unsupported");
  const perm = win.Notification.permission === "granted" ? "granted" : await win.Notification.requestPermission();
  if (perm !== "granted") throw new Error("denied");
  if (store.demo) {
    let ep = ""; try { ep = localStorage.getItem("lpf-demo-push") || ""; } catch (e) { /* optional */ }
    if (!ep) { ep = "https://fcm.googleapis.com/fcm/send/demo-" + demoKey(24); try { localStorage.setItem("lpf-demo-push", ep); } catch (e) { /* optional */ } }
    return { endpoint: ep, keys: { p256dh: "B" + demoKey(86), auth: demoKey(22) } };
  }
  const key = await store.pushKey(); if (!key) throw new Error("unsupported");
  const reg = await Promise.race([nav.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error("unsupported")), 8000))]);
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: unb64u(key) });
  const j = sub.toJSON(); if (!j || !j.endpoint || !j.keys) throw new Error("unsupported");
  return { endpoint: j.endpoint, keys: { p256dh: j.keys.p256dh, auth: j.keys.auth } };
}
const pushError = (e, t) => /denied/.test(e && e.message) ? t("alertDenied") : /unsupported/.test(e && e.message) ? t("alertUnsupported") : /rate_limit|limit/.test(e && (e.code || e.message)) ? t("alertTooMany") : t("errSave");

// My posts: "Alert me about 90%+ matches" on each open post.
export async function wireMatchAlerts(root, X) {
  const { t, store, toast, route } = X;
  const subs = await store.myPushSubs().catch(() => []);
  root.querySelectorAll("[data-alert]").forEach(b => {
    const on = subs.some(s => s.kind === "match" && s.case_id === b.dataset.alert);
    b.setAttribute("aria-pressed", String(on)); b.lastChild.textContent = t(on ? "alertOff" : "alertOn");
    b.onclick = async () => {
      try {
        if (on) { await store.removePushSubs("match", b.dataset.alert); toast(t("alertOffDone")); }
        else { const s = await subscribeDevice(store); await store.addPushSub("match", b.dataset.alert, s); toast(t(store.demo ? "alertDemo" : "alertOnDone")); }
        await route();
      } catch (e) { console.error(e); toast(pushError(e, t)); }
    };
  });
}

// My account: neighbour helper choices (up to 5 Riyadh districts, animal types) and this account's alerts.
export async function drawHelper(box, X) {
  const { t, esc, icon, store, toast, route, lang, districts, fmtDay } = X;
  const [h, subs] = await Promise.all([store.getHelper().catch(() => null), store.myPushSubs().catch(() => [])]);
  const chosen = new Set(h ? h.districts : []), sp = new Set(h ? h.species : ["cat", "dog"]);
  const matchOn = subs.filter(s => s.kind === "match").length;
  box.innerHTML = `<h2>${icon("alert")} ${esc(t("helperTitle"))}</h2><p class="muted">${esc(t("helperIntro"))}</p>
    ${h ? `<p class="notice" id="helperOn">${icon("check")}<span>${esc(t("helperOnUntil").replace("{date}", fmtDay(h.expires_at)))}</span></p>` : ""}
    <fieldset class="chips" id="helperSpecies"><legend class="lbl">${esc(t("helperSpecies"))}</legend>
      ${SPECIES.map(s => `<label class="chip"><input type="checkbox" value="${s}" ${sp.has(s) ? "checked" : ""}><span>${esc(s === "other" ? t("helperOther") : t("sp_" + s))}</span></label>`).join("")}</fieldset>
    <fieldset class="chips helper-districts" id="helperDistricts"><legend class="lbl">${esc(t("helperDistricts"))}</legend>
      ${districts.map(d => { const id = districtId(d[0]); return `<label class="chip"><input type="checkbox" value="${esc(id)}" ${chosen.has(id) ? "checked" : ""}><span>${esc(lang === "ar" ? d[1] : d[0])}</span></label>`; }).join("")}</fieldset>
    <p class="err" id="helperErr" role="alert" hidden></p>
    <p class="help">${esc(t("alertIphone"))}</p>
    <div class="row"><button class="btn primary" type="button" id="helperSave">${icon("alert")}${esc(t(h ? "helperSave" : "helperOnBtn"))}</button>
      ${h || subs.length ? `<button class="btn" type="button" id="alertsRenew">${esc(t("helperRenew"))}</button>` : ""}
      ${h ? `<button class="btn" type="button" id="helperOff">${esc(t("helperOffBtn"))}</button>` : ""}</div>
    ${matchOn ? `<p class="muted" id="matchAlertsCount">${esc(t("alertMatchCount").replace("{n}", matchOn))} <button class="linkish" type="button" id="alertsAllOff">${esc(t("alertAllOff"))}</button></p>` : ""}`;
  const err = box.querySelector("#helperErr");
  box.querySelectorAll("#helperDistricts input").forEach(i => i.onchange = () => {
    const n = box.querySelectorAll("#helperDistricts input:checked").length;
    if (n > MAX_DISTRICTS) { i.checked = false; err.textContent = t("helperTooMany"); err.hidden = false; } else err.hidden = true;
  });
  box.querySelector("#helperSave").onclick = async () => {
    const ds = [...box.querySelectorAll("#helperDistricts input:checked")].map(i => i.value), ss = [...box.querySelectorAll("#helperSpecies input:checked")].map(i => i.value);
    if (!ds.length || !ss.length) { err.textContent = t("helperNeed"); err.hidden = false; return; }
    if (ds.length > MAX_DISTRICTS) { err.textContent = t("helperTooMany"); err.hidden = false; return; }
    try {
      const s = await subscribeDevice(store);
      await store.saveHelper({ districts: ds, species: ss }); await store.addPushSub("helper", null, s);
      toast(t(store.demo ? "alertDemo" : "helperOnDone")); await route();
    } catch (e) { console.error(e); err.textContent = pushError(e, t); err.hidden = false; }
  };
  const on = (id, fn) => { const b = box.querySelector("#" + id); if (b) b.onclick = async () => { try { await fn(); await route(); } catch (e) { console.error(e); toast(t("errSave")); } }; };
  on("helperOff", async () => { await store.removeHelper(); toast(t("helperOffDone")); });
  on("alertsRenew", async () => { await store.renewAlerts(); toast(t("helperRenewed")); });
  on("alertsAllOff", async () => { await store.removePushSubs("match", null); toast(t("alertOffDone")); });
}
