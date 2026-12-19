-- v1.40 migration: same as supabase/schema.sql section 30. No DROP; safe to re-run.

-- 30. v1.40 (backlogs B20261216093805 + B20261216093806, owner approval in chat 2026-12-19): phone filter and post screening.
--     No DROP; safe to re-run. Same rules as guard.js (keep in step).
--     a) phone_text also reads Devanagari digits, "double five" / "triple five", and Arabic number words joined with و
--        ("صفر وخمسة وخمسة ..."); has_phone also refuses a mobile number with words or letters between its parts
--        ("055 then 123 then 4567", "055x123x4567"): only numbers that start like a mobile, at most 16 other characters between
--        digits, after dates with a month name ("05 Dec 2026") are set aside.
create or replace function public.phone_text(t text) returns text language plpgsql immutable set search_path = public as $$
declare s text; prev text; w text[];
begin
  if t is null then return ''; end if;
  s := lower(translate(normalize(t, NFKC), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹०१२३४५६७८९إأآة', '012345678901234567890123456789اااه'));
  s := regexp_replace(s, '[\u00AD\u0600-\u0605\u061C\u06DD\u070F\u0890-\u0891\u08E2\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB\U000110BD\U000110CD\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0001\U000E0020-\U000E007F\u0300-\u036F\u0483-\u0489\u0591-\u05C7\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7-\u06E8\u06EA-\u06ED\u08D3-\u08E1\u08E3-\u08FF\u1AB0-\u1AFF\u1DC0-\u1DFF\u20D0-\u20FF\uFE00-\uFE0F\uFE20-\uFE2F\U000E0100-\U000E01EF]', '', 'g');
  s := regexp_replace(s, '[\u2010-\u2015\u2212]', '-', 'g');
  s := regexp_replace(s, '(^|[^a-z])double[[:space:]-]+([a-z]+|\d)(?=[^a-z]|$)', '\1\2 \2', 'g');
  s := regexp_replace(s, '(^|[^a-z])triple[[:space:]-]+([a-z]+|\d)(?=[^a-z]|$)', '\1\2 \2 \2', 'g');
  s := regexp_replace(s, '(^|[^a-z؀-ۿ])و((?:صفر|واحد|واحده|اثنين|اثنان|اثنتين|اثنتان|ثلاثه|ثلاث|اربعه|اربع|خمسه|خمس|سته|ست|سبعه|سبع|ثمانيه|ثماني|ثمان|تسعه|تسع)(?=[^a-z؀-ۿ]|$))', '\1 \2', 'g');
  foreach w slice 1 in array array[
    ['zero|oh','0'],['one','1'],['two','2'],['three','3'],['four','4'],['five','5'],['six','6'],['seven','7'],['eight','8'],['nine','9'],
    ['صفر','0'],['واحد|واحده','1'],['اثنين|اثنان|اثنتين|اثنتان','2'],['ثلاثه|ثلاث','3'],['اربعه|اربع','4'],['خمسه|خمس','5'],
    ['سته|ست','6'],['سبعه|سبع','7'],['ثمانيه|ثماني|ثمان','8'],['تسعه|تسع','9']] loop
    s := regexp_replace(s, '(^|[^a-z؀-ۿ])(?:' || w[1] || ')(?=[^a-z؀-ۿ]|$)', '\1' || w[2], 'g');
  end loop;
  loop
    prev := s;
    s := regexp_replace(regexp_replace(s, '(\d)o', '\10', 'g'), 'o(?=\d)', '0', 'g');
    s := regexp_replace(regexp_replace(s, '(\d)[il]', '\11', 'g'), '[il](?=\d)', '1', 'g');
    exit when s = prev;
  end loop;
  s := regexp_replace(s, '(?<!\d[^a-z\u0620-\u064A\u066E-\u06D3\u06D5-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC0-9]*)(?:(?:0?[1-9]|[12]\d|3[01])[/.-](?:0?[1-9]|1[0-2])[/.-](?:\d{4}|\d{2})|(?:0?[1-9]|1[0-2])[/.-](?:0?[1-9]|[12]\d|3[01])[/.-](?:\d{4}|\d{2})|\d{4}[/.-](?:0?[1-9]|1[0-2])[/.-](?:0?[1-9]|[12]\d|3[01])|(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)(?:[^a-z\u0620-\u064A\u066E-\u06D3\u06D5-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC0-9]*(?:(?:0?[1-9]|[12]\d|3[01])[/.-](?:0?[1-9]|1[0-2])[/.-](?:\d{4}|\d{2})|(?:0?[1-9]|1[0-2])[/.-](?:0?[1-9]|[12]\d|3[01])[/.-](?:\d{4}|\d{2})|\d{4}[/.-](?:0?[1-9]|1[0-2])[/.-](?:0?[1-9]|[12]\d|3[01])|(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?))*(?![^a-z\u0620-\u064A\u066E-\u06D3\u06D5-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC0-9]*\d)', ' date ', 'g');
  return regexp_replace(s, '(\d)[^a-z\u0620-\u064A\u066E-\u06D3\u06D5-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC0-9]+(?=\d)', '\1', 'g');
end $$;

create or replace function public.has_phone(t text) returns boolean language sql immutable set search_path = public as $$
  select coalesce(public.phone_text(t) ~ '(^|\D)((\+|00)?(966|971)|0)?5\d{8}(\D|$)|(^|\D)((\+|00)?92|0)?3[0-4]\d{8}(\D|$)|(\+|(^|\D)00)\d{9,14}(\D|$)|(^|\D)0[1-9]\d{7,9}(\D|$)'
    or regexp_replace(public.phone_text(t), '(?<!\d)(\d{1,2})(st|nd|rd|th)? ?(of )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|يناير|فبراير|مارس|ابريل|مايو|يونيو|يوليو|اغسطس|سبتمبر|اكتوبر|نوفمبر|ديسمبر)[a-z]*(,? ?\d{4})?|(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2}(st|nd|rd|th)?(,? ?\d{4})?', ' date ', 'g') ~ '(^|\D)((00)?(966|971)|0)5(\D{0,16}\d){8}(\D|$)|(^|\D)((00)?92|0)3[0-4](\D{0,16}\d){8}(\D|$)', false)
$$;

--     b) screen_core(t, pay): screen_text(t) = screen_core(t, true) for posts, care and adoption (as before plus the new rules);
--        screen_reward(t) = screen_core(t, false) for the Reward field (everything but payment, so '1000 SAR' stays fine).
--        A reward word no longer switches the money rule off when the text also demands money before the pet comes back.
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
    ['impersonation', '(^|[^a-z0-9_])(we are the police|this is (the )?police|customer (service|support)|this is support|owner of this (site|website))([^a-z0-9_]|$)|خدمه العملاء|نحن الشرطه|معك الشرطه']] loop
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
    ['insult', '(^|[^a-z0-9_])(stupid|idiot|moron|fuck|fucking|shit|bitch|bastard|asshole)([^a-z0-9_]|$)']] loop
    if d ~ r[2] then return r[1]; end if;
  end loop;
  return null;
end $$;
create or replace function public.screen_text(t text) returns text language sql immutable set search_path = public as $$
  select public.screen_core(t, true)
$$;
create or replace function public.screen_reward(t text) returns text language sql immutable set search_path = public as $$
  select public.screen_core(t, false)
$$;

--     c) posts: the Reward field is screened as well (screen_reward), and editing only the Reward re-screens the post.
create or replace function public.guard_case() returns trigger language plpgsql security definer set search_path = public as $$
declare n integer; why text;
begin
  if tg_op = 'INSERT' or (new.pet_name, new.breed, new.colors, new.eye_color, new.markings, new.description, new.district, new.reward)
       is distinct from (old.pet_name, old.breed, old.colors, old.eye_color, old.markings, old.description, old.district, old.reward) then
    if public.has_phone(new.pet_name) or public.has_phone(new.breed) or public.has_phone(new.colors) or public.has_phone(new.eye_color)
       or public.has_phone(new.markings) or public.has_phone(new.description) or public.has_phone(new.district) or public.has_phone(new.reward)
       or public.has_phone(concat_ws(' ', nullif(public.phone_edges(new.pet_name), ''), nullif(public.phone_edges(new.breed), ''), nullif(public.phone_edges(new.colors), ''),
            nullif(public.phone_edges(new.eye_color), ''), nullif(public.phone_edges(new.markings), ''), nullif(public.phone_edges(new.description), ''),
            nullif(public.phone_edges(new.district), ''), nullif(public.phone_edges(new.reward), ''))) then
      raise exception 'phone_in_text' using hint = 'Put the number in the WhatsApp field instead.';
    end if;
  end if;
  if auth.uid() is not null and not public.is_admin() then
    if tg_op = 'INSERT' then new.held_for := null; else new.held_for := old.held_for; end if;
    if tg_op = 'INSERT' or (new.pet_name, new.breed, new.colors, new.eye_color, new.markings, new.description, new.district, new.reward)
         is distinct from (old.pet_name, old.breed, old.colors, old.eye_color, old.markings, old.description, old.district, old.reward) then
      why := coalesce(public.screen_text(concat_ws(' | ', new.pet_name, new.breed, new.colors, new.eye_color, new.markings, new.description, new.district)),
                      public.screen_reward(new.reward));
      if why is not null then new.held_for := why; end if;
    end if;
  end if;
  if tg_op = 'INSERT' and not public.is_admin() then
    if (select count(*) from public.cases where owner_id = new.owner_id and created_at > now() - interval '24 hours') >= 5 then
      raise exception 'rate_limit: posts' using hint = 'Up to 5 posts a day.';
    end if;
    if auth.uid() is not null then
      select case when quota_day = current_date then posts_quota else 0 end into n from public.profiles where user_id = new.owner_id;
      if coalesce(n, 0) >= 5 then raise exception 'rate_limit: posts' using hint = 'Up to 5 posts a day, deleted posts included.'; end if;
      update public.profiles set posts_quota = coalesce(n, 0) + 1,
        sightings_quota = case when quota_day = current_date then sightings_quota else 0 end, quota_day = current_date
        where user_id = new.owner_id;
    end if;
  end if;
  return new;
end $$;

-- e) Messages: 40 a day (as before), at most 10 a day to the same person, and the same text not twice within 10 minutes.

--     d) (backlog B20261216093808) the owner of a lost post can report an "I saw this pet" sighting; moderators already read
--        sightings (section 18), so the reported note shows in Moderation. The item_kind list gains 'sighting' (the check is
--        replaced, nothing is removed).
alter table public.item_reports drop constraint if exists item_reports_item_kind_check;
alter table public.item_reports add constraint item_reports_item_kind_check
  check (item_kind in ('care','offer','adoption','application','chat','rating','vet_place','sighting'));
create or replace function public.guard_item_report() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then new.created_at := now(); end if;
  if auth.uid() is not null and not public.is_admin() then
    if (select count(*) from public.flags where reporter_id = new.reporter_id and created_at > now() - interval '24 hours')
       + (select count(*) from public.item_reports where reporter_id = new.reporter_id and created_at > now() - interval '24 hours') >= 10 then
      raise exception 'rate_limit: reports' using hint = 'Up to 10 reports a day.';
    end if;
    -- Like "Report this message" (section 11): only the person who RECEIVED a chat message can report it.
    if new.item_kind = 'chat' and not exists (select 1 from public.pair_messages m where m.id::text = new.item_id and m.to_id = auth.uid()) then
      raise exception 'not_allowed: you can report only messages you received';
    end if;
    -- v1.40: only the owner of the post can report an "I saw this pet" sighting on it.
    if new.item_kind = 'sighting' and not exists (select 1 from public.sightings s join public.cases c on c.id = s.case_id
         where s.id::text = new.item_id and c.owner_id = auth.uid()) then
      raise exception 'not_allowed: you can report only sightings on your own post';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.guard_item_report() from public, anon, authenticated;
