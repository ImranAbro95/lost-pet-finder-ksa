-- 22. v1.24 (owner request 2026-12-05): the UAE and Pakistan. No new tables; cities are text, so new city ids need nothing here.
--     Same patterns as guard.js (keep in step): phone numbers now also catch UAE mobiles (+971 5x, 9715x) and Pakistani mobiles
--     (03xx, 3xx, +92 3xx, 923xx); payment screening also catches AED / dirham / PKR / rupees / Rs, JazzCash, Easypaisa,
--     SadaPay and NayaPay. Replaces has_phone (section 3), screen_text (section 17) and screen_more (section 19); earlier sections
--     keep the older text so older migrations still match this file. Safe to re-run.
create or replace function public.has_phone(t text) returns boolean language sql immutable set search_path = public as $$
  select coalesce(public.phone_text(t) ~ '(^|\D)((\+|00)?(966|971)|0)?5\d{8}(\D|$)|(^|\D)((\+|00)?92|0)?3[0-4]\d{8}(\D|$)|(\+|(^|\D)00)\d{9,14}(\D|$)|(^|\D)0[1-9]\d{7,9}(\D|$)', false)
$$;

create or replace function public.screen_text(t text) returns text language plpgsql immutable set search_path = public as $$
declare s text; r text[];
begin
  if t is null or btrim(t) = '' then return null; end if;
  s := lower(translate(normalize(t, NFKC), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹إأآةى', '01234567890123456789اااهي'));
  s := regexp_replace(s, '[\u00AD\u0600-\u0605\u061C\u06DD\u070F\u0890-\u0891\u08E2\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB\U000110BD\U000110CD\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0001\U000E0020-\U000E007F\u064B-\u065F\u0670\u0640]', '', 'g');
  s := regexp_replace(s, 'not for sale|ليس للبيع|مو للبيع|غير للبيع', ' ', 'g');
  foreach r slice 1 in array array[
    ['sale', '(^|[^a-z0-9_])(for sale|on sale|selling|sell|price)([^a-z0-9_]|$)|للبيع|بسعر|ابيع|نبيع|سعره|سعرها'],
    ['payment', '(^|[^a-z0-9_])(stc ?pay|urpay|iban|deposit|western union|moneygram|bank transfer|send money|transport fee|delivery fee|transfer fee|jazz ?cash|easy ?paisa|sadapay|nayapay)([^a-z0-9_]|$)|send [0-9]+ ?(sar|riyals?|aed|dirhams?|pkr|rs|rupees?)|تحويل|حول ?[0-9]|رسوم|ايبان|عربون|حواله|ويسترن'],
    ['insult', '(^|[^a-z0-9_])(stupid|idiot|moron|fuck|fucking|shit|bitch|bastard|asshole)([^a-z0-9_]|$)|حقير|غبي|تافه|يا حمار|يا كلب|يلعن|ملعون'],
    ['impersonation', '(^|[^a-z0-9_])(admin|administrator|moderator|official|verified|support team)([^a-z0-9_]|$)|اداره|مشرف|رسمي|الدعم'],
    ['contact', '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|(^|[^a-z0-9_])@[a-z0-9_.]{3,}|(t\.me|wa\.me|instagram\.com|snapchat\.com|tiktok\.com)/|(^|[^a-z0-9_])(snap|snapchat|insta|instagram|tiktok|telegram)([^a-z0-9_]|$)|سناب|انستا|انستقرام|تيك ?توك|تليجرام|تلقرام|تلغرام']] loop
    if s ~ r[2] then return r[1]; end if;
  end loop;
  return null;
end $$;

create or replace function public.screen_more(t text) returns text language plpgsql immutable set search_path = public as $$
declare s text; r text[];
begin
  if t is null or btrim(t) = '' then return null; end if;
  s := lower(translate(normalize(t, NFKC), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹إأآةى', '01234567890123456789اااهي'));
  s := regexp_replace(s, '[\u00AD\u0600-\u0605\u061C\u06DD\u070F\u0890-\u0891\u08E2\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB\U000110BD\U000110CD\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0001\U000E0020-\U000E007F\u064B-\u065F\u0670\u0640]', '', 'g');
  s := regexp_replace(s, 'no (rehoming )?fees?|free of charge|without (any )?(fees?|payment|money)|no money|no payment|بدون (اي )?(رسوم|مقابل|فلوس|مبلغ)|لا يوجد رسوم|ما فيه رسوم', ' ', 'g');
  foreach r slice 1 in array array[
    ['wild', '(^|[^a-z0-9_])(lions?|lioness|tigers?|cheetahs?|leopards?|panthers?|jaguars?|pumas?|lynx|caracals?|monkeys?|apes?|baboons?|chimps?|chimpanzees?|gorillas?|falcons?|hawks?|eagles?|owls?|vultures?|snakes?|pythons?|cobras?|vipers?|foxes|fox|wolf|wolves|bears?|hyenas?|crocodiles?|alligators?|turtles?|tortoises?|lizards?|iguanas?|chameleons?|scorpions?|tarantulas?|deer|gazelles?|oryx|ibex)([^a-z0-9_]|$)|(^|[^ء-ي])(و|ب|ف|ل)?(ال)?(اسد|اسود الغاب|لبوه|نمر|نمور|شيتا|ببر|وشق|قرد|قرود|سعدان|بابون|شمبانزي|غوريلا|صقر|صقور|شاهين|نسر|نسور|عقاب|بوم|ثعبان|ثعابين|افعي|افاعي|كوبرا|ثعلب|ثعالب|ذئب|ذياب|دب|دببه|ضبع|تمساح|تماسيح|سلحفاه|سلاحف|سحليه|ورل|ضب|حرباء|عقرب|عقارب|غزال|غزلان|وعل)(ه|ات|ين|ان)?([^ء-ي]|$)'],
    ['payment', '(^|[^a-z0-9_])(money|cash|pay|paid|paying|payment|payments|price|prices|fee|fees|rehoming fee|deposit|deposits|shipping|ship|shipped|delivery|deliver|delivered|courier|couriers|cargo|insurance|insured|sar|riyals?|aed|dirhams?|pkr|rs|rupees?|transfer|stc ?pay|iban|jazz ?cash|easy ?paisa)([^a-z0-9_]|$)|(^|[^ء-ي])(و|ب|ف|ل)?(ال)?(فلوس|مبلغ|سعر|رسوم|رسم|عربون|دفع|ادفع|يدفع|تدفع|مدفوع|شحن|توصيل|مندوب|تامين|ريال|درهم|دراهم|روبيه|كاش|تحويل|حواله|ايبان)(ه|ات|ين|ان)?([^ء-ي]|$)']] loop
    if s ~ r[2] then return r[1]; end if;
  end loop;
  return public.screen_text(s);
end $$;
