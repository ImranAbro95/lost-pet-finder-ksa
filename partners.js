// Verified partners (v1.47, B20261227215407): invite-only, only the owner invites. Loaded only on the dashboard and invite pages.
export async function drawPartnerAdmin(X) {
  const { app, store, t, esc, icon, toast, route, cfg, shortId, fmtDay, errKind } = X;
  const box = document.createElement("section"); box.className = "panel stack"; box.id = "partnerAdmin"; app.append(box);
  const list = await store.listPartners().catch(() => []);
  box.innerHTML = `<h2>${icon("check")} ${esc(t("partnerAdminTitle"))}</h2><p class="muted">${esc(t("partnerAdminHelp"))}</p>
    <div><button class="btn primary" type="button" id="partnerInviteBtn">${esc(t("partnerInviteBtn"))}</button></div><div id="partnerInviteOut"></div>
    <h3>${esc(t("partnerListTitle"))}</h3>
    <div class="list" id="partnerList">${list.length ? list.map(p => `<div class="msg row" style="justify-content:space-between"><span><b>${esc(p.partner_org || t("partnerBadge"))}</b> · <bdi>${esc(shortId(p.user_id))}</bdi> · ${esc(fmtDay(p.partner_since))}</span>
      <button class="btn sm" type="button" data-endpartner="${esc(p.user_id)}">${esc(t("partnerRemove"))}</button></div>`).join("") : `<p class="muted">${esc(t("partnerNone"))}</p>`}</div>`;
  document.getElementById("partnerInviteBtn").onclick = async () => {
    try {
      const tok = await store.createPartnerInvite(); const link = (cfg.siteUrl ? cfg.siteUrl.replace(/\/$/, "") + "/" : location.origin + location.pathname) + "#partner-" + tok;
      document.getElementById("partnerInviteOut").innerHTML = `<p class="notice">${icon("shield")}<span>${esc(t("partnerInviteMade"))}</span></p>
        <div class="row"><input id="partnerLink" readonly value="${esc(link)}" aria-label="${esc(t("partnerInviteBtn"))}" style="flex:1;min-height:44px" dir="ltr"><button class="btn" type="button" id="partnerCopy">${icon("link")}${esc(t("copyLink"))}</button></div>`;
      document.getElementById("partnerCopy").onclick = async () => { try { await navigator.clipboard.writeText(link); toast(t("copied")); } catch (e) { toast(link); } };
    } catch (e) { console.error(e); toast(errKind(e) === "limit" ? t("partnerTooMany") : t("errSave")); }
  };
  box.querySelectorAll("[data-endpartner]").forEach(b => b.onclick = async () => {
    if (b.dataset.armed !== "1") { b.dataset.armed = "1"; b.textContent = t("partnerRemoveConfirm"); b.classList.add("lost"); return; }
    try { await store.endPartner(b.dataset.endpartner); X.resetBadges(); toast(t("partnerRemoved")); route(); } catch (e) { console.error(e); toast(t("errSave")); }
  });
}
export async function viewPartnerInvite(token, X) {
  const { app, store, t, esc, icon, toast } = X;
  app.innerHTML = `<div class="form-wrap stack" id="partnerAccept"><h1>${esc(t("partnerAcceptTitle"))}</h1><p>${esc(t("partnerAcceptIntro"))}</p>
    <p class="notice">${icon("shield")}<span>${esc(t("partnerAcceptPrivacy"))}</span></p>
    <label><span class="lbl">${esc(t("partnerOrgLabel"))} <small class="opt">${esc(t("optional"))}</small></span><input id="partnerOrg" maxlength="80" dir="auto" autocomplete="organization"><small class="muted">${esc(t("partnerOrgHelp"))}</small></label>
    <p class="err" id="partnerErr" role="alert" hidden></p>
    <div class="row"><button class="btn primary" type="button" id="partnerAcceptBtn">${esc(t("partnerAcceptBtn"))}</button><a class="btn" href="#home">${esc(t("petsCancel"))}</a></div></div>`;
  document.getElementById("partnerAcceptBtn").onclick = async () => {
    const org = document.getElementById("partnerOrg").value.trim(), err = document.getElementById("partnerErr");
    if (org && (X.hasPhone(org) || (X.screenText && X.screenText(org)))) { /* v1.53: screened like a post */ err.textContent = t("partnerOrgBad"); err.hidden = false; return; }
    try { await store.acceptPartnerInvite(token, org); X.resetBadges(); toast(t("partnerWelcome")); location.hash = "#account"; }
    catch (e) { console.error(e); err.textContent = /expired|used/.test(String(e && e.message)) ? t("partnerExpired") : /organisation/.test(String(e && e.message)) ? t("partnerOrgBad") : t("errSave"); err.hidden = false; }
  };
}
