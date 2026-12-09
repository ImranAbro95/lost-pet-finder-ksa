-- v1.29 migration (backlog B20261209092300). Same text as schema.sql section 26. Applied by the CTO after merge.
-- Safe to re-run; no DROP. Changes only public.screen_text; existing posts are not re-checked.
-- 26. v1.29 (backlogs B20261209092300 + B20261209092301 + B20261207112014, owner decision 2026-12-09): stronger post screening.
--     No DROP; safe to re-run. Same rules as guard.js screenText (keep in step): held as 'payment' when the text asks for money
--     to return a pet (an amount with a currency, or Arabic pay / money / give me) unless it offers a reward; more selling,
--     insult, site-team and contact words (whatsapp, ig, cheap, buy, رخيص, بيع, زباله, فريق الموقع, واتس); and disguised words
--     (F0R SALE, s3lling, b1tch, f.o.r s.a.l.e, for-sale, f u c k) are read as letters and checked again. Held posts are not
--     blocked: a moderator approves or hides them. screen_more (care, adoption) calls screen_text, so it gets these too.
create or replace function public.screen_text(t text) returns text language plpgsql immutable set search_path = public as $$
declare s text; d text; r text[];
begin
  if t is null or btrim(t) = '' then return null; end if;
  s := lower(translate(normalize(t, NFKC), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹إأآةى', '01234567890123456789اااهي'));
  s := regexp_replace(s, '[\u00AD\u0600-\u0605\u061C\u06DD\u070F\u0890-\u0891\u08E2\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB\U000110BD\U000110CD\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0001\U000E0020-\U000E007F\u064B-\u065F\u0670\u0640]', '', 'g');
  s := regexp_replace(s, 'not for sale|ليس للبيع|مو للبيع|غير للبيع', ' ', 'g');
  foreach r slice 1 in array array[
    ['sale', '(^|[^a-z0-9_])(for ?sale|on sale|selling|sell|price|cheap|buy)([^a-z0-9_]|$)|للبيع|بسعر|ابيع|نبيع|سعره|سعرها|رخيص|بمقابل|(^|[^ء-ي])بيع([^ء-ي]|$)'],
    ['payment', '(^|[^a-z0-9_])(stc ?pay|urpay|iban|deposit|western union|moneygram|bank transfer|send money|transport fee|delivery fee|transfer fee|jazz ?cash|easy ?paisa|sadapay|nayapay)([^a-z0-9_]|$)|send [0-9]+ ?(sar|riyals?|aed|dirhams?|pkr|rs|rupees?)|تحويل|حول ?[0-9]|رسوم|ايبان|عربون|حواله|ويسترن'],
    ['insult', '(^|[^a-z0-9_])(stupid|idiot|moron|fuck|fucking|shit|bitch|bastard|asshole|f\*+ck|st\*+pid|sh\*+t)([^a-z0-9_]|$)|حقير|غبي|تافه|يا حمار|يا كلب|يلعن|ملعون|زباله|وسخ|ابن كلب|انت حمار'],
    ['impersonation', '(^|[^a-z0-9_])(admin|administrator|moderator|official|verified|support team|pet finder team|site team|site staff)([^a-z0-9_]|$)|اداره|مشرف|رسمي|الدعم|فريق (الموقع|لوست|بت فايندر)'],
    ['contact', '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|(^|[^a-z0-9_])@[a-z0-9_.]{3,}|(t\.me|wa\.me|instagram\.com|snapchat\.com|tiktok\.com)/|(^|[^a-z0-9_])(snap|snapchat|insta|instagram|tiktok|telegram|whatsapp|whats app|ig)([^a-z0-9_]|$)|sn@p|سناب|انستا|انستقرام|تيك ?توك|تليجرام|تلقرام|تلغرام|واتس']] loop
    if s ~ r[2] then return r[1]; end if;
  end loop;
  if s !~ 'reward|مكافا|^[^a-z0-9ء-ي]*[0-9]+ ?(sar|sr|riyals?|aed|dirhams?|pkr|rs|rupees?|ريال|درهم|روبيه)[^a-z0-9ء-ي]*$' and s ~ '[0-9]+ ?(sar|sr|riyals?|aed|dirhams?|pkr|rs|rupees?)([^a-z]|$)|[0-9]+ ?(ر\.?س|﷼|ريال|درهم|روبيه)|ادفع|تدفع|فلوس|مبلغ|عطني|بمقابل|(^|[^ء-ي])كاش([^ء-ي]|$)' then return 'payment'; end if;
  d := s;
  d := regexp_replace(d, '(?<=[a-z])0|0(?=[a-z])', 'o', 'g');
  d := regexp_replace(d, '(?<=[a-z])1|1(?=[a-z])', 'i', 'g');
  d := regexp_replace(d, '(?<=[a-z])3|3(?=[a-z])', 'e', 'g');
  d := regexp_replace(d, '(?<=[a-z])4|4(?=[a-z])', 'a', 'g');
  d := regexp_replace(d, '(?<=[a-z])@|@(?=[a-z])', 'a', 'g');
  d := regexp_replace(d, '(?<=[a-z])[-_.*](?=[a-z])', '', 'g');
  d := regexp_replace(d, '(?<![a-z])([a-z])[-_.* ]+(?=[a-z](?![a-z]))', '\1', 'g');
  foreach r slice 1 in array array[
    ['sale', '(^|[^a-z0-9_])(for ?sale|selling|sell|cheap)([^a-z0-9_]|$)'],
    ['insult', '(^|[^a-z0-9_])(stupid|idiot|moron|fuck|fucking|shit|bitch|bastard|asshole)([^a-z0-9_]|$)']] loop
    if d ~ r[2] then return r[1]; end if;
  end loop;
  return null;
end $$;
