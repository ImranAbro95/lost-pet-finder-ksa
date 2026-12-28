// Lost and found map (v1.46, B20261227215405): loaded only when someone taps "Map" on Lost pets or Found pets.
// v1.46 (B20261227215405, approved by Imran 28 Dec with Compliance's conditions): a Booking.com-style map. Pet-photo pins only for
// posts whose owner left "on the map" on and that have a pin; pins use the stored ~100 m point and the map never zooms past
// street level (16). Zoomed out, posts merge into district bubbles (posts without a pin are counted there, never pinned). The
// list follows the map. The visitor's view and position never leave the browser: the city's posts are filtered here.
const MAP_MAX_ZOOM = 16, MAP_BUBBLE_BELOW = 13;
const districtKey = c => String((c.district || "") + "|" + (c.city || "")).trim().toLowerCase();
export function drawMap(X, box, rows, onView) {
  const { L, t, esc, icon, shown, safeImg, titleOf, ago, placeLine, plural, roundPin, countryById, getCountry } = X;
  if (!window.L) { box.hidden = true; return null; }
  X.killMap();
  const pinned = rows.filter(c => c.on_map === true && typeof c.lat === "number" && typeof c.lng === "number")
    .map(c => ({ ...c, lat: roundPin(c.lat), lng: roundPin(c.lng) }));
  const co = countryById(getCountry());
  const map = X.setActiveMap(L.map(box, { maxZoom: MAP_MAX_ZOOM, zoomControl: true, markerZoomAnimation: false }).setView(pinned[0] ? [pinned[0].lat, pinned[0].lng] : [co.lat, co.lng], 11));
  const live = () => X.activeMap() === map; // the map may be closed (page change) while Leaflet still finishes an animation
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: MAP_MAX_ZOOM, attribution: "&copy; OpenStreetMap contributors" }).addTo(map);
  const pins = L.layerGroup(), bubbles = L.layerGroup(), markers = {};
  pinned.forEach(c => {
    const v = shown(c), ph = safeImg((c.photos || [])[0]);
    const m = L.marker([c.lat, c.lng], { title: titleOf(v), alt: titleOf(v), keyboard: true, riseOnHover: true,
      icon: L.divIcon({ className: "pet-pin " + c.kind, iconSize: [52, 52], iconAnchor: [26, 26],
        html: `<span class="pp" data-pin="${esc(c.id)}">${ph ? `<img src="${esc(ph)}" alt="">` : icon("paw")}</span>` }) });
    const card = document.createElement("div"); card.className = "pin-card";
    card.innerHTML = `${ph ? `<img src="${esc(ph)}" alt="">` : ""}<div><b>${esc(t(c.kind))} · ${esc(ago(c.event_date))}</b><span>${esc(placeLine(v))}</span><a href="#case-${esc(c.id)}">${esc(titleOf(v))}</a></div>`;
    m.bindPopup(card, { maxWidth: 260 });
    m.on("mouseover", () => mark(c.id, true)); m.on("mouseout", () => mark(c.id, false));
    markers[c.id] = m; pins.addLayer(m);
  });
  // District bubbles: every post in the district is counted; the bubble sits at the middle of that district's pins only.
  const groups = {};
  rows.forEach(c => { const k = districtKey(c); (groups[k] = groups[k] || { all: 0, pts: [] }).all++; });
  pinned.forEach(c => groups[districtKey(c)].pts.push([c.lat, c.lng]));
  Object.values(groups).filter(g => g.pts.length).forEach(g => {
    const at = [g.pts.reduce((s, p) => s + p[0], 0) / g.pts.length, g.pts.reduce((s, p) => s + p[1], 0) / g.pts.length];
    const b = L.marker(at, { keyboard: true, title: plural("mapBubble", g.all).replace("{n}", g.all),
      icon: L.divIcon({ className: "pet-bubble", iconSize: [44, 44], iconAnchor: [22, 22], html: `<span>${g.all}</span>` }) });
    b.on("click", () => live() && map.setView(at, 14)); bubbles.addLayer(b);
  });
  const mark = (id, on) => {
    const el = box.querySelector(`[data-pin="${CSS.escape(id)}"]`); if (el) el.classList.toggle("hl", on);
    const card = document.querySelector(`#results a[href="#case-${CSS.escape(id)}"]`); if (card) card.classList.toggle("hl", on);
  };
  let layerOn = null;
  const layers = () => { const want = map.getZoom() < MAP_BUBBLE_BELOW ? "b" : "p"; if (want === layerOn) return; layerOn = want;
    if (want === "b") { map.removeLayer(pins); bubbles.addTo(map); } else { map.removeLayer(bubbles); pins.addTo(map); } };
  const view = () => { if (!live()) return; try { layers(); const bb = map.getBounds(); onView && onView(pinned.filter(c => bb.contains([c.lat, c.lng])), rows.length - pinned.length); } catch (e) { /* map closing */ } };
  map.on("zoomend moveend", view);
  if (pinned.length > 1) map.fitBounds(pinned.map(c => [c.lat, c.lng]), { padding: [30, 30], maxZoom: 14 }); else if (pinned.length) map.setView([pinned[0].lat, pinned[0].lng], 14);
  view();
  return { mark, go: (lat, lng) => live() && map.setView([lat, lng], 14) };
}
