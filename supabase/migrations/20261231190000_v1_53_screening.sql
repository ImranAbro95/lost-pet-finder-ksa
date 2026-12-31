-- v1.53 (2026-12-31): post screening and partner names, see schema.sql section 33.

-- 33. v1.53 (backlogs B20261230092401 + B20261230092402, owner go-ahead in chat 2026-12-31): post screening and partner names.
--     No DROP; safe to re-run. Same rules as guard.js (keep in step).
--     a) screen_core also holds links written with spaces (t . me /), Signal and Telegram's Arabic short name, Haraj listings
--        (Haraj as a market or place name stays clean), more insults, and disguised handles (sn4p, 1nsta, wh4tsapp);
--     b) a verified partner's organisation name is refused when the post screening would hold it (impersonation, links,
--        payment, insults), not only when it holds a phone number.
create or replace function public.screen_core(t text, pay boolean) returns text language plpgsql immutable set search_path = public as $$
declare s text; u text; d text; r text[];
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
    ['contact', '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|(^|[^a-z0-9_])@[a-z0-9_.]{3,}|(t\.me|wa\.me|instagram\.com|snapchat\.com|tiktok\.com)/|(^|[^a-z0-9_])(snap|snapchat|insta|instagram|tiktok|telegram|whatsapp|whats app|ig)([^a-z0-9_]|$)|sn@p|سناب|انستا|انستقرام|تيك ?توك|تليجرام|تلقرام|تلغرام|واتس'],
    ['payment', '(^|[^a-z0-9_])(pay me|pay (the|a) fine|pay first|money first|cash first|give me (the )?money|no money,? no|or the (cat|dog|pet) dies)([^a-z0-9_]|$)|(خمسميه|الف|الفين|ميه|ميتين) ريال (و|عشان|قبل)'],
    ['sale', '(^|[^a-z0-9_])((kittens?|puppies|puppy|cats|dogs) (are )?(now )?available|available (kittens|puppies)|wts|4 sale|for sa1e|bechna|bikau)([^a-z0-9_]|$)|(قطط|كلاب|جراء|هرره|شيرازي)[^|]{0,15}متوفر|متوفر[ه]?[^|]{0,10}(قطط|كلاب|جراء)|على السوم|علي السوم|اقل سوم|(^|[^ء-ي])ل[ .]*ل[ .]*ب[ .]*ي[ي .]*ع([^ء-ي]|$)'],
    ['contact', 'https?://|www\.|(^|[^a-z0-9_])(bit\.ly|fb\.com|facebook\.com|discord|botim|imo)([^a-z0-9_]|$)|[a-z0-9._]+ ?(\(at\)| at ) ?(gmail|hotmail|outlook|yahoo)'],
    ['insult', '(^|[^a-z0-9_])(harami|haramzada|fuk|kill yourself|(kill|hurt) (your|the) (cat|dog|pet))([^a-z0-9_]|$)|(^|[^ء-ي])كس ام|شرموط|قحبه|منيوك|قليل ادب|(^|[^ء-ي])(بذبح|بذبحه|بذبحها|ساقتل|ساقتله)([^ء-ي]|$)'],
    ['impersonation', '(^|[^a-z0-9_])(we are the police|this is (the )?police|customer (service|support)|this is support|owner of this (site|website))([^a-z0-9_]|$)|خدمه العملاء|نحن الشرطه|معك الشرطه'],
    ['contact', '(t|wa) ?\. ?me ?/|(^|[^a-z0-9_])((on|via|by|in) signal|signal (me|app|number|id)|haraj (listing|ad|advert|post)|(listing|ad|advert|post) (on|in) haraj|search haraj)([^a-z0-9_]|$)|اعلان[^|]{0,15}حراج|حراج[^|]{0,5}اعلان|(^|[^ء-ي])(تلي|سيقنال|سغنال)([^ء-ي]|$)'],
    ['insult', '(^|[^a-z0-9_])(you dumb|dumb (cow|idiot|owner|ass)|go to hell|deserve to lose|mother ?f\*+cker|f\*+cker|motherf\w*)([^a-z0-9_]|$)|الله ياخذك|ان شاء الله ما تلقاه|تستاهل']] loop
    if (pay or r[1] <> 'payment') and s ~ r[2] then return r[1]; end if;
  end loop;
  if pay then
    u := regexp_replace(s, 'no reward( needed)?|بدون مكافا[هة]?', ' ', 'g');
    if u ~ '[0-9]+ ?(sar|sr|riyals?|aed|dirhams?|pkr|rs|rupees?|ريال|درهم|روبيه)|transfer|pay ' and u ~ '(^|[^a-z0-9_])(return your|i (will |can )?(return|give|bring)|first|before i|or (no|never) (cat|dog|pet)|transfer reward)([^a-z0-9_]|$)|(^|[^ء-ي])(ارجعه|ارجعها|ارجع لك|ارجعلك|قبل ما|اول)([^ء-ي]|$)' then return 'payment'; end if;
    if u !~ 'reward|مكافا|^[^a-z0-9ء-ي]*[0-9]+ ?(sar|sr|riyals?|aed|dirhams?|pkr|rs|rupees?|ريال|درهم|روبيه)[^a-z0-9ء-ي]*$' and u ~ '[0-9]+ ?(sar|sr|riyals?|aed|dirhams?|pkr|rs|rupees?)([^a-z]|$)|[0-9]+ ?(ر\.?س|﷼|ريال|درهم|روبيه)|ادفع|تدفع|فلوس|مبلغ|عطني|بمقابل|(^|[^ء-ي])كاش([^ء-ي]|$)' then return 'payment'; end if;
  end if;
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
    ['insult', '(^|[^a-z0-9_])(stupid|idiot|moron|fuck|fucking|shit|bitch|bastard|asshole)([^a-z0-9_]|$)'],
    ['contact', '(^|[^a-z0-9_])(snap|snapchat|insta|instagram|tiktok|telegram|whatsapp)([^a-z0-9_]|$)']] loop
    if d ~ r[2] then return r[1]; end if;
  end loop;
  return null;
end $$;
create or replace function public.accept_partner_invite(p_token text, p_org text) returns void language plpgsql security definer set search_path = public, extensions as $$
declare h text := encode(digest(coalesce(p_token, ''), 'sha256'), 'hex'); org text := nullif(btrim(coalesce(p_org, '')), '');
begin
  if auth.uid() is null or not public.can_post() then raise exception 'not_allowed: sign in first'; end if;
  if org is not null and (public.has_phone(org) or public.screen_text(org) is not null or char_length(org) not between 2 and 80) then raise exception 'not_allowed: organisation name'; end if;
  update public.partner_invites set used_by = auth.uid(), used_at = now() where token_hash = h and used_at is null and expires_at > now();
  if not found then raise exception 'not_allowed: invite used or expired'; end if;
  perform set_config('lpf.partner', '1', true);
  update public.profiles set partner = true, partner_org = org, partner_since = now(), partner_removed_at = null where user_id = auth.uid();
  perform set_config('lpf.partner', '', true);
end $$;
