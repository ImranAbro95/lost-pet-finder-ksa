// bench-v3 probes (AI & Data 2026-12-10). Usage: node match-probes-v3.js <match.js>. Invented data only.
import { pathToFileURL } from "node:url";
const M = await import(pathToFileURL(process.argv[2]).href);
const C = M.colourTags, E = M.eyeTags, share = (a, b, f) => { const x = f(a), y = f(b); return x.length && y.length && x.some(t => y.includes(t)); };
const col = [["أَبْيَض", "white"], ["ابيـض", "white"], ["أَسْوَد", "black"], ["رَمَادِي", "grey"], ["بُنِّي", "brown"], ["مُخَطَّط", "tabby"], ["ذَهَبِي", "golden"],
  ["whitish", "أبيض"], ["blackish", "اسود"], ["greyish", "رمادي"], ["grayish", "grey"], ["brownish", "بني"], ["reddish", "ginger"], ["orangey", "برتقالي"], ["stripey", "مخطط"], ["creamish", "beige"], ["goldish", "ذهبي"],
  ["gery", "grey"], ["brwon", "brown"], ["ginjer", "ginger"],
  ["safaid", "white"], ["safed", "أبيض"], ["kala", "black"], ["bhoora", "brown"], ["surmai", "grey"], ["sunehra", "golden"], ["narangi", "orange"],
  ["سفید", "white"], ["کالا", "black"], ["بھورا", "brown"], ["سرمئی", "grey"], ["سنہرا", "golden"], ["نارنجی", "orange"], ["بيچ", "beige"]];
const eye = [["أَزْرَق", "blue"], ["خضـراء", "green"], ["blueish", "blue"], ["greenish", "اخضر"], ["yellowish", "amber"], ["honey", "عسلي"],
  ["neeli", "blue"], ["hari", "green"], ["peeli", "yellow"], ["نیلی", "blue"], ["سبز", "green"], ["پیلی", "yellow"], ["بھوری", "brown"]];
const fp = [["red collar, white", "white"], ["white with kala collar", "white"]];
const dist = [["Jumeirah", "جميرا"], ["Jumeira", "Jumeirah"], ["Deira", "ديرة"], ["Al Barsha", "البرشاء"], ["Mirdif", "مردف"], ["Business Bay", "الخليج التجاري"],
  ["Clifton", "كلفتن"], ["Clifton block 5", "Clifton"], ["DHA", "Defence"], ["DHA Phase 6", "DHA"], ["Gulshan-e-Iqbal", "Gulshan Iqbal"], ["Gulshan-e-Iqbal", "گلشن اقبال"],
  ["PECHS", "P.E.C.H.S"], ["Gulberg", "گلبرگ"], ["Gulberg III", "Gulberg"], ["Model Town", "ماڈل ٹاؤن"], ["Bahria Town", "Bahria"]];
const out = { fail: { colour: [], eye: [], falsePos: [], district: [], city: [] } };
for (const [a, b] of col) if (!share(a, b, C)) out.fail.colour.push(`${a}|${b} -> ${JSON.stringify(C(a))} vs ${JSON.stringify(C(b))}`);
for (const [a, b] of eye) if (!share(a, b, E)) out.fail.eye.push(`${a}|${b} -> ${JSON.stringify(E(a))} vs ${JSON.stringify(E(b))}`);
for (const [a, b] of fp) { const x = C(a), y = C(b); if (x.some(t => !y.includes(t))) out.fail.falsePos.push(`${a} tags ${JSON.stringify(x)}`); }
for (const [a, b] of dist) if (M.districtId(a) !== M.districtId(b)) out.fail.district.push(`${a}=${M.districtId(a)} | ${b}=${M.districtId(b)}`);
// Same district name in two different cities, no pins: must NOT get the 22-point same-district score.
const base = { species: "cat", colors: "white", eye_color: "", breed: "", sex: "unknown", markings: "", event_date: "2026-12-01", lat: null, lng: null };
for (const [d, c1, c2] of [["Al Rawdah", "riyadh", "jeddah"], ["DHA", "karachi", "lahore"], ["Al Nahda", "dubai", "sharjah"], ["Al Aziziyah", "riyadh", "makkah"]]) {
  const r = M.scoreMatch({ ...base, kind: "lost", city: c1, district: d }, { ...base, kind: "found", city: c2, district: d });
  if (r && r.reasons.includes("near")) out.fail.city.push(`${d}: ${c1} vs ${c2} scores 'near' (${r.score})`);
}
out.counts = { colour: `${col.length - out.fail.colour.length}/${col.length}`, eye: `${eye.length - out.fail.eye.length}/${eye.length}`,
  falsePosClean: `${fp.length - out.fail.falsePos.length}/${fp.length}`, district: `${dist.length - out.fail.district.length}/${dist.length}`, otherCityClean: `${4 - out.fail.city.length}/4` };
console.log(JSON.stringify(out, null, 1));
