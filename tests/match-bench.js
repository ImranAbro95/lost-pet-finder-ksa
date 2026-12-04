// Lost Pet Finder KSA - matching benchmark (AI & Data agent). Invented data only.
// Usage: node tests/match-bench.js match.js [seed]   (i18n.js is read from the same folder as match.js)
// Generator "bench-v2": seed 20261203, 5 scenarios x 300 lost posts; each lost post is ranked against
// 1 true found + 2 look-alike decoys + 20 random found posts (23 candidates), candidate order shuffled.
import { pathToFileURL } from "node:url";
import path from "node:path";
const M = await import(pathToFileURL(process.argv[2]).href);
const SEED = +(process.argv[3] || 20261203);

let st = SEED >>> 0;
const rnd = () => { st = (st + 0x6D2B79F5) >>> 0; let t = st; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];
const chance = p => rnd() < p;
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// Words real people type (wider than match.js on purpose).
const COL = {
  cream: [["cream", "beige", "off-white", "ivory", "cream / beige"], ["كريمي", "بيج", "سكري", "كريمي / بيج", "عاجي"]],
  white: [["white", "snow white", "all white"], ["أبيض", "بيضاء", "ابيض ثلجي", "أبيض بالكامل"]],
  black: [["black", "jet black", "all black"], ["أسود", "سوداء", "فحمي", "سودا"]],
  grey: [["grey", "gray", "silver", "blue", "smoky grey"], ["رمادي", "رصاصي", "فضي", "رمادية", "رمادي فاتح"]],
  brown: [["brown", "chocolate", "tan", "dark brown"], ["بني", "بنية", "شوكولاتة", "بني غامق", "قهوائي"]],
  orange: [["orange", "ginger", "red", "orange / ginger"], ["برتقالي", "أشقر", "شقراء", "برتقالي / أشقر", "برتقالية"]],
  tabby: [["tabby", "striped", "striped (tabby)", "mackerel tabby"], ["مخطط", "مخططة", "تابي", "خطوط"]],
  point: [["darker face and paws", "colorpoint", "seal point"], ["وجه وأرجل أغمق", "وجه غامق"]],
  calico: [["calico", "tortoiseshell", "three colours", "tortie"], ["ثلاثة ألوان", "ثلاثي", "سلحفائي", "ثلاث ألوان"]],
  golden: [["golden", "gold"], ["ذهبي", "ذهبية"]]
};
const CHIP = { cream: ["cream / beige", "كريمي / بيج"], white: ["white", "أبيض"], black: ["black", "أسود"], grey: ["grey", "رمادي"], brown: ["brown", "بني"],
  orange: ["orange / ginger", "برتقالي / أشقر"], tabby: ["striped (tabby)", "مخطط"], point: ["darker face and paws", "وجه وأرجل أغمق"], calico: ["three colours", "ثلاثة ألوان"], golden: ["golden", "ذهبي"] };
const EYE = {
  blue: [["blue", "light blue", "sky blue"], ["أزرق", "زرقاء", "زرق"]],
  green: [["green", "emerald green"], ["أخضر", "خضراء", "خضر"]],
  yellow: [["yellow / amber", "amber", "yellow", "copper"], ["أصفر / عسلي", "عسلي", "أصفر", "صفراء"]],
  brown: [["brown", "hazel"], ["بني", "بنية"]],
  odd: [["two different colours", "odd eyes"], ["لونان مختلفان", "عيون مختلفة"]]
};
const EYE_CHIP = { blue: ["blue", "أزرق"], green: ["green", "أخضر"], yellow: ["yellow / amber", "أصفر / عسلي"], brown: ["brown", "بني"], odd: ["two different colours", "لونان مختلفان"] };
const CAT_BREEDS = [
  { k: "persian", w: [["Persian", "Shirazi", "Himalayan"], ["شيرازي", "فارسي", "هملايا"]], cols: ["white", "cream", "grey", "orange", "point"] },
  { k: "scottish", w: [["Scottish Fold", "Scottish Straight"], ["سكوتش فولد", "سكوتش"]], cols: ["grey", "cream", "white", "tabby"] },
  { k: "british", w: [["British Shorthair", "British"], ["بريتش شورت هير", "بريطاني"]], cols: ["grey", "cream", "golden"] },
  { k: "siamese", w: [["Siamese"], ["سيامي"]], cols: ["point", "cream"] },
  { k: "ragdoll", w: [["Ragdoll"], ["راغدول"]], cols: ["point", "white", "cream"] },
  { k: "bengal", w: [["Bengal"], ["بنغالي"]], cols: ["orange", "tabby", "brown"] },
  { k: "baladi", w: [["Baladi", "mixed", "street cat"], ["بلدي", "شارع", "مكس"]], cols: ["tabby", "orange", "white", "black", "calico", "grey"] }
];
const DOG_BREEDS = [
  { k: "husky", w: [["Husky", "Siberian Husky"], ["هاسكي"]], cols: ["grey", "white", "black"] },
  { k: "gsd", w: [["German Shepherd"], ["جيرمن شيبرد", "شيبرد"]], cols: ["black", "brown"] },
  { k: "golden", w: [["Golden Retriever"], ["جولدن ريتريفر", "جولدن"]], cols: ["golden", "cream"] },
  { k: "pom", w: [["Pomeranian"], ["بومرينيان", "بوميرانيان"]], cols: ["orange", "white", "cream"] },
  { k: "shih", w: [["Shih Tzu"], ["شيتزو", "شيه تزو"]], cols: ["white", "brown", "golden"] },
  { k: "saluki", w: [["Saluki"], ["سلوقي"]], cols: ["cream", "white", "black"] },
  { k: "maltese", w: [["Maltese"], ["مالتيز"]], cols: ["white"] },
  { k: "mixed", w: [["mixed", "Baladi"], ["بلدي", "مكس"]], cols: ["brown", "black", "white", "cream"] }
];
const EYES_BY = { cat: ["blue", "green", "yellow", "yellow", "odd"], dog: ["brown", "brown", "blue", "yellow"] };

// Districts on an invented 3 km grid (positions are invented; only relative distance matters).
const { RIYADH_DISTRICTS } = await import(pathToFileURL(path.join(path.dirname(path.resolve(process.argv[2])), "i18n.js")).href);
const D = RIYADH_DISTRICTS.map(([en, ar], i) => ({ en, ar, lat: 24.6 + Math.floor(i / 9) * 0.027, lng: 46.55 + (i % 9) * 0.03 }));
const districtText = (d, ar) => ar ? (chance(0.3) ? "حي " + d.ar : d.ar)
  : pick([d.en, d.en.replace(/^(Al|An|As|Ar|At|Ad|Ash|Az) /, ""), d.en.toLowerCase().replace(" ", "-")]);
const jitter = (p, km) => { const a = rnd() * 2 * Math.PI, r = rnd() * km; return { lat: +(p.lat + Math.cos(a) * r / 111).toFixed(5), lng: +(p.lng + Math.sin(a) * r / 101).toFixed(5) }; };
const day = (base, plus) => new Date(Date.parse(base) + plus * 864e5).toISOString().slice(0, 10);

function animal(species) {
  const b = pick(species === "cat" ? CAT_BREEDS : DOG_BREEDS);
  const cols = shuffle([...b.cols]).slice(0, 1 + Math.floor(rnd() * Math.min(2, b.cols.length)));
  return { species, breed: b, cols, eye: pick(EYES_BY[species]), sex: pick(["male", "female"]), d: Math.floor(rnd() * D.length) };
}
// Render one post. o: {ar, chips, pin, sparse}
let nid = 0;
function post(kind, a, date, o, at) {
  const L = o.ar ? 1 : 0, sep = o.ar ? "، " : ", ";
  const colors = a.cols.map(c => o.chips ? CHIP[c][L] : pick(COL[c][L])).join(sep);
  const eye = o.sparse && chance(0.6) ? "" : (o.chips ? EYE_CHIP[a.eye][L] : pick(EYE[a.eye][L]));
  const breed = o.sparse && chance(0.6) ? "" : pick(a.breed.w[L]);
  const sex = o.sparse ? (chance(0.7) ? "unknown" : a.sex) : (chance(0.8) ? a.sex : "unknown");
  const d = D[at != null ? at : a.d];
  const p = { id: "p" + (++nid), kind, species: a.species, colors, eye_color: eye, breed, sex, markings: "", city: "riyadh",
    district: districtText(d, o.ar), event_date: date, lat: null, lng: null };
  if (o.pin) { Object.assign(p, jitter(d, 1.2)); if (process.env.ROUND) { p.lat = +p.lat.toFixed(+process.env.ROUND); p.lng = +p.lng.toFixed(+process.env.ROUND); } }
  return p;
}

const SCEN = [
  { name: "S1 same language, pins", n: 300, f: () => { const ar = chance(0.5); return [{ ar, pin: true }, { ar, pin: true }]; } },
  { name: "S2 same language, no pins", n: 300, f: () => { const ar = chance(0.5); return [{ ar }, { ar }]; } },
  { name: "S3 cross language, no pins", n: 300, f: () => { const ar = chance(0.5); return [{ ar }, { ar: !ar }]; } },
  { name: "S4 cross language, pins, sparse found", n: 300, f: () => { const ar = chance(0.5); return [{ ar, pin: true }, { ar: !ar, pin: true, sparse: true }]; } },
  { name: "S5 wizard chips, mixed", n: 300, f: () => { const pin = chance(0.5); return [{ ar: chance(0.5), chips: true, pin }, { ar: chance(0.5), chips: true, pin }]; } }
];

function decoy(a, type) {
  const d = { ...a, cols: [...a.cols] };
  if (type === 0) d.eye = pick(EYES_BY[a.species].filter(e => e !== a.eye));           // same look, other eyes
  else if (type === 1) d.sex = a.sex === "male" ? "female" : "male";                       // other sex
  else if (type === 2) d.d = (a.d + 1 + Math.floor(rnd() * 3)) % D.length;                // nearby other district
  else { const pool = (a.species === "cat" ? CAT_BREEDS : DOG_BREEDS).filter(b => b.k !== a.breed.k && b.cols.some(c => a.cols.includes(c))); if (pool.length) d.breed = pick(pool); else d.eye = pick(EYES_BY[a.species].filter(e => e !== a.eye)); }
  return d;
}

const results = [];
const misses = [];
for (const sc of SCEN) {
  let top1 = 0, top3 = 0, miss = 0, ties = 0;
  for (let i = 0; i < sc.n; i++) {
    const species = chance(0.7) ? "cat" : "dog";
    const a = animal(species);
    const [lo, fo] = sc.f();
    const base = day("2026-09-01", Math.floor(rnd() * 80));
    const lost = post("lost", a, base, lo);
    const truth = post("found", a, day(base, Math.floor(rnd() * 15)), fo);
    const cands = [truth];
    for (let k = 0; k < 2; k++) cands.push(post("found", decoy(a, Math.floor(rnd() * 4)), day(base, Math.floor(rnd() * 21)), sc.f()[1]));
    for (let k = 0; k < 20; k++) { const r = animal(chance(0.7) ? "cat" : "dog"); r.species = species; cands.push(post("found", r, day(base, -10 + Math.floor(rnd() * 70)), sc.f()[1])); }
    shuffle(cands);
    const ranked = M.rankMatches(lost, cands);
    const pos = ranked.findIndex(r => r.other.id === truth.id);
    if (pos === 0) top1++; if (pos >= 0 && pos < 3) top3++; if (pos < 0) miss++;
    if (pos >= 0 && ranked.some((r, j) => j !== pos && r.score === ranked[pos].score)) ties++;
    if (pos !== 0 && misses.length < 400) misses.push({ sc: sc.name, pos, lost, truth, best: ranked[0] && ranked[0].other, ts: pos >= 0 ? ranked[pos].score : M.scoreMatch(lost, truth)?.score, bs: ranked[0] && ranked[0].score });
  }
  results.push({ scenario: sc.name, n: sc.n, top1: +(100 * top1 / sc.n).toFixed(1), top3: +(100 * top3 / sc.n).toFixed(1), miss: +(100 * miss / sc.n).toFixed(1), tieWithTruth: +(100 * ties / sc.n).toFixed(1) });
}
const N = results.reduce((s, r) => s + r.n, 0);
const tot = k => +(results.reduce((s, r) => s + r[k] * r.n, 0) / N).toFixed(1);
console.log(JSON.stringify({ generator: "bench-v2", seed: SEED, lost: N, candidates: 23, results, total: { top1: tot("top1"), top3: tot("top3"), miss: tot("miss"), tieWithTruth: tot("tieWithTruth") } }, null, 1));
if (process.env.MISSES) for (const m of misses.slice(0, +process.env.MISSES)) console.log(JSON.stringify(m));
