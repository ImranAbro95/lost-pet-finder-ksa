// The moderator page (#admin), moved out of app.js in v1.48 so the home page loads less (speed budget).
export async function viewAdmin(X) {
  const { app, drawPartnerAdmin, emptyHtml, esc, icon, lang, loadExtra, needMore, requireAccount, route, shortId, shown, store, t, titleOf, toast, drawMoreAdmin } = X;
  await loadExtra(lang); // v1.46: moderator text lives in the extra language file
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
  try { const n = await store.alertCounts(); const el = document.createElement("p"); el.className = "muted"; el.id = "alertCounts"; // v1.48: counts only (condition f)
    el.textContent = t("alertCounts").replace("{m}", n.match_devices || 0).replace("{h}", n.helpers || 0).replace("{s}", n.sent_7d || 0); app.append(el); } catch (e) { console.error(e); }
  if (p.is_owner) await drawPartnerAdmin(); // v1.47: only the owner (not moderators) invites partners
}
