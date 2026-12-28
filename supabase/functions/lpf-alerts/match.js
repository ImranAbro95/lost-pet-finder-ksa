// Matching: scores how likely a found report is the same animal as a lost report (0-100).
// Simple, explainable rules; photos are always checked by people.
import { RIYADH_DISTRICTS } from "./districts.js";

const COLOR_WORDS = {
  cream: ["cream", "creamy", "beige", "ivory", "off-white", "creamish", "كريمي", "كريم", "بيج", "عاجي", "سكري"],
  white: ["white", "ابيض", "أبيض", "بيضاء", "بيضا", "بيضه", "tuxedo", "تكسيدو", "whitish", "safaid", "safed", "sufaid", "=سفيد"],
  black: ["black", "charcoal", "tuxedo", "اسود", "أسود", "سوداء", "سودا", "كحلي", "فحمي", "تكسيدو", "blackish", "kala", "kaala", "kali", "=كالا", "=كالي"],
  grey: ["grey", "gray", "silver", "blue-grey", "blue", "smoke", "smoky", "smokey", "رمادي", "رماديه", "رمادية", "فضي", "رصاصي", "greyish", "grayish", "gery", "surmai", "=سرمئي", "=خاكستري"],
  brown: ["brown", "chocolate", "tan", "fawn", "caramel", "liver", "cinnamon", "sable", "بني", "بنية", "شوكولاتة", "كراميل", "قهوائي", "قهوه", "brownish", "brwon", "coffee", "bhoora", "bhura", "=بهورا", "=بهوري"],
  orange: ["orange", "ginger", "red", "apricot", "blonde", "برتقالي", "اشقر", "أشقر", "شقراء", "شقرا", "احمر", "أحمر", "حمراء", "حمرا", "عسلي", "مشمشي", "reddish", "orangey", "ginjer", "narangi", "=نارنجي"],
  tabby: ["tabby", "striped", "stripes", "lynx", "mackerel", "brindle", "stripey", "stripy", "dhaari", "=دهاري", "مخطط", "خطوط", "تابي", "نمر"],
  spotted: ["spotted", "spots", "rosettes", "مرقط", "منقط", "بقع"],
  point: ["point", "colourpoint", "colorpoint", "seal", "himalayan", "siamese", "darker face", "dark face", "هملايا", "همالايا", "سيامي", "وجه وأرجل أغمق", "وجه غامق", "أغمق"],
  calico: ["calico", "tortie", "tortoiseshell", "three colours", "three colors", "ثلاثي", "ثلاث الوان", "ثلاثة ألوان", "سلحفائي"],
  golden: ["golden", "gold", "goldish", "yellow", "ذهبي", "اصفر", "صفراء", "صفرا", "sunehra", "sunehri", "=سنهرا", "=سنهري"]
};
const EYE_WORDS = {
  blue: ["blue", "blueish", "neeli", "=نيلي", "ازرق", "أزرق", "زرقاء", "زرق"],
  green: ["green", "greenish", "emerald", "hari", "=سبز", "اخضر", "أخضر", "خضراء", "خضر"],
  yellow: ["yellow", "yellowish", "amber", "honey", "peeli", "=پيلي", "shehad", "=شهد", "gold", "copper", "orange", "اصفر", "أصفر", "صفراء", "صفر", "عسلي", "ذهبي", "نحاسي", "كهرماني"],
  brown: ["brown", "hazel", "بني", "bhoori", "=بهوري"],
  odd: ["odd", "two colours", "two colors", "different", "heterochromia", "مختلفة", "مختلفان", "مختلفتان", "لونين"]
};
const BREED_GROUPS = [
  ["persian", "himalayan", "shirazi", "exotic", "peke", "شيرازي", "هملايا", "همالايا", "فارسي", "بيرشن"],
  ["scottish", "fold", "straight", "سكوتش", "سكوتش فولد", "سكوتش ستريت"],
  ["british", "بريتش", "بريطاني"],
  ["siamese", "سيامي"],
  ["ragdoll", "راغدول", "رادغول", "راجدول"],
  ["maine", "coon", "ماين كون", "مين كون"],
  ["bengal", "بنغال"], ["sphynx", "سفنكس", "سفينكس"], ["angora", "انقورا", "انجورا"],
  ["husky", "هاسكي"], ["german shepherd", "جيرمن", "شيبرد"], ["golden retriever", "retriever", "جولدن"], ["pomeranian", "بومرينيان", "بوميرانيان"],
  ["shih", "شيتزو", "شيه تزو"], ["saluki", "سلوقي"], ["labrador", "لابرادور"], ["poodle", "بودل"], ["maltese", "مالتيز"], ["chihuahua", "شيواوا"],
  ["doberman", "دوبرمان"], ["pitbull", "pit bull", "بيتبول"], ["rottweiler", "روت وايلر", "روتوايلر"], ["cocker", "كوكر"], ["yorkshire", "yorkie", "يوركي", "يوركشاير"]
];

// Diacritics and tatweel are dropped; Urdu/Persian letters are read as their Arabic twins (ی ک ہ ھ ۃ چ), so "أَبْيَض", "ابيـض" and "سفید" are understood.
const norm = s => String(s || "").normalize("NFKC").toLowerCase().replace(/[\u064B-\u065F\u0670\u0640]/g, "")
  .replace(/[ی]/g, "ي").replace(/ک/g, "ك").replace(/[ہھۃ]/g, "ه").replace(/چ/g, "ج")
  .replace(/[إأآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");

// Latin words must match as whole words ("injured" is not "red", "pointy" is not "point"); Arabic words match inside
// longer words, because Arabic joins prefixes and suffixes to the word. Urdu words start with "=": they must match as whole
// words, or short ones are found inside ordinary Arabic ("كالا" in "كالابيض", "شهد" in "مشهد").
const wordTests = new Map();
function hasWord(t, w) {
  let f = wordTests.get(w);
  if (!f) {
    const n = norm(w);
    if (n[0] === "=") { const re = new RegExp("(^|[^\\u0600-\\u06ff])" + n.slice(1) + "([^\\u0600-\\u06ff]|[،؛؟]|$)"); f = t2 => re.test(t2); }
    else if (/[a-z]/.test(n)) { const q = n.replace(/[.*+?^$()|[\]{}\\-]/g, "\\$&"); const re = new RegExp("(^|[^a-z])" + q + "([^a-z]|$)"); f = t2 => re.test(t2); }
    else { // Arabic: the whole word with its usual prefixes (و ب ف ل ك + ال) and endings, so "ابني" is not "بني" and "العسكري" is not "سكري"
      const re = new RegExp("(^|[^\\u0621-\\u064a])[وبفلك]{0,2}(ال|ل)?" + n + "(ي|يه|ه|ها|ات|ين|ون|ا|اء|تين|تان|ان)?([^\\u0621-\\u064a]|$)"); f = t2 => re.test(t2); }
    wordTests.set(w, f);
  }
  return f(t);
}
function tags(text, dict) {
  const t = norm(text), out = new Set();
  for (const [k, words] of Object.entries(dict)) if (words.some(w => hasWord(t, w))) out.add(k);
  return out;
}
// Coat colours only. Colour words that describe the eyes, the nose, something the pet wears ("red collar", "collar is red",
// "طوقه أحمر", "عيون عسلية") or the pet's name ("named Ginger", "اسمه كريم") are dropped before the coat is read.
const WORN = /^(collars?|harness|leash|lead|tags?|bells?|bow|bows|ribbon|bandana|bandanna|scarf|belt|shirt|sweater|jacket|patta|nose)$/;
const EYES_EN = /^(eyes?|eyed|aankh\w*|ankh\w*|انكه\S*)$/;
const PART_AR = /^[وبفل]{0,2}(ال|ل)?(طوق|رسن|حزام|انف|ربطه|قلاده|جرس|وشاح|شريطه|عيون|عين|عينين|عيني)(ه|ها|تها|ته)?$/;
const FILL_AR = /^(لون|لونه|لونها|لونهم|جلد|من|صغير|صغيره|كبيره)$/;
const NAME_CUE = /^(named|called|اسمه|اسمها|واسمه|واسمها|اسم)$/;
const JOIN = /^(and|&|\/|aur|or)$/;
const isColour = w => tags(w, COLOR_WORDS).size > 0 || tags(w, EYE_WORDS).size > 0;
function coatText(text) {
  const w = norm(text).match(/[a-z\u0600-\u060b\u060d-\u061a\u0620-\u06ff]+(?:-[a-z]+)*|[&\/,،.;؛\n]/g) || [], drop = new Set();
  w.forEach((x, i) => {
    const worn = WORN.test(x), eyes = EYES_EN.test(x);
    if (worn || eyes) {
      let j = i - 1;
      while (j >= 0 && /^(leather|little|small|metal)$/.test(w.at(j))) j--;
      while (j >= 0 && isColour(w.at(j))) {
        drop.add(j);
        if (j < 2 || !(w.at(j - 1) === "/" || (worn && JOIN.test(w.at(j - 1))))) break;
        j -= 2;
      }
      if (/^(is|are|colour|color|in)$/.test(w.at(i + 1) || "") && w[i + 2] && isColour(w[i + 2])) drop.add(i + 2);
    } else if (PART_AR.test(x)) {
      let j = i + 1;
      while (j < w.length && FILL_AR.test(w.at(j))) j++;
      if (j < w.length && isColour(w.at(j))) drop.add(j);
    } else if (NAME_CUE.test(x)) drop.add(i + 1);
    else if (x === "name" && /^(is|was)$/.test(w.at(i + 1) || "")) drop.add(i + 2);
  });
  return w.filter((_, i) => !drop.has(i)).join(" ");
}
function coatTags(text) { return tags(coatText(text), COLOR_WORDS); }
// Two or more different eye colours in one text ("one blue one green", "عين زرقاء وعين صفراء") means odd eyes.
function eyeSet(text) {
  const out = tags(text, EYE_WORDS);
  if ([...out].filter(k => k !== "odd").length >= 2) out.add("odd");
  return out;
}
export const colourTags = text => [...coatTags(text)].sort();
export const eyeTags = text => [...eyeSet(text)].sort();
export function breedGroup(text) {
  const t = norm(text);
  for (let i = 0; i < BREED_GROUPS.length; i++) if (BREED_GROUPS.at(i).some(w => hasWord(t, w))) return i;
  return -1;
}

// The city is checked in scoreMatch: the same district name in another city is another place.
// One key per Riyadh district, whatever language or spelling the post used ("Al Yasmin", "Yasmin", "الياسمين", "حي الياسمين").
const dkey = s => norm(s).trim().replace(/^حي\s+/, "").replace(/^(al|an|as|ar|at|ad|ash|az)[\s-]+/, "").replace(/^ال/, "").replace(/[\s-]+/g, "");
const DISTRICT_KEYS = new Map();
for (const [en, ar] of RIYADH_DISTRICTS) { DISTRICT_KEYS.set(dkey(en), dkey(en)); DISTRICT_KEYS.set(dkey(ar), dkey(en)); }
// Common other spellings (B20261203101237).
const DISTRICT_ALIASES = { hiteen: "hittin", hitteen: "hittin", malga: "malqa", olaia: "olaya", olaiya: "olaya", sulaimaniyah: "sulimaniyah",
  sulaimaniya: "sulimaniyah", sulimaniya: "sulimaniyah", narjes: "narjis", nargis: "narjis", nadah: "nada", qurtuba: "qurtubah", qortuba: "qurtubah",
  worood: "wurud", wurood: "wurud", kingabdullah: "kingabdullahdistrict", yasmeen: "yasmin", sahafa: "sahafah", nakhil: "nakheel", rabea: "rabi", rabie: "rabi" };
for (const [a, b] of Object.entries(DISTRICT_ALIASES)) DISTRICT_KEYS.set(a, b);
// UAE and Pakistan (v1.24) areas: English, Arabic/Urdu script and common other spellings share one key.
const MORE_AREAS = [["jumeirah", "جميرا", "jumeira", "جميرة"], ["barsha", "البرشاء", "برشا"], ["deira", "ديرة", "dera"], ["dubaimarina", "دبي مارينا", "marina"],
  ["qusais", "القصيص"], ["mirdif", "مردف", "mirdiff"], ["businessbay", "الخليج التجاري"], ["karama", "الكرامة"], ["jumeirahvillagecircle", "jvc", "قرية جميرا الدائرية"], ["nahda", "النهدة"],
  ["clifton", "كلفتن"], ["dha", "defence", "defense", "dhaphase", "دي إتش إيه", "ڈی ایچ اے", "ڈیفنس"], ["gulshaneiqbal", "gulshaniqbal", "گلشن اقبال"], ["pechs", "p.e.c.h.s", "پی ای سی ایچ ایس"],
  ["northnazimabad", "n.nazimabad", "نارتھ ناظم آباد", "nazimabad"], ["gulistanejauhar", "gulistanejohar", "گلستان جوہر"], ["saddar", "sadar", "صدر"], ["malir", "malircantt", "ملیر"],
  ["gulberg", "gulbergiii", "گلبرگ"], ["modeltown", "ماڈل ٹاؤن"], ["johartown", "جوہر ٹاؤن"], ["bahriatown", "bahria", "بحریہ ٹاؤن"], ["wapdatown", "wapda", "واپڈا ٹاؤن"], ["cantt", "lahorecantt", "کینٹ"]];
for (const words of MORE_AREAS) for (const w of words) {
  const k = dkey(w).replace(/[.\-]/g, "");
  if (!DISTRICT_KEYS.has(k)) DISTRICT_KEYS.set(k, words[0]); // never replace a Riyadh district's key
}
export function districtId(s) { const k = dkey(s).replace(/[.\-]/g, ""); return k ? (DISTRICT_KEYS.get(k) || DISTRICT_KEYS.get(k.replace(/(block|phase|sector)?\d+[a-z]?$/, "")) || k) : ""; }

export function distanceKm(a, b) {
  if (a.lat == null || b.lat == null || a.lng == null || b.lng == null) return null;
  const R = 6371, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

// lost = the lost report, found = the found report. Returns {score, reasons[]} or null when impossible.
export function scoreMatch(lost, found) {
  if (!lost || !found || lost.species !== found.species) return null;
  const reasons = [];
  let s = 0;

  // A pet cannot be found before it was lost (one day of slack for time zones and memory).
  const dl = Date.parse(lost.event_date), df = Date.parse(found.event_date);
  if (!isNaN(dl) && !isNaN(df)) {
    const days = (df - dl) / 864e5;
    if (days < -1) return null;
    // Graded, so a pet found 1 day after the loss ranks above one found 13 days after (B20261125211658).
    const d = days <= 3 ? 10 : days <= 7 ? 8 : days <= 14 ? 6 : days <= 60 ? 3 : 0;
    s += d; if (days <= 14) reasons.push("date");
  }

  // Place.
  const km = distanceKm(lost, found);
  const sameDistrict = lost.district && found.district && (!lost.city || !found.city || lost.city === found.city) && districtId(lost.district) === districtId(found.district);
  if (km != null) {
    const p = km < 2 ? 30 : km < 5 ? 25 : km < 10 ? 18 : km < 25 ? 10 : km < 60 ? 4 : 0;
    s += p; if (p >= 18) reasons.push("near");
  } else if (sameDistrict) { s += 22; reasons.push("near"); }
  else if (lost.city && lost.city === found.city) { s += 8; }

  // Colours (from colours and marks; the breed name is scored separately, so "Golden Retriever" or "Himalayan" adds no colour).
  const lc = coatTags([lost.colors, lost.markings].join(" "));
  const fc = coatTags([found.colors, found.markings].join(" "));
  if (lc.size && fc.size) {
    let shared = 0; lc.forEach(c => { if (fc.has(c)) shared++; });
    const j = shared / (lc.size + fc.size - shared);
    s += Math.round(j * 28); if (j >= 0.5) reasons.push("colour");
    if (shared === 0) s -= 10;
  }

  // Eyes.
  const le = eyeSet(lost.eye_color), fe = eyeSet(found.eye_color);
  if (le.size && fe.size) {
    let same = false; le.forEach(e => { if (fe.has(e)) same = true; });
    if (same) { s += 12; reasons.push("eyes"); } else s -= 12;
  }

  // Sex.
  if (lost.sex !== "unknown" && found.sex !== "unknown") {
    if (lost.sex === found.sex) s += 5; else s -= 15;
  }

  // Breed family.
  const lb = breedGroup(lost.breed), fb = breedGroup(found.breed);
  if (lb >= 0 && fb >= 0) { if (lb === fb) { s += 10; reasons.push("breed"); } else s -= 5; }

  return { score: Math.max(0, Math.min(100, s)), km, reasons };
}

// All candidates of the opposite kind for one case, best first.
export function rankMatches(theCase, candidates, minScore = 20) {
  const out = [];
  for (const other of candidates) {
    if (other.id === theCase.id || other.kind === theCase.kind) continue;
    const r = theCase.kind === "lost" ? scoreMatch(theCase, other) : scoreMatch(other, theCase);
    if (r && r.score >= minScore) out.push({ other, ...r });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 30);
}
