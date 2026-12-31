// Abuse protection shared by the site and the demo store.
// The database enforces the same rules (supabase/schema.sql, section 10); these checks just give a friendly message first.

export const LIMITS = { posts: 5, messages: 40, flags: 10, sightings: 10, toOnePerson: 10 }; // per person, per 24 hours
// Also: deleting a post does not give its place back (a daily creation counter, B20261124143046), at most toOnePerson
// messages a day to the same person, and the same message text cannot be sent twice within 10 minutes.

// True when a public text contains something that looks like a phone number:
// a Saudi or UAE mobile (05xxxxxxxx, 5xxxxxxxx, +9665…, +9715…, 9715…), a Pakistani mobile (03xxxxxxxxx, 3xxxxxxxxx, +923…, 923…)
// (v1.24), a landline (011…, 04…, 042…), or an international number (+… / 00…).
// Dates, times, rewards and 15-digit microchip numbers are allowed (lesson L002).
// Tricks that are understood: styled, circled, superscript and full-width digits (Unicode NFKC); Arabic-Indic and Persian
// digits; every invisible format character (zero-width, LRM/RLM, soft hyphen, word joiner, BOM); all Unicode dashes;
// spaces, dots, dashes, brackets, _ / , * # ~ | : ; + between digits; number words in English and Arabic
// ("zero five five…", "صفر خمسة خمسة…"); and the letters O and l/I used for 0 and 1 next to digits.
// The same rules are in supabase/schema.sql (public.has_phone); keep both in step.
const NUM_WORDS = [
  ["zero|oh", "0"], ["one", "1"], ["two", "2"], ["three", "3"], ["four", "4"], ["five", "5"], ["six", "6"], ["seven", "7"], ["eight", "8"], ["nine", "9"],
  ["صفر", "0"], ["واحد|واحده", "1"], ["اثنين|اثنان|اثنتين|اثنتان", "2"], ["ثلاثه|ثلاث", "3"], ["اربعه|اربع", "4"], ["خمسه|خمس", "5"],
  ["سته|ست", "6"], ["سبعه|سبع", "7"], ["ثمانيه|ثماني|ثمان", "8"], ["تسعه|تسع", "9"]
];
// v1.50 (B20261230092400): teens and tens ("055 twelve thirty four 567", "fifty five", Arabic "خمسة وخمسين" = 55, unit first),
// and English number words written as one word ("onetwothree"). A tens word followed by a unit word becomes its first digit only.
const TEEN_WORDS = [["ten", "10"], ["eleven", "11"], ["twelve", "12"], ["thirteen", "13"], ["fourteen", "14"], ["fifteen", "15"], ["sixteen", "16"], ["seventeen", "17"], ["eighteen", "18"], ["nineteen", "19"]];
const TENS_EN = [["twenty", "2"], ["thirty", "3"], ["forty|fourty", "4"], ["fifty", "5"], ["sixty", "6"], ["seventy", "7"], ["eighty", "8"], ["ninety", "9"]];
const TENS_AR = [["عشرين|عشرون", "2"], ["ثلاثين|ثلاثون", "3"], ["اربعين|اربعون", "4"], ["خمسين|خمسون", "5"], ["ستين|ستون", "6"], ["سبعين|سبعون", "7"], ["ثمانين|ثمانون", "8"], ["تسعين|تسعون", "9"]];
const UNITS_EN = "one|two|three|four|five|six|seven|eight|nine";
const UNITS_AR = "واحده|واحد|اثنين|اثنان|اثنتين|اثنتان|ثلاثه|ثلاث|اربعه|اربع|خمسه|خمس|سته|ست|سبعه|سبع|ثمانيه|ثماني|ثمان|تسعه|تسع";
const JOINED_EN = /^(?:zero|one|two|three|four|five|six|seven|eight|nine){2,}$/;
// v1.28 (B20261209092259): any run of characters that are not letters or digits counts as a separator (so • · = ' ! ? & % [ ]
// and the like are caught too); combining marks are removed as well (keycap emoji digits); a date or time is set aside
// only when it is a real one (day 1-31, month 1-12, hour 0-23) and is not chained to another number, so 966-55-123-4567,
// 0551-23-45-67 and 055 12:34 567 are caught while "Seen 24.11.2026, 10:30" and "Seen 1/12/2026 - 2/12/2026" still pass.
// The same patterns are in supabase/schema.sql (public.phone_text, section 25); keep both in step.
export const PHONE_LETTERS = "a-z\\u0620-\\u064A\\u066E-\\u06D3\\u06D5-\\u06FF\\u0750-\\u077F\\u08A0-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFC";
const PSEP = `[^${PHONE_LETTERS}0-9]`;
const PDAY = "(?:0?[1-9]|[12]\\d|3[01])", PMON = "(?:0?[1-9]|1[0-2])";
const PUNIT = `(?:${PDAY}[/.-]${PMON}[/.-](?:\\d{4}|\\d{2})|${PMON}[/.-]${PDAY}[/.-](?:\\d{4}|\\d{2})|\\d{4}[/.-]${PMON}[/.-]${PDAY}|(?:[01]?\\d|2[0-3]):[0-5]\\d(?::[0-5]\\d)?)`;
export const PHONE_DATETIME = `(?<!\\d${PSEP}*)${PUNIT}(?:${PSEP}*${PUNIT})*(?!${PSEP}*\\d)`;
export const PHONE_JOIN = `(\\d)${PSEP}+(?=\\d)`;
export function phoneText(text) {
  let s = String(text).normalize("NFKC").toLowerCase()
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6F0))
    .replace(/[\p{Cf}\p{M}]/gu, "").replace(/[‐-―−]/g, "-")
    .replace(/[إأآ]/g, "ا").replace(/ة/g, "ه")
    .replace(/[०-९]/g, d => String(d.charCodeAt(0) - 0x966)) // v1.40: Devanagari digits
    .replace(/[a-z]+/g, w => JOINED_EN.test(w) ? w.replace(/zero|one|two|three|four|five|six|seven|eight|nine/g, " $& ") : w);
  for (const [w, d] of TEEN_WORDS) s = s.replace(new RegExp(`(^|[^a-z])(?:${w})(?=[^a-z]|$)`, "g"), `$1${d}`);
  for (const [w, d] of TENS_EN) s = s.replace(new RegExp(`(^|[^a-z])(?:${w})(?=[\\s-]+(?:${UNITS_EN})(?=[^a-z]|$))`, "g"), `$1${d}`)
    .replace(new RegExp(`(^|[^a-z])(?:${w})(?=[^a-z]|$)`, "g"), `$1${d}0`);
  for (const [w, d] of TENS_AR) s = s.replace(new RegExp(`(^|[^a-z؀-ۿ])(${UNITS_AR})\\s*و\\s*(?:${w})(?=[^a-z؀-ۿ]|$)`, "g"), `$1${d} $2`)
    .replace(new RegExp(`(^|[^a-z؀-ۿ])و?(?:${w})(?=[^a-z؀-ۿ]|$)`, "g"), `$1${d}0`);
  s = s
    .replace(/(^|[^a-z])(double|triple)[\s-]+([a-z]+|\d)(?=[^a-z]|$)/g, (m, a, k, w) => a + (k === "double" ? `${w} ${w}` : `${w} ${w} ${w}`))
    .replace(new RegExp(`(^|[^a-z؀-ۿ])و(?=(?:${NUM_WORDS.slice(10).map(x => x[0]).join("|")})(?=[^a-z؀-ۿ]|$))`, "g"), "$1 ");
  for (const [w, d] of NUM_WORDS) s = s.replace(new RegExp(`(^|[^a-z؀-ۿ])(?:${w})(?=[^a-z؀-ۿ]|$)`, "g"), `$1${d}`);
  for (let prev = ""; prev !== s;) { prev = s; s = s.replace(/(\d)o(?![a-z])|(?<![a-z])o(?=\d)/g, (m, a) => (a || "") + "0").replace(/(\d)[il](?![a-z])|(?<![a-z])[il](?=\d)/g, (m, a) => (a || "") + "1"); }
  // v1.50: a letter that is part of a word ("call0551234567", "Ali0551234567") is never read as 0 or 1, so the number keeps its edge.
  s = s.replace(new RegExp(PHONE_DATETIME, "g"), " date ");
  return s.replace(new RegExp(PHONE_JOIN, "g"), "$1");
}
export function hasPhone(text) {
  if (!text) return false;
  return /(^|\D)((\+|00)?(966|971)|0)?5\d{8}(\D|$)|(^|\D)((\+|00)?92|0)?3[0-4]\d{8}(\D|$)|(\+|(^|\D)00)\d{9,14}(\D|$)|(^|\D)0[1-9]\d{7,9}(\D|$)/.test(phoneText(text))
    || new RegExp(PHONE_SPREAD).test(phoneText(text).replace(new RegExp(PHONE_MONTH_DATE, "g"), " date "));
}
// v1.40 (B20261216093805): a mobile number with words or letters between its parts ("055 then 123 then 4567", "055x123x4567",
// "٠٥٥ ثم ١٢٣ ثم ٤٥٦٧"): only numbers that start like a mobile (05, 966 5, 971 5, 03, 92 3), at most 16 other characters between digits.
// Dates written with a month name ("05 Dec 2026", "Dec 5, 2026", "٥ ديسمبر ٢٠٢٦") are set aside first for this check.
export const PHONE_MONTH_DATE = "(?<!\\d)(\\d{1,2})(st|nd|rd|th)? ?(of )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|يناير|فبراير|مارس|ابريل|مايو|يونيو|يوليو|اغسطس|سبتمبر|اكتوبر|نوفمبر|ديسمبر)[a-z]*(,? ?\\d{4})?|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \\d{1,2}(st|nd|rd|th)?(,? ?\\d{4})?";
export const PHONE_SPREAD = "(^|\\D)((00)?(966|971)|0)5(\\D{0,16}\\d){8}(\\D|$)|(^|\\D)((00)?92|0)3[0-4](\\D{0,16}\\d){8}(\\D|$)";

// v1.30 (B20261203101238, owner decision 2026-12-09): a post's map pin is public, so it is kept to 3 decimals (about 100 m),
// never to the metre: "Use my location" at home must not publish the home. The database rounds the same way (schema.sql
// section 27, public.round_case_pin); public maps draw it as a ~150 m circle. Matching only uses 2-60 km bands.
export const PIN_DECIMALS = 3;
export const roundPin = v => (v == null || v === "" || !isFinite(+v)) ? null : Math.round(+v * 1000) / 1000;
// v1.54 (B20261231043331): hidden from the map = ~1 km point public; the pin stays in lpf_private.case_pins (section 34).
// v1.54 (UAT-03): a whole WhatsApp number (9-15 digits; Arabic digits ok). Mirrors cases_wa_format, schema.sql section 34.
const waAscii = v => String(v || "").replace(/[\u0660-\u0669]/g, d => d.charCodeAt(0) - 0x660).replace(/[\u06F0-\u06F9]/g, d => d.charCodeAt(0) - 0x6F0);
export const waDigits = v => waAscii(v).replace(/[^\d+]/g, "");
export const waValid = v => { const s = waAscii(v).trim(); if (!s) return true; if (/[^\d\s+()\-]/.test(s)) return false; return /^\+?\d{9,15}$/.test(s.replace(/[^\d+]/g, "")); };
export const coarsePin = v => (v == null || v === "" || !isFinite(+v)) ? null : Math.round(+v * 100) / 100;
export const roundRowPin = row => { const r = { ...row }; if ("lat" in r) r.lat = roundPin(r.lat); if ("lng" in r) r.lng = roundPin(r.lng); return r; };

export function limitError(what) { const e = new Error("rate_limit: " + what); e.code = "limit"; return e; }
export function phoneError() { const e = new Error("phone_in_text"); e.code = "phone"; return e; }
export function dupError() { const e = new Error("duplicate_message"); e.code = "dup"; return e; }

// Turn a database or demo error into "limit", "phone", "dup" or null.
export function errKind(e) {
  const m = String((e && (e.message || e.details || e.hint)) || "");
  if ((e && e.code === "limit") || m.includes("rate_limit")) return "limit";
  if ((e && e.code === "phone") || m.includes("phone_in_text")) return "phone";
  if ((e && e.code === "dup") || m.includes("duplicate_message")) return "dup";
  return null;
}

export const PUBLIC_TEXT_FIELDS = ["pet_name", "breed", "colors", "eye_color", "markings", "description", "district", "reward"];
// A number split across fields (breed "055", marks "123", description "4567") is caught by joining the digits at the
// start and end of each field, in order, and checking that. Digits in the middle of a text are not joined (fewer false alarms).
export function edgeDigits(text) {
  if (!text) return "";
  const s = phoneText(text).trim();
  if (/^\+?\d+$/.test(s)) return s;
  const lead = (s.match(/^\+?\d+/) || [""])[0], trail = (s.match(/\d+$/) || [""])[0];
  return [lead, trail].filter(Boolean).join(" ");
}
export const rowHasPhone = row => PUBLIC_TEXT_FIELDS.some(k => hasPhone(row[k])) || hasPhone(PUBLIC_TEXT_FIELDS.map(k => edgeDigits(row[k])).filter(Boolean).join(" "));

// Post screening (B20261124143045): a post whose text seems to sell an animal, ask for payment, insult someone, claim to be
// the site team, or carry social-media handles / emails is published "held for review": only its owner and moderators see
// it until a moderator approves it. Small lists, Arabic and English in step. The same rules (same patterns) are in
// supabase/schema.sql (public.screen_text); keep both in step. The Reward field is not screened ("1000 SAR" is fine).
const W = w => `(^|[^a-z0-9_])(${w})([^a-z0-9_]|$)`;
export const SCREEN_RULES = [
  ["sale", W("for ?sale|on sale|selling|sell|price|cheap|buy") + "|للبيع|بسعر|ابيع|نبيع|سعره|سعرها|رخيص|بمقابل|(^|[^ء-ي])بيع([^ء-ي]|$)"],
  ["payment", W("stc ?pay|urpay|iban|deposit|western union|moneygram|bank transfer|send money|transport fee|delivery fee|transfer fee|jazz ?cash|easy ?paisa|sadapay|nayapay")
    + "|send [0-9]+ ?(sar|riyals?|aed|dirhams?|pkr|rs|rupees?)|تحويل|حول ?[0-9]|رسوم|ايبان|عربون|حواله|ويسترن"],
  ["insult", W("stupid|idiot|moron|fuck|fucking|shit|bitch|bastard|asshole|f\\*+ck|st\\*+pid|sh\\*+t") + "|حقير|غبي|تافه|يا حمار|يا كلب|يلعن|ملعون|زباله|وسخ|ابن كلب|انت حمار"],
  ["impersonation", W("admin|administrator|moderator|official|verified|support team|pet finder team|site team|site staff") + "|اداره|مشرف|رسمي|الدعم|فريق (الموقع|لوست|بت فايندر)"],
  ["contact", "[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}|(^|[^a-z0-9_])@[a-z0-9_.]{3,}|(t\\.me|wa\\.me|instagram\\.com|snapchat\\.com|tiktok\\.com)/"
    + "|" + W("snap|snapchat|insta|instagram|tiktok|telegram|whatsapp|whats app|ig") + "|sn@p|سناب|انستا|انستقرام|تيك ?توك|تليجرام|تلقرام|تلغرام|واتس"]
];
// v1.29 (B20261209092300): money asked for to return a pet ("I want 500 riyals to return your cat", "ادفع ٥٠٠ ريال"). An amount
// with a currency, or Arabic "pay / money / give me", is held as 'payment', but not when the text offers a reward
// ("Reward for anyone who finds her, 500 SAR", "مكافأة ٥٠٠ ريال").
export const SCREEN_REWARD = "reward|مكافا|^[^a-z0-9ء-ي]*[0-9]+ ?(sar|sr|riyals?|aed|dirhams?|pkr|rs|rupees?|ريال|درهم|روبيه)[^a-z0-9ء-ي]*$"; // a bare amount ("1000 SAR") is a reward
export const SCREEN_RANSOM = "[0-9]+ ?(sar|sr|riyals?|aed|dirhams?|pkr|rs|rupees?)([^a-z]|$)|[0-9]+ ?(ر\\.?س|﷼|ريال|درهم|روبيه)|ادفع|تدفع|فلوس|مبلغ|عطني|بمقابل|(^|[^ء-ي])كاش([^ء-ي]|$)";
// Disguised words: F0R SALE, s3lling, b1tch, id1ot, f.o.r s.a.l.e, for-sale, f u c k. Digits and @ next to letters are read as
// letters, dots / dashes / * / _ inside words are dropped, and single letters spelled out are joined; then these rules run again.
export const SCREEN_DEOB_RULES = [["sale", W("for ?sale|selling|sell|cheap")], ["insult", W("stupid|idiot|moron|fuck|fucking|shit|bitch|bastard|asshole")]];
export const SCREEN_DEOB_V153 = [["contact", W("snap|snapchat|insta|instagram|tiktok|telegram|whatsapp")]]; // v1.53: sn4p, 1nsta, wh4tsapp (schema.sql section 33)
export const SCREEN_DEOB_STEPS = [["(?<=[a-z])0|0(?=[a-z])", "o"], ["(?<=[a-z])1|1(?=[a-z])", "i"], ["(?<=[a-z])3|3(?=[a-z])", "e"], ["(?<=[a-z])4|4(?=[a-z])", "a"],
  ["(?<=[a-z])@|@(?=[a-z])", "a"], ["(?<=[a-z])[-_.*](?=[a-z])", ""], ["(?<![a-z])([a-z])[-_.* ]+(?=[a-z](?![a-z]))", "$1"]];
// v1.40 (B20261216093806): more held cases. A reward word no longer switches the money rule off when the text also DEMANDS
// money before the pet comes back ("Reward me 500 SAR and I return your cat", "ابي مكافأة ٥٠٠ ريال قبل ما ارجعه"); threats to pay,
// pets "available", web links, police / customer-service claims and more insults. The Reward field is screened too, for
// everything except payment ("1000 SAR" stays fine). Same patterns in supabase/schema.sql (public.screen_core, section 30).
export const SCREEN_MON = "[0-9]+ ?(sar|sr|riyals?|aed|dirhams?|pkr|rs|rupees?|ريال|درهم|روبيه)|transfer|pay ";
export const SCREEN_DEMAND = "(^|[^a-z0-9_])(return your|i (will |can )?(return|give|bring)|first|before i|or (no|never) (cat|dog|pet)|transfer reward)([^a-z0-9_]|$)|(^|[^ء-ي])(ارجعه|ارجعها|ارجع لك|ارجعلك|قبل ما|اول)([^ء-ي]|$)";
export const SCREEN_MORE_RULES = [
  ["payment", W("pay me|pay (the|a) fine|pay first|money first|cash first|give me (the )?money|no money,? no|or the (cat|dog|pet) dies") + "|(خمسميه|الف|الفين|ميه|ميتين) ريال (و|عشان|قبل)"],
  ["sale", W("(kittens?|puppies|puppy|cats|dogs) (are )?(now )?available|available (kittens|puppies)|wts|4 sale|for sa1e|bechna|bikau")
    + "|(قطط|كلاب|جراء|هرره|شيرازي)[^|]{0,15}متوفر|متوفر[ه]?[^|]{0,10}(قطط|كلاب|جراء)|على السوم|علي السوم|اقل سوم|(^|[^ء-ي])ل[ .]*ل[ .]*ب[ .]*ي[ي .]*ع([^ء-ي]|$)"],
  ["contact", "https?://|www\\.|" + W("bit\\.ly|fb\\.com|facebook\\.com|discord|botim|imo") + "|[a-z0-9._]+ ?(\\(at\\)| at ) ?(gmail|hotmail|outlook|yahoo)"],
  ["insult", W("harami|haramzada|fuk|kill yourself|(kill|hurt) (your|the) (cat|dog|pet)") + "|(^|[^ء-ي])كس ام|شرموط|قحبه|منيوك|قليل ادب|(^|[^ء-ي])(بذبح|بذبحه|بذبحها|ساقتل|ساقتله)([^ء-ي]|$)"],
  ["impersonation", W("we are the police|this is (the )?police|customer (service|support)|this is support|owner of this (site|website)") + "|خدمه العملاء|نحن الشرطه|معك الشرطه"]
];
// v1.53 (B20261230092401, owner go-ahead 31 Dec 2026): links with spaces (t . me /), Signal and Telegram's Arabic short name, Haraj
// listings (Haraj as a market or place name stays clean), and more insults ("you dumb", "go to hell", "تستاهل"). "She is not dumb"
// and "the traffic signal" stay clean. Same patterns in supabase/schema.sql (public.screen_core, section 33).
export const SCREEN_V153_RULES = [
  ["contact", "(t|wa) ?\\. ?me ?/|" + W("(on|via|by|in) signal|signal (me|app|number|id)|haraj (listing|ad|advert|post)|(listing|ad|advert|post) (on|in) haraj|search haraj")
    + "|اعلان[^|]{0,15}حراج|حراج[^|]{0,5}اعلان|(^|[^ء-ي])(تلي|سيقنال|سغنال)([^ء-ي]|$)"],
  ["insult", W("you dumb|dumb (cow|idiot|owner|ass)|go to hell|deserve to lose|mother ?f\\*+cker|f\\*+cker|motherf\\w*") + "|الله ياخذك|ان شاء الله ما تلقاه|تستاهل"]
];
export const SCREEN_FIELDS = ["pet_name", "breed", "colors", "eye_color", "markings", "description", "district"];
export const screenText = text => screenCore(text, true);
// The Reward field: everything but payment (an amount there is the reward itself).
export const screenReward = text => screenCore(text, false);
export function screenCore(text, pay) {
  if (!text) return null;
  const s = String(text).normalize("NFKC").toLowerCase()
    .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6F0))
    .replace(/\p{Cf}/gu, "").replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[إأآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي")
    .replace(/not for sale|ليس للبيع|مو للبيع|غير للبيع/g, " ");
  for (const [reason, re] of SCREEN_RULES) if ((pay || reason !== "payment") && new RegExp(re).test(s)) return reason;
  for (const [reason, re] of SCREEN_MORE_RULES) if ((pay || reason !== "payment") && new RegExp(re).test(s)) return reason;
  for (const [reason, re] of SCREEN_V153_RULES) if (new RegExp(re).test(s)) return reason;
  if (pay) {
    const t = s.replace(/no reward( needed)?|بدون مكافا[هة]?/g, " ");
    if (new RegExp(SCREEN_MON).test(t) && new RegExp(SCREEN_DEMAND).test(t)) return "payment";
    if (!new RegExp(SCREEN_REWARD).test(t) && new RegExp(SCREEN_RANSOM).test(t)) return "payment";
  }
  let d = s; for (const [re, to] of SCREEN_DEOB_STEPS) d = d.replace(new RegExp(re, "g"), to);
  for (const [reason, re] of [...SCREEN_DEOB_RULES, ...SCREEN_DEOB_V153]) if (new RegExp(re).test(d)) return reason;
  return null;
}
export const screenRow = row => screenText(SCREEN_FIELDS.map(k => row[k] || "").join(" | ")) || screenReward(row.reward);

// v1.18 (Pet care, Adoption, Vets & health): everything on these pages is free. Text that mentions money, payment, a deposit,
// shipping, delivery, a courier, a "rehoming fee" or insurance, or names a wild / exotic animal, is HELD for a moderator
// (held_for = 'payment' or 'wild'); then the v1.17 screening above runs as well. Small lists, Arabic and English in step.
// The same patterns are in supabase/schema.sql (public.screen_more); keep both in step.
// Arabic words may carry a prefix (و ب ف ل, ال) and a short ending (ه ات ين ان); letters are normalised first.
const AW = w => `(^|[^ء-ي])(و|ب|ف|ل)?(ال)?(${w})(ه|ات|ين|ان)?([^ء-ي]|$)`;
export const MORE_RULES = [
  ["wild", W("lions?|lioness|tigers?|cheetahs?|leopards?|panthers?|jaguars?|pumas?|lynx|caracals?|monkeys?|apes?|baboons?|chimps?|chimpanzees?|gorillas?|falcons?|hawks?|eagles?|owls?|vultures?|snakes?|pythons?|cobras?|vipers?|foxes|fox|wolf|wolves|bears?|hyenas?|crocodiles?|alligators?|turtles?|tortoises?|lizards?|iguanas?|chameleons?|scorpions?|tarantulas?|deer|gazelles?|oryx|ibex")
    + "|" + AW("اسد|اسود الغاب|لبوه|نمر|نمور|شيتا|ببر|وشق|قرد|قرود|سعدان|بابون|شمبانزي|غوريلا|صقر|صقور|شاهين|نسر|نسور|عقاب|بوم|ثعبان|ثعابين|افعي|افاعي|كوبرا|ثعلب|ثعالب|ذئب|ذياب|دب|دببه|ضبع|تمساح|تماسيح|سلحفاه|سلاحف|سحليه|ورل|ضب|حرباء|عقرب|عقارب|غزال|غزلان|وعل")],
  ["payment", W("money|cash|pay|paid|paying|payment|payments|price|prices|fee|fees|rehoming fee|deposit|deposits|shipping|ship|shipped|delivery|deliver|delivered|courier|couriers|cargo|insurance|insured|sar|riyals?|aed|dirhams?|pkr|rs|rupees?|transfer|stc ?pay|iban|jazz ?cash|easy ?paisa")
    + "|" + AW("فلوس|مبلغ|سعر|رسوم|رسم|عربون|دفع|ادفع|يدفع|تدفع|مدفوع|شحن|توصيل|مندوب|تامين|ريال|درهم|دراهم|روبيه|كاش|تحويل|حواله|ايبان")]
];
const screenNorm = text => String(text).normalize("NFKC").toLowerCase()
  .replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, d => String(d.charCodeAt(0) - 0x6F0))
  .replace(/\p{Cf}/gu, "").replace(/[\u064B-\u065F\u0670\u0640]/g, "")
  .replace(/[إأآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي");
// "No fee" / "free of charge" / "بدون رسوم" say there is NO money involved, so they are set aside first (like "not for sale").
export const MORE_FREE = "no (rehoming )?fees?|free of charge|without (any )?(fees?|payment|money)|no money|no payment|بدون (اي )?(رسوم|مقابل|فلوس|مبلغ)|لا يوجد رسوم|ما فيه رسوم";
// Returns 'wild', 'payment', a v1.17 reason ('sale', 'insult', 'impersonation', 'contact'), or null.
export function screenMore(text) {
  if (!text || !String(text).trim()) return null;
  const s = screenNorm(text).replace(new RegExp(MORE_FREE, "g"), " ");
  for (const [reason, re] of MORE_RULES) if (new RegExp(re).test(s)) return reason;
  return screenText(s);
}
// Phone numbers in any of these public texts (or split across them) are refused, as on posts.
export const textsHavePhone = list => { const xs = list.filter(Boolean); return xs.some(hasPhone) || hasPhone(xs.map(edgeDigits).filter(Boolean).join(" ")); };
// Fixed species for Pet care and Adoption (no "other"): cat, dog, pet bird, rabbit, small rodent (hamster / guinea pig).
export const MORE_SPECIES = ["cat", "dog", "bird", "rabbit", "rodent"];
// v1.18 limits (the database has the same numbers, schema.sql section 19).
export const MORE_LIMITS = { careOpen: 3, careDays: 30, offersPerDay: 5, listingsPerMonth: 3, applicationsPerDay: 5, ratingsPerDay: 20, suggestionsPerDay: 5 };

// Money / code / "won't meet, courier only" warnings on messages someone else sent (v1.17 inbox warnings, extended in v1.18).
const RED_RE = /(courier|shipping|ship (it|him|her|them)|cargo|deliver(y|ed)? (only|to you|to your)|send (it|him|her) by|(can'?t|cannot|won'?t|will not|unable to|no need to) meet|no meeting|without meeting|not possible to meet|مندوب|شحن|كارجو|توصيل فقط|بالتوصيل|(ما|لا) (اقدر|استطيع|يمكن|يمكنني|ابي|ابغى|اريد) (اقابل|نتقابل|نلتقي|اللقاء|المقابله)|بدون مقابله|بدون ما نتقابل|ما فيه مقابله|لا داعي للمقابله)/i;
const normRed = s => String(s || "").normalize("NFKC").replace(/[\u064B-\u065F\u0670]/g, "").replace(/[إأآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").toLowerCase();
export function redFlag(text) { return RED_RE.test(normRed(text)); }
// v1.43 (B20261227215402, from TASSO / FINDEFIX scam warnings): a message that claims a clinic, vet, lawyer, police,
// municipality, shelter or customs fee ("pay the 300 SAR treatment fee first", "البلدية مسكت قطتك، ادفع غرامة") gets its own pill.
// Needs both a "who" word and a money word within one sentence (about 50 characters), in either order.
const FEE_WHO_EN = "clinic|vet|vets|veterinar[a-z]*|hospital|lawyer|attorney|municipality|baladiya|balady|police|shelter|customs|quarantine|registry";
const FEE_PAY_EN = "fee|fees|pay|paid|payment|charge|charges|bill|invoice|deposit|fine|costs?|sar|riyals?|aed|dirhams?|money|transfer";
const FEE_WHO_AR = "عياده|بيطري|الطبيب|طبيب|الدكتور|دكتور|مستشفي|محامي|البلديه|بلديه|الشرطه|شرطه|الجمارك|جمارك|الحجر|ملجا|مركز ايواء";
const FEE_PAY_AR = "رسوم|ادفع|تدفع|يدفع|دفع|فاتوره|تكلفه|غرامه|مبلغ|حول|تحويل|ريال|درهم|فلوس";
const FEE_RE = new RegExp(`(\\b(${FEE_WHO_EN})\\b[^.!?]{0,50}\\b(${FEE_PAY_EN})\\b)|(\\b(${FEE_PAY_EN})\\b[^.!?]{0,50}\\b(${FEE_WHO_EN})\\b)|((${FEE_WHO_AR})[^.!؟?]{0,50}(${FEE_PAY_AR}))|((${FEE_PAY_AR})[^.!؟?]{0,50}(${FEE_WHO_AR}))`);
const normFee = s => normRed(s).replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 0x660));
export function feeClaim(text) { return FEE_RE.test(normFee(text)); }

// v1.48: a push address in "Download my data" shows only the push service and the start of the address.
export const shortEndpoint = e => { try { const u = new URL(e); return u.origin + u.pathname.slice(0, 16) + "…"; } catch (x) { return ""; } };
