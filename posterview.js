// The poster maker page (#poster, #poster-<id>), moved out of app.js in v1.48 so the home page loads less (speed budget).
export async function viewPosterMaker(caseId, X) {
  const { BREEDS, PM_KEY, SPECIES, STRINGS, app, caseLink, citiesIn, city, countryOf, defaultCity, districtOpts, esc, icon, lang, needPoster, readDraft, safeImg, shrink, speciesWord, store, t, toast, today, waLink, writeDraft } = X;
  await needPoster(); const { renderPoster, canvasBlob, SIZES } = X.poster();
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
  // v1.49 (owner feedback 28 Dec): several sizes can be ticked; the preview shows the last one ticked, Download and Share give all of them.
  const SIZE_ORDER = ["a4", "a5", "square", "story"];
  const sizesOf = s => { const l = (Array.isArray(s.sizes) ? s.sizes : [s.size]).filter(x => SIZE_ORDER.includes(x)); return l.length ? l : ["a4"]; };
  let previewSize = sizesOf(st).includes(st.size) ? st.size : sizesOf(st)[0];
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
      <p class="help" id="pmSizeHelp">${esc(t("pmSizeHelp"))}</p>
      <div class="chips" id="pmSizes">${[["a4", "sizeA4"], ["a5", "sizeA5"], ["square", "sizeSquare"], ["story", "sizeStory"]].map(([v, k]) => `<label class="chip"><input type="checkbox" name="size" value="${v}"${sizesOf(st).includes(v) ? " checked" : ""}><span>${esc(t(k))}</span></label>`).join("")}</div>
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
    kind: radio("kind"), species: radio("species"), sex: radio("sex"), qr: radio("qr"), size: previewSize, sizes: [...form.querySelectorAll('input[name="size"]:checked')].map(i => i.value), plang: radio("plang"), theme: radio("theme"),
    name: val("name"), breed: val("breed"), colors: val("colors"), eyes: val("eyes"), marks: val("marks"), note: val("note"),
    city: val("city"), district: val("district"), date: val("date"), reward: val("reward"), phone: val("phone"), tear: document.getElementById("pm_tear").checked,
  });
  let current = null, seq = 0, timer = null;
  const fileName = (v, size) => `poster-${v.kind}-${(v.name || speciesWord(v.species)).replace(/[^\p{L}\p{N}]+/gu, "-").slice(0, 30)}${size ? "-" + size : ""}.png`.toLowerCase();
  form.querySelectorAll('input[name="size"]').forEach(i => i.addEventListener("change", () => {
    const on = [...form.querySelectorAll('input[name="size"]:checked')].map(x => x.value);
    if (!on.length) { i.checked = true; previewSize = i.value; return; } // at least one size stays ticked
    previewSize = i.checked ? i.value : (on.includes(previewSize) ? previewSize : on[0]);
  }));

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
    current = { cv, v, d };
    const n = v.sizes.length, dl = document.getElementById("pmDl");
    dl.lastChild.textContent = n > 1 ? t("pmDownloadN").replace("{n}", n) : t("pmDownload");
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
  document.getElementById("pmReset").onclick = () => { try { localStorage.removeItem(PM_KEY); } catch (e) { /* optional */ } photos = []; viewPosterMaker(caseId, X); };

  // Every ticked size as {name, blob}; the previewed one is reused, the others are drawn now.
  async function allBlobs() {
    if (!current) await draw();
    const { v, d } = current, out = [];
    for (const size of SIZE_ORDER.filter(s => v.sizes.includes(s))) {
      const cv = size === v.size ? current.cv : await renderPoster(d, { size, lang: v.plang, theme: v.theme, tear: v.tear && (size === "a4" || size === "a5") }, STRINGS);
      const blob = await canvasBlob(cv); if (blob) out.push({ name: fileName(v, v.sizes.length > 1 ? size : ""), blob });
    }
    return out;
  }
  document.getElementById("pmDl").onclick = async () => {
    const files = await allBlobs(); if (!files.length) { toast(t("errSave")); return; }
    for (const [i, f] of files.entries()) {
      if (i) await new Promise(r => setTimeout(r, 400)); // browsers allow several downloads when they are a moment apart
      const a = document.createElement("a"); a.href = URL.createObjectURL(f.blob); a.download = f.name;
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }
    if (files.length > 1) toast(t("pmDownloadedN").replace("{n}", files.length));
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
    const files = (await allBlobs()).map(f => new File([f.blob], f.name, { type: "image/png" })); if (!files.length) return;
    // Share all sizes when the phone allows several files, otherwise the previewed one.
    const pick = files.length > 1 && navigator.canShare && navigator.canShare({ files }) ? files : [files.find(f => f.name.includes("-" + current.v.size + ".")) || files[0]];
    try { await navigator.share({ files: pick, text: c ? caseLink(c.id) : "" }); } catch (e) { /* cancelled */ }
  };
  drawThumbs();
  await draw();
}
