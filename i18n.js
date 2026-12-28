// Shared language helpers. The text itself is in i18n-en.js and i18n-ar.js (v1.41, B20261214195307): the page loads only the
// visitor's language, and the other one once, when they switch. Add a key in BOTH files when you add text to the site.
// STRINGS fills in as languages load: call loadLang(lang) (or loadAll()) before reading STRINGS[lang].
export const STRINGS = {};
// Colour and eye chip words in both languages, always loaded: a post written in one language is shown in the other (v1.40).
export const CHIP_WORDS = {
 "en": {
  "cCream": "cream / beige",
  "cWhite": "white",
  "cBlack": "black",
  "cGrey": "grey",
  "cBrown": "brown",
  "cOrange": "orange / ginger",
  "cTabby": "striped (tabby)",
  "cPoint": "darker face and paws",
  "cCalico": "three colours",
  "cGolden": "golden",
  "eBlue": "blue",
  "eGreen": "green",
  "eYellow": "yellow / amber",
  "eBrown": "brown",
  "eOdd": "two different colours"
 },
 "ar": {
  "cCream": "كريمي / بيج",
  "cWhite": "أبيض",
  "cBlack": "أسود",
  "cGrey": "رمادي",
  "cBrown": "بني",
  "cOrange": "برتقالي / أشقر",
  "cTabby": "مخطط",
  "cPoint": "وجه وأرجل أغمق",
  "cCalico": "ثلاثة ألوان",
  "cGolden": "ذهبي",
  "eBlue": "أزرق",
  "eGreen": "أخضر",
  "eYellow": "أصفر / عسلي",
  "eBrown": "بني",
  "eOdd": "لونان مختلفان"
 }
};
const LOADERS = { en: () => import("./i18n-en.js"), ar: () => import("./i18n-ar.js") };
const pending = {};
export function loadLang(l) {
  l = l === "ar" ? "ar" : "en";
  if (STRINGS[l]) return Promise.resolve(STRINGS[l]);
  return pending[l] || (pending[l] = LOADERS[l]().then(m => (STRINGS[l] = Object.assign({}, m.default, CHIP_WORDS[l]))));
}
// v1.44: text for pages off the home page (My pets, collar tags, the owner's guide, poster maker, admin dashboard) is in
// i18n-en-more.js / i18n-ar-more.js; those pages call loadExtra(lang) first.
const EXTRA = { en: () => import("./i18n-en-more.js"), ar: () => import("./i18n-ar-more.js") };
const pendingX = {};
export function loadExtra(l) {
  l = l === "ar" ? "ar" : "en";
  return pendingX[l] || (pendingX[l] = Promise.all([loadLang(l), EXTRA[l]()]).then(([S, m]) => { Object.assign(S, m.default); return S; }));
}
export const loadAll = () => Promise.all([loadExtra("en"), loadExtra("ar")]).then(() => STRINGS);

// v1.24 Countries (owner request 2026-12-05: Saudi Arabia, UAE, Pakistan). Each city belongs to one country; posts are
// listed and matched only within the visitor's chosen country. "tz" lets us guess the country from the device's time zone
// (no location or IP is used). "dial" is the phone country code used for WhatsApp links.
export const COUNTRIES = [
  { id: "sa", en: "Saudi Arabia", ar: "السعودية", short: { en: "Saudi", ar: "السعودية" }, dial: "966", tz: ["Asia/Riyadh"], lat: 24.7136, lng: 46.6753, other: "other" },
  { id: "ae", en: "United Arab Emirates", ar: "الإمارات", short: { en: "UAE", ar: "الإمارات" }, dial: "971", tz: ["Asia/Dubai"], lat: 25.2048, lng: 55.2708, other: "other-ae" },
  { id: "pk", en: "Pakistan", ar: "باكستان", short: { en: "Pakistan", ar: "باكستان" }, dial: "92", tz: ["Asia/Karachi"], lat: 24.8607, lng: 67.0011, other: "other-pk" }
];

export const CITIES = [
  { id: "riyadh", en: "Riyadh", ar: "الرياض", country: "sa", lat: 24.7136, lng: 46.6753 },
  { id: "diriyah", en: "Ad Diriyah", ar: "الدرعية", country: "sa", lat: 24.7367, lng: 46.5753 },
  { id: "kharj", en: "Al-Kharj", ar: "الخرج", country: "sa", lat: 24.1556, lng: 47.3120 },
  { id: "jeddah", en: "Jeddah", ar: "جدة", country: "sa", lat: 21.5433, lng: 39.1728 },
  { id: "makkah", en: "Makkah", ar: "مكة المكرمة", country: "sa", lat: 21.3891, lng: 39.8579 },
  { id: "madinah", en: "Madinah", ar: "المدينة المنورة", country: "sa", lat: 24.5247, lng: 39.5692 },
  { id: "dammam", en: "Dammam", ar: "الدمام", country: "sa", lat: 26.4207, lng: 50.0888 },
  { id: "khobar", en: "Al Khobar", ar: "الخبر", country: "sa", lat: 26.2172, lng: 50.1971 },
  { id: "dhahran", en: "Dhahran", ar: "الظهران", country: "sa", lat: 26.2361, lng: 50.0393 },
  { id: "qassim", en: "Buraydah / Qassim", ar: "بريدة / القصيم", country: "sa", lat: 26.3592, lng: 43.9818 },
  { id: "taif", en: "Taif", ar: "الطائف", country: "sa", lat: 21.2854, lng: 40.4183 },
  { id: "abha", en: "Abha", ar: "أبها", country: "sa", lat: 18.2465, lng: 42.5117 },
  { id: "tabuk", en: "Tabuk", ar: "تبوك", country: "sa", lat: 28.3835, lng: 36.5662 },
  { id: "hail", en: "Hail", ar: "حائل", country: "sa", lat: 27.5114, lng: 41.7208 },
  { id: "other", en: "Other city", ar: "مدينة أخرى", country: "sa", lat: 24.7136, lng: 46.6753 },
  { id: "dubai", en: "Dubai", ar: "دبي", country: "ae", lat: 25.2048, lng: 55.2708 },
  { id: "abudhabi", en: "Abu Dhabi", ar: "أبوظبي", country: "ae", lat: 24.4539, lng: 54.3773 },
  { id: "sharjah", en: "Sharjah", ar: "الشارقة", country: "ae", lat: 25.3463, lng: 55.4209 },
  { id: "alain", en: "Al Ain", ar: "العين", country: "ae", lat: 24.2075, lng: 55.7447 },
  { id: "ajman", en: "Ajman", ar: "عجمان", country: "ae", lat: 25.4052, lng: 55.5136 },
  { id: "rak", en: "Ras Al Khaimah", ar: "رأس الخيمة", country: "ae", lat: 25.8007, lng: 55.9762 },
  { id: "fujairah", en: "Fujairah", ar: "الفجيرة", country: "ae", lat: 25.1288, lng: 56.3265 },
  { id: "uaq", en: "Umm Al Quwain", ar: "أم القيوين", country: "ae", lat: 25.5647, lng: 55.5552 },
  { id: "other-ae", en: "Other city", ar: "مدينة أخرى", country: "ae", lat: 25.2048, lng: 55.2708 },
  { id: "karachi", en: "Karachi", ar: "كراتشي", country: "pk", lat: 24.8607, lng: 67.0011 },
  { id: "lahore", en: "Lahore", ar: "لاهور", country: "pk", lat: 31.5204, lng: 74.3587 },
  { id: "islamabad", en: "Islamabad", ar: "إسلام آباد", country: "pk", lat: 33.6844, lng: 73.0479 },
  { id: "rawalpindi", en: "Rawalpindi", ar: "راولبندي", country: "pk", lat: 33.5651, lng: 73.0169 },
  { id: "faisalabad", en: "Faisalabad", ar: "فيصل آباد", country: "pk", lat: 31.4504, lng: 73.1350 },
  { id: "multan", en: "Multan", ar: "ملتان", country: "pk", lat: 30.1575, lng: 71.5249 },
  { id: "peshawar", en: "Peshawar", ar: "بيشاور", country: "pk", lat: 34.0151, lng: 71.5249 },
  { id: "quetta", en: "Quetta", ar: "كويتا", country: "pk", lat: 30.1798, lng: 66.9750 },
  { id: "hyderabad-pk", en: "Hyderabad", ar: "حيدر آباد", country: "pk", lat: 25.3960, lng: 68.3578 },
  { id: "sialkot", en: "Sialkot", ar: "سيالكوت", country: "pk", lat: 32.4945, lng: 74.5229 },
  { id: "gujranwala", en: "Gujranwala", ar: "غوجرانوالا", country: "pk", lat: 32.1877, lng: 74.1945 },
  { id: "other-pk", en: "Other city", ar: "مدينة أخرى", country: "pk", lat: 30.3753, lng: 69.3451 }
];

// Country helpers. A post whose city is unknown (older data) counts as Saudi Arabia.
export const countryById = id => COUNTRIES.find(c => c.id === id) || COUNTRIES[0];
export const countryOf = cityId => countryById((CITIES.find(c => c.id === cityId) || {}).country).id;
export const citiesIn = country => CITIES.filter(c => c.country === countryById(country).id);
export function detectCountry() {
  let tz = ""; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (e) { /* optional */ }
  const byTz = COUNTRIES.find(c => c.tz.includes(tz));
  if (byTz) return byTz.id;
  const langs = (typeof navigator !== "undefined" && (navigator.languages || [navigator.language])) || [];
  for (const l of langs) { const r = String(l || "").split("-")[1]; const hit = r && COUNTRIES.find(c => c.id === r.toLowerCase()); if (hit) return hit.id; }
  return "sa";
}
let currentCountry = null;
export function getCountry() {
  if (currentCountry) return currentCountry;
  let saved = ""; try { saved = localStorage.getItem("lpf-country") || ""; } catch (e) { /* optional */ }
  currentCountry = COUNTRIES.some(c => c.id === saved) ? saved : detectCountry();
  return currentCountry;
}
export function setCountry(id) {
  currentCountry = countryById(id).id;
  try { localStorage.setItem("lpf-country", currentCountry); } catch (e) { /* optional */ }
  return currentCountry;
}
// The first (largest) city of a country, used as the default in forms.
export const defaultCity = country => citiesIn(country || getCountry())[0].id;

// Common Riyadh districts, shown as suggestions (people can still type any area).
export const RIYADH_DISTRICTS = [
  ["Al Malqa", "الملقا"], ["Hittin", "حطين"], ["Al Yasmin", "الياسمين"], ["An Narjis", "النرجس"], ["Al Aqiq", "العقيق"],
  ["As Sahafah", "الصحافة"], ["An Nakheel", "النخيل"], ["Al Qirawan", "القيروان"], ["Al Arid", "العارض"], ["Al Wadi", "الوادي"],
  ["Al Ghadir", "الغدير"], ["Al Nada", "الندى"], ["Al Falah", "الفلاح"], ["Al Muruj", "المروج"], ["Al Mursalat", "المرسلات"],
  ["Al Izdihar", "الازدهار"], ["Al Rabi", "الربيع"], ["Al Wurud", "الورود"], ["Al Olaya", "العليا"], ["As Sulimaniyah", "السليمانية"],
  ["Al Malaz", "الملز"], ["Al Rawdah", "الروضة"], ["Al Nuzhah", "النزهة"], ["Qurtubah", "قرطبة"], ["Al Yarmouk", "اليرموك"],
  ["Al Munsiyah", "المونسية"], ["Ishbiliyah", "اشبيلية"], ["An Nasim", "النسيم"], ["Al Khaleej", "الخليج"], ["Ar Rimal", "الرمال"],
  ["Al Aziziyah", "العزيزية"], ["As Suwaidi", "السويدي"], ["Al Badiah", "البديعة"], ["Dhahrat Laban", "ظهرة لبن"], ["Al Uraija", "العريجاء"],
  ["Tuwaiq", "طويق"], ["Al Shifa", "الشفا"], ["Al Hazm", "الحزم"], ["Al Quds", "القدس"], ["Al Wahah", "الواحة"],
  ["Al Mughrizat", "المغرزات"], ["Al Taawun", "التعاون"], ["Al Nafal", "النفل"], ["King Abdullah District", "حي الملك عبدالله"], ["Al Janadriyah", "الجنادرية"]
];

