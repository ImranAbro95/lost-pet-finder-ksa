#!/usr/bin/env node
// Refresh vets.json (the list of vet clinics, animal hospitals and pet shops on the "Vets & health" page) from OpenStreetMap.
// Run by a PERSON with internet access, about once a month, from the repository folder:
//     node scripts/vets-refresh.mjs            (writes ./vets.json next to index.html)
//     node scripts/vets-refresh.mjs --dry-run  (prints a summary, writes nothing)
// Needs Node 18 or newer (built-in fetch). It makes ONE request to the free Overpass API for all of Saudi Arabia
// (amenity=veterinary, shop=pet, healthcare=veterinary). The website itself NEVER calls Overpass: it only reads vets.json.
// Data © OpenStreetMap contributors, available under the Open Database Licence (ODbL 1.0): https://www.openstreetmap.org/copyright
// The site shows "© OpenStreetMap contributors" wherever these places appear; keep that line if you change the page.
// Only places with a name are kept, and only the fields the page shows, so the file stays small (the script refuses
// to write more than 300 KB). Then commit vets.json (GitHub) and the site uses it after the next deploy.
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ENDPOINT = "https://overpass-api.de/api/interpreter";
const QUERY = `[out:json][timeout:180];
area["ISO3166-1"="SA"][admin_level=2]->.sa;
(
  nwr["amenity"="veterinary"](area.sa);
  nwr["shop"="pet"](area.sa);
  nwr["healthcare"="veterinary"](area.sa);
);
out center tags;`;
const MAX_BYTES = 300 * 1024;
// City ids used by the site (i18n.js CITIES); the nearest centre within 45 km gives the id, otherwise its own city name.
const CITIES = [["riyadh", 24.7136, 46.6753], ["diriyah", 24.7367, 46.5753], ["kharj", 24.1556, 47.312], ["jeddah", 21.5433, 39.1728], ["makkah", 21.3891, 39.8579],
  ["madinah", 24.5247, 39.5692], ["dammam", 26.4207, 50.0888], ["khobar", 26.2172, 50.1971], ["dhahran", 26.2361, 50.0393], ["qassim", 26.3592, 43.9818],
  ["taif", 21.2854, 40.4183], ["abha", 18.2465, 42.5117], ["tabuk", 28.3835, 36.5662], ["hail", 27.5114, 41.7208]];
const km = (a, b, c, d) => { const r = x => x * Math.PI / 180; const h = Math.sin(r(c - a) / 2) ** 2 + Math.cos(r(a)) * Math.cos(r(c)) * Math.sin(r(d - b) / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
const clean = (s, n) => (s == null ? "" : String(s)).replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);

function toPlace(el) {
  const g = el.tags || {}, lat = el.lat ?? (el.center && el.center.lat), lng = el.lon ?? (el.center && el.center.lon);
  const name = clean(g.name || g["name:en"] || g["name:ar"], 120);
  if (!name || !isFinite(lat) || !isFinite(lng) || lat < 10 || lat > 35 || lng < 30 || lng > 60) return null;
  const nameAr = clean(g["name:ar"], 120);
  const type = g.shop === "pet" ? "petshop" : /hospital|مستشفى/i.test(`${g.name || ""} ${g["name:en"] || ""} ${g["name:ar"] || ""}`) ? "hospital" : "vet";
  let best = null; for (const [id, a, b] of CITIES) { const d = km(lat, lng, a, b); if (d < 45 && (!best || d < best.d)) best = { id, d }; }
  const p = { id: `osm-${el.type}-${el.id}`, name, type, city: best ? best.id : clean(g["addr:city:en"] || g["addr:city"], 60),
    district: clean(g["addr:suburb"] || g["addr:district"] || g["addr:neighbourhood"] || g["addr:quarter"], 80),
    lat: +(+lat).toFixed(5), lng: +(+lng).toFixed(5), source: "osm" };
  if (nameAr && nameAr !== name) p.name_ar = nameAr;
  const phone = clean(g.phone || g["contact:phone"], 60).split(/[;,]/)[0].replace(/[^0-9+ ()-]/g, "").trim().slice(0, 30);
  if (phone) p.phone = phone;
  const hours = clean(g.opening_hours, 120);
  if (hours) p.hours = hours;
  if (hours === "24/7") p.open24 = true;
  return p;
}

async function main() {
  const dry = process.argv.includes("--dry-run");
  console.log("Asking Overpass for vets, animal hospitals and pet shops in Saudi Arabia (one request)…");
  const res = await fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "LostPetFinderKSA-vets-refresh/1.0" },
    body: "data=" + encodeURIComponent(QUERY) });
  if (!res.ok) throw new Error(`Overpass answered ${res.status}. Wait a few minutes and try again (it is a free shared service).`);
  const data = await res.json();
  const seen = new Set();
  const places = (data.elements || []).map(toPlace).filter(p => p && !seen.has(p.id) && seen.add(p.id)).sort((a, b) => a.id.localeCompare(b.id));
  const note = { _attribution: "Data © OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright", _generated: new Date().toISOString().slice(0, 10), _count: places.length };
  const out = "[" + [note, ...places].map(x => JSON.stringify(x)).join(",\n") + "]\n";
  const bytes = Buffer.byteLength(out);
  console.log(`${places.length} places (${places.filter(p => p.type === "vet").length} vets, ${places.filter(p => p.type === "hospital").length} hospitals, ${places.filter(p => p.type === "petshop").length} pet shops, ${places.filter(p => p.open24).length} open 24/7); ${Math.round(bytes / 1024)} KB.`);
  if (bytes > MAX_BYTES) throw new Error("The file would be larger than 300 KB. Nothing was written; ask the CTO to trim the fields.");
  if (dry) { console.log("Dry run: nothing written."); return; }
  const target = join(dirname(fileURLToPath(import.meta.url)), "..", "vets.json");
  writeFileSync(target, out);
  console.log("Wrote " + target + ". Commit it to GitHub. Data © OpenStreetMap contributors.");
}
main().catch(e => { console.error("Failed: " + e.message); process.exit(1); });
