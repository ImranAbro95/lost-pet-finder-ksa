-- v1.28 migration (backlog B20261209092259 + B20261207043300). Same text as schema.sql section 25. Applied by the CTO after merge.
-- Safe to re-run; no DROP. Changes only public.phone_text; existing posts and messages are not changed.
-- 25. v1.28 (backlog B20261209092259, owner decision 2026-12-09): stronger phone filter. No DROP; safe to re-run.
--     Same rules as guard.js phoneText (keep in step): every invisible format character AND combining mark is removed
--     (keycap emoji digits); any run of characters that are not letters or digits between digits counts as a separator
--     (• · = ' ! ? & % [ ] and the like); a date or time is set aside only when it is a real one (day 1-31, month 1-12,
--     hour 0-23) and is not chained to another number, so 966-55-123-4567, 0551-23-45-67 and 055 12:34 567 are refused
--     while 'Seen 24.11.2026, 10:30' and 'Seen 1/12/2026 - 2/12/2026' still pass. has_phone (section 22) is unchanged.
create or replace function public.phone_text(t text) returns text language plpgsql immutable set search_path = public as $$
declare s text; prev text; w text[];
begin
  if t is null then return ''; end if;
  s := lower(translate(normalize(t, NFKC), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹إأآة', '01234567890123456789اااه'));
  s := regexp_replace(s, '[\u00AD\u0600-\u0605\u061C\u06DD\u070F\u0890-\u0891\u08E2\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB\U000110BD\U000110CD\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0001\U000E0020-\U000E007F\u0300-\u036F\u0483-\u0489\u0591-\u05C7\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7-\u06E8\u06EA-\u06ED\u08D3-\u08E1\u08E3-\u08FF\u1AB0-\u1AFF\u1DC0-\u1DFF\u20D0-\u20FF\uFE00-\uFE0F\uFE20-\uFE2F\U000E0100-\U000E01EF]', '', 'g');
  s := regexp_replace(s, '[\u2010-\u2015\u2212]', '-', 'g');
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
