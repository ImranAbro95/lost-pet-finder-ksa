// v1.22 Administrator dashboard (#dashboard, #dashboard-user-<id>). Owner request, Imran 2026-12-04.
// Only for accounts with profiles.is_admin; the database refuses everyone else (schema.sql section 21).
// Shows totals, a 30-day chart, every account with what it has done, and one account's activity. Message text is never shown.

let X; // { app, store, t, esc, icon, toast, requireAccount, route, lang }
export function initAdmin(ctx) { X = ctx; }
export const isDashRoute = h => h === "dashboard" || h.startsWith("dashboard-user-");

const t = k => X.t(k), esc = s => X.esc(s);
const fmt = iso => iso ? String(iso).slice(0, 16).replace("T", " ") : "—";
const day = iso => iso ? String(iso).slice(0, 10) : "—";
const COUNT_KEYS = ["posts", "messages_sent", "messages_received", "sightings", "reports_made", "reports_against", "care", "offers", "listings", "applications", "ratings"];

function refLink(kind, ref) {
  if (!ref) return "";
  if (/^post_|^message$|^sighting$|^report$/.test(kind)) return `#case-${ref}`;
  if (/^care_/.test(kind)) return `#care-${ref}`;
  if (/^adoption_/.test(kind)) return `#adopt-${ref}`;
  return "";
}
const kindLabel = k => { const v = t("act_" + k); return v && v !== "act_" + k ? v : (k.startsWith("report_") ? t("act_report_item") : k); };

async function gate(next) {
  if (!(await X.requireAccount(next))) return false;
  const p = await X.store.getProfile();
  if (!p || !p.is_admin) { X.app.innerHTML = `<div class="empty"><p>${esc(t("dashOnly"))}</p></div>`; return false; }
  return true;
}

function bars(days, key, label) {
  const max = Math.max(1, ...days.map(d => d[key] || 0)), w = 300, h = 64, bw = w / days.length;
  const total = days.reduce((a, d) => a + (d[key] || 0), 0);
  return `<figure class="dash-chart"><figcaption><b>${esc(label)}</b><span>${total}</span></figcaption>
    <svg viewBox="0 0 ${w} ${h + 2}" role="img" aria-label="${esc(label)}: ${total} · ${esc(t("dashChartTitle"))}" preserveAspectRatio="none">
      <line x1="0" y1="${h + 1}" x2="${w}" y2="${h + 1}" class="dash-base"/>
      ${days.map((d, i) => { const v = d[key] || 0, bh = v ? Math.max(3, (v / max) * h) : 0;
        return `<g class="dash-bar"><rect class="hit" x="${i * bw}" y="0" width="${bw}" height="${h + 2}"/>${bh ? `<rect class="val" x="${i * bw + 1}" y="${h + 1 - bh}" width="${Math.max(1, bw - 2)}" height="${bh}" rx="2"/>` : ""}<title>${esc(d.day)}: ${v}</title></g>`; }).join("")}
    </svg><div class="dash-axis"><span>${esc(day(days[0] && days[0].day))}</span><span>${esc(day(days[days.length - 1] && days[days.length - 1].day))}</span></div></figure>`;
}

function activityRows(rows, withWho) {
  if (!rows.length) return `<p class="muted" id="dashNoAct">${esc(t("dashNoActivity"))}</p>`;
  return `<div class="table-scroll"><table class="legal dash-table" id="dashActivity"><thead><tr><th scope="col">${esc(t("dashWhen"))}</th>${withWho ? `<th scope="col">${esc(t("dashWho"))}</th>` : ""}<th scope="col">${esc(t("dashWhat"))}</th><th scope="col">${esc(t("dashDetail"))}</th></tr></thead><tbody>
    ${rows.map(r => { const href = refLink(r.kind, r.ref);
      return `<tr><td><bdi>${esc(fmt(r.at))}</bdi></td>${withWho ? `<td>${r.user_id ? `<a href="#dashboard-user-${esc(r.user_id)}"><bdi>${esc(r.email || t("dashDeleted"))}</bdi></a>` : "—"}</td>` : ""}
        <td>${esc(kindLabel(r.kind))}</td><td dir="auto">${esc(r.detail || "")}${href ? ` <a href="${esc(href)}">${esc(t("dashOpen"))}</a>` : ""}</td></tr>`; }).join("")}
  </tbody></table></div>`;
}

export async function routeDash(h) {
  if (h === "dashboard") return viewDashboard();
  return viewUser(h.slice("dashboard-user-".length));
}

async function viewDashboard() {
  if (!(await gate("#dashboard"))) return;
  let o, users, recent;
  try { [o, users, recent] = await Promise.all([X.store.adminOverview(), X.store.adminUsers(), X.store.adminActivity(null, 60)]); }
  catch (e) { console.error(e); X.app.innerHTML = `<div class="empty"><p>${esc(t("dashLoadErr"))}</p></div>`; return; }
  const tile = (id, label, value, sub, cls = "") => `<div class="dash-tile ${cls}" id="${id}"><span>${esc(label)}</span><b>${esc(value)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</div>`;
  const waiting = (o.reports_open || 0) + (o.held || 0) + (o.places_pending || 0);
  const days = o.days || [];
  X.app.innerHTML = `<div class="dash">
    <div class="page-head"><div><h1>${X.icon("shield")} ${esc(t("dashTitle"))}</h1><p>${esc(t("dashSub"))}</p></div></div>
    <div class="dash-grid" id="dashTiles">
      ${tile("tUsers", t("dashAccounts"), o.users, `+${o.users_7d || 0} ${t("dashNew7")}`)}
      ${tile("tActive", t("dashActive7"), o.active_7d, `${o.active_30d || 0} ${t("dashActive30")}`)}
      ${tile("tLost", t("dashLostOpen"), o.lost_open, "", "lost")}
      ${tile("tFound", t("dashFoundOpen"), o.found_open, "", "found")}
      ${tile("tReunited", t("dashReunited"), o.reunited)}
      ${tile("tMsgs", t("dashMessages"), o.messages, `+${o.messages_7d || 0} ${t("dashNew7")}`)}
      ${tile("tSightings", t("dashSightings"), o.sightings)}
      ${tile("tCare", t("dashCare"), o.care_open)}
      ${tile("tAdopt", t("dashAdopt"), o.adopt_open, `${o.adopted || 0} ${t("dashAdopted")}`)}
      ${tile("tRatings", t("dashRatings"), o.ratings)}
      <a class="dash-tile wait${waiting ? " on" : ""}" id="tWaiting" href="#admin"><span>${esc(t("dashWaiting"))}</span><b>${waiting}</b><small>${esc(t("dashWaitingSub"))} · ${esc(t("dashOpenMod"))}</small></a>
    </div>
    <div class="section-head"><div><h2 id="dashChartTitle">${esc(t("dashChartTitle"))}</h2></div></div>
    <div class="dash-charts" aria-labelledby="dashChartTitle">${bars(days, "signups", t("dashSignups"))}${bars(days, "signins", t("dashSignins"))}${bars(days, "posts", t("dashPosts"))}${bars(days, "messages", t("dashMessages"))}</div>
    <details class="dash-days"><summary>${esc(t("dashTable"))}</summary><div class="table-scroll"><table class="legal"><thead><tr><th scope="col">${esc(t("dashDay"))}</th><th scope="col">${esc(t("dashSignups"))}</th><th scope="col">${esc(t("dashSignins"))}</th><th scope="col">${esc(t("dashPosts"))}</th><th scope="col">${esc(t("dashMessages"))}</th></tr></thead>
      <tbody>${days.slice().reverse().map(d => `<tr><td><bdi>${esc(d.day)}</bdi></td><td>${d.signups}</td><td>${d.signins}</td><td>${d.posts}</td><td>${d.messages}</td></tr>`).join("")}</tbody></table></div></details>
    <div class="section-head"><div><h2 id="dashUsersTitle">${esc(t("dashUsers"))} <span class="muted">(${users.length})</span></h2></div></div>
    <label class="dash-search"><span class="lbl">${esc(t("dashSearch"))}</span><input id="dashQ" type="search" dir="auto" autocomplete="off"></label>
    <div class="table-scroll"><table class="legal dash-table" id="dashUsers" aria-labelledby="dashUsersTitle"><thead><tr>
      <th scope="col">${esc(t("dashEmail"))}</th><th scope="col">${esc(t("dashJoined"))}</th><th scope="col">${esc(t("dashLastIn"))}</th><th scope="col">${esc(t("dashDid"))}</th><th scope="col">${esc(t("dashStatus"))}</th></tr></thead><tbody>
      ${users.map(u => `<tr data-email="${esc(String(u.email || "").toLowerCase())}"><td><a href="#dashboard-user-${esc(u.user_id)}"><bdi>${esc(u.email || u.user_id)}</bdi></a></td>
        <td><bdi>${esc(day(u.signed_up))}</bdi></td><td><bdi>${esc(fmt(u.last_sign_in))}</bdi></td>
        <td>${esc(t("dashC_posts"))} ${u.posts} · ${esc(t("dashC_messages_sent"))} ${u.messages_sent} · ${esc(t("dashC_reports_against"))} ${u.reports_against}</td>
        <td>${statusPills(u)}</td></tr>`).join("")}
    </tbody></table></div>
    <div class="section-head"><div><h2>${esc(t("dashRecent"))}</h2><p>${esc(t("dashMsgNote"))}</p></div></div>
    ${activityRows(recent, true)}
  </div>`;
  const q = document.getElementById("dashQ");
  q.oninput = () => { const v = q.value.trim().toLowerCase(); X.app.querySelectorAll("#dashUsers tbody tr").forEach(r => { r.hidden = !!v && !r.dataset.email.includes(v); }); };
}

function statusPills(u) {
  const pills = [];
  if (u.is_admin) pills.push(`<span class="pill">${esc(t("dashAdmin"))}</span>`);
  if (u.blocked) pills.push(`<span class="pill held">${esc(t("dashBlocked"))}</span>`);
  if (!u.accepted_at) pills.push(`<span class="pill soft">${esc(t("dashNoConsent"))}</span>`);
  if (!pills.length) pills.push(`<span class="pill soft">${esc(t("dashActiveSt"))}</span>`);
  return pills.join(" ");
}

async function viewUser(id) {
  if (!(await gate("#dashboard-user-" + id))) return;
  let users, rows;
  try { [users, rows] = await Promise.all([X.store.adminUsers(), X.store.adminActivity(id, 300)]); }
  catch (e) { console.error(e); X.app.innerHTML = `<div class="empty"><p>${esc(t("dashLoadErr"))}</p></div>`; return; }
  const u = users.find(x => x.user_id === id);
  if (!u) { X.app.innerHTML = `<div class="empty"><p>${esc(t("notFound"))}</p><a class="btn" href="#dashboard">${esc(t("dashBack"))}</a></div>`; return; }
  const me = X.store.uid === u.user_id;
  X.app.innerHTML = `<div class="dash">
    <a class="link-arrow back" href="#dashboard">${X.icon("arrow", "ic")} ${esc(t("dashBack"))}</a>
    <div class="page-head"><div><h1>${esc(t("dashUserTitle"))}</h1><p><bdi>${esc(u.email || u.user_id)}</bdi> ${statusPills(u)}</p></div></div>
    <div class="panel"><dl class="dash-facts" id="dashFacts">
      <div><dt>${esc(t("dashJoined"))}</dt><dd><bdi>${esc(fmt(u.signed_up))}</bdi></dd></div>
      <div><dt>${esc(t("dashLastIn"))}</dt><dd><bdi>${esc(fmt(u.last_sign_in))}</bdi></dd></div>
      <div><dt>${esc(t("dashProvider"))}</dt><dd>${esc(u.provider || "—")}</dd></div>
      <div><dt>${esc(t("dashNotice"))}</dt><dd><bdi>${esc(u.accepted_at ? fmt(u.accepted_at) : "—")}</bdi>${u.accepted_at && u.privacy_version ? ` · <bdi class="nowrap">${esc(u.privacy_version)}</bdi>` : ""}</dd></div>
      <div><dt>ID</dt><dd><bdi class="small">${esc(u.user_id)}</bdi></dd></div>
    </dl></div>
    <div class="dash-grid small" id="dashCounts">${COUNT_KEYS.map(k => `<div class="dash-tile"><span>${esc(t("dashC_" + k))}</span><b>${u[k] || 0}</b></div>`).join("")}</div>
    ${me ? "" : `<div class="row" style="margin:12px 0"><button class="btn sm ${u.blocked ? "" : "lost"}" id="dashBlockBtn" type="button">${esc(t(u.blocked ? "dashUnblock" : "dashBlock"))}</button></div>`}
    <div class="section-head"><div><h2>${esc(t("dashDid"))}</h2><p>${esc(t("dashMsgNote"))}</p></div></div>
    ${activityRows(rows, false)}
  </div>`;
  const b = document.getElementById("dashBlockBtn");
  if (b) b.onclick = async () => { try { await X.store.setBlocked(u.user_id, !u.blocked); X.toast(t("saved2")); X.route(); } catch (e) { console.error(e); X.toast(t("errSave")); } };
}
