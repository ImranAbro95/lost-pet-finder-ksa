-- v1.50 (2026-12-30): phone filter, see schema.sql section 31.

-- 31. v1.50 (backlog B20261230092400, finding F20261230092400a, Trust & Safety fast lane 2026-12-30): phone filter.
--     No DROP; safe to re-run. Same rules as guard.js (keep in step). has_phone is unchanged and uses this phone_text.
--     a) a letter that is part of a word is never read as 0 or 1 ('call0551234567', 'Ali0551234567' keep the number's edge);
--     b) teens and tens: 'twelve', 'fifty five' (55), 'fifty' (50), Arabic 'خمسة وخمسين' (55, unit first), 'خمسين' (50);
--     c) English number words written as one word ('onetwothree').
create or replace function public.phone_text(t text) returns text language plpgsql immutable set search_path = public as $$
declare s text; prev text; w text[]; tok text;
begin
  if t is null then return ''; end if;
  s := lower(translate(normalize(t, NFKC), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹०१२३४५६७८९إأآة', '012345678901234567890123456789اااه'));
  s := regexp_replace(s, '[\u00AD\u0600-\u0605\u061C\u06DD\u070F\u0890-\u0891\u08E2\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB\U000110BD\U000110CD\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0001\U000E0020-\U000E007F\u0300-\u036F\u0483-\u0489\u0591-\u05C7\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06DC\u06DF-\u06E4\u06E7-\u06E8\u06EA-\u06ED\u08D3-\u08E1\u08E3-\u08FF\u1AB0-\u1AFF\u1DC0-\u1DFF\u20D0-\u20FF\uFE00-\uFE0F\uFE20-\uFE2F\U000E0100-\U000E01EF]', '', 'g');
  s := regexp_replace(s, '[\u2010-\u2015\u2212]', '-', 'g');
  -- v1.50: English number words written as one word ("onetwothree"), teens, tens ("fifty five"), Arabic unit-and-tens ("خمسه وخمسين").
  for tok in select distinct m[1] from regexp_matches(s, '([a-z]+)', 'g') as m loop
    if tok ~ '^(zero|one|two|three|four|five|six|seven|eight|nine){2,}$' then
      s := regexp_replace(s, '(^|[^a-z])' || tok || '(?=[^a-z]|$)', '\1' || regexp_replace(tok, '(zero|one|two|three|four|five|six|seven|eight|nine)', ' \1 ', 'g'), 'g');
    end if;
  end loop;
  foreach w slice 1 in array array[['ten','10'],['eleven','11'],['twelve','12'],['thirteen','13'],['fourteen','14'],['fifteen','15'],
    ['sixteen','16'],['seventeen','17'],['eighteen','18'],['nineteen','19']] loop
    s := regexp_replace(s, '(^|[^a-z])(?:' || w[1] || ')(?=[^a-z]|$)', '\1' || w[2], 'g');
  end loop;
  foreach w slice 1 in array array[['twenty','2'],['thirty','3'],['forty|fourty','4'],['fifty','5'],['sixty','6'],['seventy','7'],['eighty','8'],['ninety','9']] loop
    s := regexp_replace(s, '(^|[^a-z])(?:' || w[1] || ')(?=[[:space:]-]+(?:one|two|three|four|five|six|seven|eight|nine)(?=[^a-z]|$))', '\1' || w[2], 'g');
    s := regexp_replace(s, '(^|[^a-z])(?:' || w[1] || ')(?=[^a-z]|$)', '\1' || w[2] || '0', 'g');
  end loop;
  foreach w slice 1 in array array[['عشرين|عشرون','2'],['ثلاثين|ثلاثون','3'],['اربعين|اربعون','4'],['خمسين|خمسون','5'],['ستين|ستون','6'],
    ['سبعين|سبعون','7'],['ثمانين|ثمانون','8'],['تسعين|تسعون','9']] loop
    s := regexp_replace(s, '(^|[^a-z؀-ۿ])(واحده|واحد|اثنين|اثنان|اثنتين|اثنتان|ثلاثه|ثلاث|اربعه|اربع|خمسه|خمس|سته|ست|سبعه|سبع|ثمانيه|ثماني|ثمان|تسعه|تسع)[[:space:]]*و[[:space:]]*(?:' || w[1] || ')(?=[^a-z؀-ۿ]|$)', '\1' || w[2] || ' \2', 'g');
    s := regexp_replace(s, '(^|[^a-z؀-ۿ])و?(?:' || w[1] || ')(?=[^a-z؀-ۿ]|$)', '\1' || w[2] || '0', 'g');
  end loop;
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
    s := regexp_replace(regexp_replace(s, '(\d)o(?![a-z])', '\10', 'g'), '(?<![a-z])o(?=\d)', '0', 'g');
    s := regexp_replace(regexp_replace(s, '(\d)[il](?![a-z])', '\11', 'g'), '(?<![a-z])[il](?=\d)', '1', 'g');
    exit when s = prev;
  end loop;
  s := regexp_replace(s, '(?<!\d[^a-z\u0620-\u064A\u066E-\u06D3\u06D5-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC0-9]*)(?:(?:0?[1-9]|[12]\d|3[01])[/.-](?:0?[1-9]|1[0-2])[/.-](?:\d{4}|\d{2})|(?:0?[1-9]|1[0-2])[/.-](?:0?[1-9]|[12]\d|3[01])[/.-](?:\d{4}|\d{2})|\d{4}[/.-](?:0?[1-9]|1[0-2])[/.-](?:0?[1-9]|[12]\d|3[01])|(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?)(?:[^a-z\u0620-\u064A\u066E-\u06D3\u06D5-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC0-9]*(?:(?:0?[1-9]|[12]\d|3[01])[/.-](?:0?[1-9]|1[0-2])[/.-](?:\d{4}|\d{2})|(?:0?[1-9]|1[0-2])[/.-](?:0?[1-9]|[12]\d|3[01])[/.-](?:\d{4}|\d{2})|\d{4}[/.-](?:0?[1-9]|1[0-2])[/.-](?:0?[1-9]|[12]\d|3[01])|(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?))*(?![^a-z\u0620-\u064A\u066E-\u06D3\u06D5-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC0-9]*\d)', ' date ', 'g');
  return regexp_replace(s, '(\d)[^a-z\u0620-\u064A\u066E-\u06D3\u06D5-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFC0-9]+(?=\d)', '\1', 'g');
end $$;
