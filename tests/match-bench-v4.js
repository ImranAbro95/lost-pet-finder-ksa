// Lost Pet Finder - matching benchmark "bench-v4" (AI & Data agent, 2026-12-17). Invented data only.
// Usage: node match-bench-v4.js <path-to-match.js> [seed]
// v4 = v3 generator + the free-text "Special marks" field (empty in v2 and v3): collars, clothes, eye wording, names, ordinary words.
// Focus of v3: what bench-v2 does not cover - UAE and Pakistan posts (v1.24), Roman Urdu / Urdu-script wording, Arabic with
// diacritics and tatweel, informal English ("greyish", "light brown", typos), and pins rounded to 3 decimals (v1.30).
// 5 scenarios x 300 lost posts; each lost post is ranked against 1 true found + 2 look-alike decoys + 20 random found posts.
import { pathToFileURL } from "node:url";
const M = await import(pathToFileURL(process.argv[2]).href);
const SEED = +(process.argv[3] || 20261217);
let st = SEED >>> 0;
const rnd = () => { st = (st + 0x6D2B79F5) >>> 0; let t = st; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];
const chance = p => rnd() < p;
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// Colour words by register: en = plain English, enx = informal English, ar = Arabic, arx = Arabic with diacritics/tatweel/dialect,
// ru = Roman Urdu, ur = Urdu script.
const COL = {
  white: { en: ["white"], enx: ["whitish", "off white-ish", "all white", "snow white"], ar: ["أبيض", "بيضاء"], arx: ["أَبْيَض", "ابيـض", "بيضَاء"], ru: ["safaid", "safed", "sufaid"], ur: ["سفید"] },
  black: { en: ["black"], enx: ["blackish", "jet black", "jet-black"], ar: ["أسود", "سوداء"], arx: ["أَسْوَد", "اسـود", "سوده"], ru: ["kala", "kaala", "kali"], ur: ["کالا", "کالی"] },
  grey: { en: ["grey", "gray"], enx: ["greyish", "grayish", "light grey", "dark gray", "gery"], ar: ["رمادي", "رمادية"], arx: ["رَمَادِي", "رمـادي", "رمادى"], ru: ["surmai", "grey"], ur: ["سرمئی", "خاکستری"] },
  brown: { en: ["brown"], enx: ["brownish", "light brown", "brwon", "coffee"], ar: ["بني", "بنية"], arx: ["بُنِّي", "بنـي", "بنى"], ru: ["bhoora", "bhura", "brown"], ur: ["بھورا", "بھوری"] },
  orange: { en: ["orange", "ginger"], enx: ["reddish", "orangey", "ginger-ish", "ginjer"], ar: ["برتقالي", "أشقر"], arx: ["بُرْتُقَالِي", "اشقـر", "برتقالى"], ru: ["narangi", "orange"], ur: ["نارنجی"] },
  golden: { en: ["golden"], enx: ["goldish", "gold colour"], ar: ["ذهبي"], arx: ["ذَهَبِي", "ذهـبي", "ذهبى"], ru: ["sunehra", "sunehri"], ur: ["سنہرا", "سنہری"] },
  tabby: { en: ["tabby", "striped"], enx: ["stripey", "tiger stripes", "stripy"], ar: ["مخطط"], arx: ["مُخَطَّط", "مخـطط"], ru: ["dhaari daar", "dhariyon wala"], ur: ["دھاری دار"] },
  cream: { en: ["cream", "beige"], enx: ["creamish", "light beige"], ar: ["كريمي", "بيج"], arx: ["كْرِيمِي", "كريـمي", "بيچ"], ru: ["cream"], ur: ["کریم"] }
};
const EYE = {
  blue: { en: ["blue"], enx: ["blueish", "light-blue"], ar: ["أزرق", "زرقاء"], arx: ["أَزْرَق", "زرقـاء", "زرقا"], ru: ["neeli", "neeli aankhein"], ur: ["نیلی", "نیلی آنکھیں"] },
  green: { en: ["green"], enx: ["greenish", "light green"], ar: ["أخضر", "خضراء"], arx: ["أَخْضَر", "خضـراء", "خضرا"], ru: ["hari", "hari aankhein"], ur: ["ہری", "سبز"] },
  yellow: { en: ["yellow", "amber"], enx: ["yellowish", "honey"], ar: ["أصفر", "عسلي"], arx: ["أَصْفَر", "عسـلي", "صفرا"], ru: ["peeli", "shehad jaisi"], ur: ["پیلی", "شہد"] },
  brown: { en: ["brown"], enx: ["brownish", "dark brown"], ar: ["بني", "بنية"], arx: ["بُنِّي", "بنيه", "بنى"], ru: ["bhoori", "brown"], ur: ["بھوری"] }
};
const SPECIES_COLS = { cat: ["white", "black", "grey", "orange", "tabby", "cream"], dog: ["white", "black", "brown", "golden", "cream", "grey"] };
const SPECIES_EYES = { cat: ["blue", "green", "yellow", "yellow"], dog: ["brown", "brown", "yellow", "blue"] };
const BREEDS = { cat: [["Persian", "شيرازي", "persian billi"], ["Siamese", "سيامي", "siamese"], ["British Shorthair", "بريتش", "british"]],
  dog: [["Husky", "هاسكي", "husky"], ["German Shepherd", "جيرمن شيبرد", "german shepherd"], ["Labrador", "لابرادور", "labra"]] };

// Places. Riyadh districts from i18n (EN, AR); UAE and Pakistan areas: [EN, AR, other EN spelling]. Positions invented on a grid.
const { RIYADH_DISTRICTS } = await import(pathToFileURL(process.argv[2].replace(/match\.js$/, "i18n.js")).href);
const AREAS = {
  riyadh: RIYADH_DISTRICTS.map(([en, ar]) => [en, ar, en.replace(/^(Al|An|As|Ar|At|Ad|Ash|Az) /, "")]),
  dubai: [["Jumeirah", "جميرا", "Jumeira"], ["Al Barsha", "البرشاء", "Barsha"], ["Deira", "ديرة", "Dera"], ["Dubai Marina", "دبي مارينا", "Marina"], ["Al Qusais", "القصيص", "Qusais"], ["Mirdif", "مردف", "Mirdiff"], ["Business Bay", "الخليج التجاري", "Business bay"], ["Al Karama", "الكرامة", "Karama"], ["Jumeirah Village Circle", "قرية جميرا الدائرية", "JVC"], ["Al Nahda", "النهدة", "Nahda"]],
  karachi: [["Clifton", "كلفتن", "Clifton block 5"], ["DHA", "دي إتش إيه", "Defence"], ["Gulshan-e-Iqbal", "گلشن اقبال", "Gulshan Iqbal"], ["PECHS", "پی ای سی ایچ ایس", "P.E.C.H.S"], ["North Nazimabad", "نارتھ ناظم آباد", "N. Nazimabad"], ["Gulistan-e-Jauhar", "گلستان جوہر", "Gulistan e Johar"], ["Saddar", "صدر", "Sadar"], ["Malir", "ملیر", "Malir Cantt"]],
  lahore: [["Gulberg", "گلبرگ", "Gulberg III"], ["DHA", "ڈی ایچ اے", "Defence"], ["Model Town", "ماڈل ٹاؤن", "Model town"], ["Johar Town", "جوہر ٹاؤن", "Johar town"], ["Bahria Town", "بحریہ ٹاؤن", "Bahria"], ["Wapda Town", "واپڈا ٹاؤن", "Wapda"], ["Cantt", "کینٹ", "Lahore Cantt"]]
};
const CITY_POS = { riyadh: [24.7, 46.65], dubai: [25.2, 55.27], karachi: [24.86, 67.0], lahore: [31.52, 74.35] };
const areaPos = (city, i) => ({ lat: CITY_POS[city][0] + Math.floor(i / 5) * 0.03, lng: CITY_POS[city][1] + (i % 5) * 0.033 });
const jitter = (p, km) => { const a = rnd() * 2 * Math.PI, r = rnd() * km; return { lat: p.lat + Math.cos(a) * r / 111, lng: p.lng + Math.sin(a) * r / 101 }; };
const r3 = v => Math.round(v * 1000) / 1000;

function animal(species, city) {
  const cols = shuffle([...SPECIES_COLS[species]]).slice(0, 1 + Math.floor(rnd() * 2));
  return { species, city, cols, eye: pick(SPECIES_EYES[species]), sex: pick(["male", "female"]), cc: pick(CC), b: Math.floor(rnd() * 3), a: Math.floor(rnd() * AREAS[city].length) };
}
// "Special marks" text. Owner and finder each write their own; the collar (cc) is one true fact of the animal, other notes are noise.
const CC = [["red", "أحمر"], ["blue", "أزرق"], ["black", "أسود"], ["brown", "بني"], ["gold", "ذهبي"], ["orange", "برتقالي"]];
const MARKS = {
  en: [(c, e) => `wears a ${c} collar`, (c, e) => `${c} collar with a small bell`, (c, e) => `the collar is ${c}`, (c, e) => `${c} harness`, (c, e) => `${c} scarf around the neck`,
    (c, e) => `beautiful ${e} eyes`, (c, e) => `bushy tail, ${e} eyes`, () => "bushy tail", () => "small scar on left ear", () => "his name is Ginger", () => "very friendly, chubby"],
  ar: [(c, e) => `يلبس طوق ${c}`, (c, e) => `طوقه ${c}`, (c, e) => `الطوق لونه ${c}`, (c, e) => `عليه حزام ${c}`, (c, e) => `عيونه ${e}`, (c, e) => `ذيل كثيف وعيون ${e}`,
    () => "ذيل كثيف", () => "جرح صغير في الأذن اليسرى", () => "اسمه كريم", () => "هرب من ابني في الحديقة", () => "أليف جداً"]
};
let nid = 0;
const day = plus => new Date(Date.parse("2026-11-01") + plus * 864e5).toISOString().slice(0, 10);
function marks(a, reg) {
  if (chance(0.25)) return "";
  const ar = /^ar/.test(reg), L = ar ? MARKS.ar : MARKS.en;
  const one = () => pick(L)(a.cc[ar ? 1 : 0], pick(EYE[a.eye][ar ? "ar" : "en"]));
  return chance(0.4) ? one() + (ar ? "، " : ", ") + one() : one();
}
// o: {reg: register for colours/eyes, place: "en"|"ar"|"alt"|"ur", pin: bool, sparse}
function post(kind, a, date, o, areaIdx) {
  const reg = o.reg, sep = /^ar|^ur/.test(reg) ? "، " : ", ";
  const colors = a.cols.map(c => pick(COL[c][reg] || COL[c].en)).join(sep);
  const eye = o.sparse && chance(0.5) ? "" : pick(EYE[a.eye][reg] || EYE[a.eye].en);
  const bw = BREEDS[a.species][a.b];
  const breed = o.sparse && chance(0.6) ? "" : (/^ar/.test(reg) ? bw[1] : /^(ru|ur)$/.test(reg) ? bw[2] : bw[0]);
  const ai = areaIdx != null ? areaIdx : a.a, ar = AREAS[a.city][ai];
  const district = o.place === "ar" ? ar[1] : o.place === "alt" ? ar[2] : ar[0];
  const p = { id: "p" + (++nid), kind, species: a.species, colors, eye_color: eye, breed, sex: o.sparse ? "unknown" : (chance(0.8) ? a.sex : "unknown"),
    markings: marks(a, reg), city: a.city, district, event_date: date, lat: null, lng: null };
  if (o.pin) { const j = jitter(areaPos(a.city, ai), 1.2); p.lat = r3(j.lat); p.lng = r3(j.lng); }
  return p;
}
function decoy(a, type) {
  const d = { ...a, cols: [...a.cols] };
  if (type === 0) { const others = SPECIES_EYES[a.species].filter(e => e !== a.eye); d.eye = pick(others.length ? others : [a.eye]); }
  else if (type === 1) d.a = (a.a + 3 + Math.floor(rnd() * 3)) % AREAS[a.city].length;
  else d.sex = a.sex === "male" ? "female" : "male";
  return d;
}

const SCEN = [
  { name: "T1 UAE/Pakistan, place names EN vs AR/Urdu or other spelling, no pins", n: 300,
    f: () => { const city = pick(["dubai", "karachi", "lahore"]); return [city, { reg: "en", place: "en" }, { reg: chance(0.5) ? "en" : "ar", place: pick(["ar", "alt"]) }]; } },
  { name: "T2 Pakistan, English vs Roman Urdu / Urdu-script wording, no pins", n: 300,
    f: () => { const city = pick(["karachi", "lahore"]); const ur = chance(0.5); return [city, { reg: "en", place: "en" }, { reg: ur ? "ur" : "ru", place: ur ? "en" : pick(["en", "alt"]) }]; } },
  { name: "T3 Riyadh, plain English vs Arabic with diacritics, tatweel, alif maqsura", n: 300,
    f: () => [ "riyadh", { reg: "en", place: "en" }, { reg: "arx", place: "ar" }] },
  { name: "T4 Riyadh, informal English (-ish, light/dark, typos) vs Arabic, pins rounded to 100 m", n: 300,
    f: () => [ "riyadh", { reg: "enx", place: "en", pin: true }, { reg: "ar", place: "ar", pin: true }] },
  { name: "T5 Riyadh, same language, pins rounded to 100 m (control)", n: 300,
    f: () => { const reg = chance(0.5) ? "en" : "ar"; return ["riyadh", { reg, place: reg === "ar" ? "ar" : "en", pin: true }, { reg, place: reg === "ar" ? "ar" : "en", pin: true }]; } }
];

const res = [];
for (const S of SCEN) {
  let top1 = 0, top3 = 0, miss = 0, tie = 0;
  for (let k = 0; k < S.n; k++) {
    const [city, lo, fo] = S.f();
    const a = animal(pick(["cat", "dog"]), city);
    const lostDay = Math.floor(rnd() * 20);
    const lost = post("lost", a, day(lostDay), lo);
    const truth = post("found", a, day(lostDay + Math.floor(rnd() * 6)), fo);
    const cands = [truth];
    for (let t = 0; t < 2; t++) cands.push(post("found", decoy(a, Math.floor(rnd() * 3)), day(lostDay + Math.floor(rnd() * 6)), fo));
    for (let t = 0; t < 20; t++) cands.push(post("found", animal(a.species, city), day(lostDay + Math.floor(rnd() * 10)), { ...fo, reg: chance(0.5) ? fo.reg : lo.reg }));
    shuffle(cands);
    // Same counting as bench-v2: rankMatches order (ties fall in the shuffled order), minScore 20.
    const ranked = M.rankMatches(lost, cands);
    const pos = ranked.findIndex(r => r.other === truth);
    if (pos < 0) { miss++; continue; }
    if (ranked.some((r, j) => j !== pos && r.score === ranked[pos].score)) tie++;
    const rank = pos + 1;
    if (rank === 1) top1++; if (rank <= 3) top3++;
  }
  res.push({ scenario: S.name, n: S.n, top1: +(100 * top1 / S.n).toFixed(1), top3: +(100 * top3 / S.n).toFixed(1), miss: +(100 * miss / S.n).toFixed(1), tieWithTruth: +(100 * tie / S.n).toFixed(1) });
}
const N = res.reduce((a, r) => a + r.n, 0), avg = k => +(res.reduce((a, r) => a + r[k] * r.n, 0) / N).toFixed(1);
console.log(JSON.stringify({ bench: "bench-v4", seed: SEED, scenarios: res, total: { top1: avg("top1"), top3: avg("top3"), miss: avg("miss"), tieWithTruth: avg("tieWithTruth") } }, null, 1));
