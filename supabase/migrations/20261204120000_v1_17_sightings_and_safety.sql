-- v1.17: "I saw this pet" sightings, posts held for review, flood limits and phone-filter bypasses. Same as supabase/schema.sql section 18.
-- Tested on local PostgreSQL 16 with stubbed Supabase auth (runs twice, no DROP). Backlog B005, B20261124143045, B20261124143046, B20261202092317.

-- a) Phone filter (B20261202092317). Same rules as guard.js phoneText (keep in step): Unicode NFKC first, so styled, circled,
--    superscript and full-width digits become 0-9; every invisible format character (Unicode class Cf: zero-width, LRM/RLM,
--    soft hyphen, word joiner, BOM...) is removed; all Unicode dashes count as '-'; and ~ | : ; + also count as separators.
create or replace function public.phone_text(t text) returns text language plpgsql immutable set search_path = public as $$
declare s text; prev text; w text[];
begin
  if t is null then return ''; end if;
  s := lower(translate(normalize(t, NFKC), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹إأآة', '01234567890123456789اااه'));
  s := regexp_replace(s, '[\u00AD\u0600-\u0605\u061C\u06DD\u070F\u0890-\u0891\u08E2\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB\U000110BD\U000110CD\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0001\U000E0020-\U000E007F]', '', 'g');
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
  s := regexp_replace(s, '(^|\D)\d{1,4}[/.-]\d{1,2}[/.-]\d{2,4}(?!\d)', '\1 date ', 'g');
  s := regexp_replace(s, '(^|\D)\d{1,2}:\d{2}(?!\d)', '\1 time ', 'g');
  return regexp_replace(s, '(\d)[[:space:].()_/,*#~|:;+-]+(?=\d)', '\1', 'g');
end $$;

-- b) Post screening (B20261124143045). Same patterns as guard.js SCREEN_RULES (keep in step). Returns why a post is held
--    for review ('sale', 'payment', 'insult', 'impersonation', 'contact'), or null. The Reward field is not screened.
create or replace function public.screen_text(t text) returns text language plpgsql immutable set search_path = public as $$
declare s text; r text[];
begin
  if t is null or btrim(t) = '' then return null; end if;
  s := lower(translate(normalize(t, NFKC), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹إأآةى', '01234567890123456789اااهي'));
  s := regexp_replace(s, '[\u00AD\u0600-\u0605\u061C\u06DD\u070F\u0890-\u0891\u08E2\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\uFFF9-\uFFFB\U000110BD\U000110CD\U00013430-\U0001343F\U0001BCA0-\U0001BCA3\U0001D173-\U0001D17A\U000E0001\U000E0020-\U000E007F\u064B-\u065F\u0670\u0640]', '', 'g');
  s := regexp_replace(s, 'not for sale|ليس للبيع|مو للبيع|غير للبيع', ' ', 'g');
  foreach r slice 1 in array array[
    ['sale', '(^|[^a-z0-9_])(for sale|on sale|selling|sell|price)([^a-z0-9_]|$)|للبيع|بسعر|ابيع|نبيع|سعره|سعرها'],
    ['payment', '(^|[^a-z0-9_])(stc ?pay|urpay|iban|deposit|western union|moneygram|bank transfer|send money|transport fee|delivery fee|transfer fee)([^a-z0-9_]|$)|send [0-9]+ ?(sar|riyals?)|تحويل|حول ?[0-9]|رسوم|ايبان|عربون|حواله|ويسترن'],
    ['insult', '(^|[^a-z0-9_])(stupid|idiot|moron|fuck|fucking|shit|bitch|bastard|asshole)([^a-z0-9_]|$)|حقير|غبي|تافه|يا حمار|يا كلب|يلعن|ملعون'],
    ['impersonation', '(^|[^a-z0-9_])(admin|administrator|moderator|official|verified|support team)([^a-z0-9_]|$)|اداره|مشرف|رسمي|الدعم'],
    ['contact', '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|(^|[^a-z0-9_])@[a-z0-9_.]{3,}|(t\.me|wa\.me|instagram\.com|snapchat\.com|tiktok\.com)/|(^|[^a-z0-9_])(snap|snapchat|insta|instagram|tiktok|telegram)([^a-z0-9_]|$)|سناب|انستا|انستقرام|تيك ?توك|تليجرام|تلقرام|تلغرام']] loop
    if s ~ r[2] then return r[1]; end if;
  end loop;
  return null;
end $$;

-- c) New columns. held_for: why a post waits for a moderator (null = public as usual). The daily creation counters keep
--    only a number and a date per person (no content), so deleting a post or a sighting does not give its place back.
alter table public.cases add column if not exists held_for text check (held_for in ('sale','payment','insult','impersonation','contact'));
alter table public.profiles add column if not exists quota_day date;
alter table public.profiles add column if not exists posts_quota integer not null default 0;
alter table public.profiles add column if not exists sightings_quota integer not null default 0;

-- d) Posts: phone check (as before), screening, and the daily limit that also counts deleted posts (B20261124143046).
--    Only the database (screening) or a moderator sets held_for; an owner's edit can never clear it.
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
    if tg_op = 'INSERT' or (new.pet_name, new.breed, new.colors, new.eye_color, new.markings, new.description, new.district)
         is distinct from (old.pet_name, old.breed, old.colors, old.eye_color, old.markings, old.description, old.district) then
      why := public.screen_text(concat_ws(' | ', new.pet_name, new.breed, new.colors, new.eye_color, new.markings, new.description, new.district));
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
create or replace function public.guard_message() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and (select count(*) from public.messages where from_id = new.from_id and created_at > now() - interval '24 hours') >= 40 then
    raise exception 'rate_limit: messages' using hint = 'Up to 40 messages a day.';
  end if;
  if auth.uid() is not null and not public.is_admin() then
    if (select count(*) from public.messages where from_id = new.from_id and to_id = new.to_id and created_at > now() - interval '24 hours') >= 10 then
      raise exception 'rate_limit: messages to one person' using hint = 'Up to 10 messages a day to the same person.';
    end if;
    if exists (select 1 from public.messages where from_id = new.from_id and btrim(body) = btrim(new.body) and created_at > now() - interval '10 minutes') then
      raise exception 'duplicate_message' using hint = 'This message was already sent a few minutes ago.';
    end if;
  end if;
  return new;
end $$;

-- f) A post held for review is seen only by its owner and moderators: not listed, not messaged, not photo-matched.
alter policy "cases: anyone can read" on public.cases
  using ((status <> 'hidden' and held_for is null) or owner_id = auth.uid() or public.is_admin());
create or replace function public.may_message(p_case uuid, p_to uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.cases c where c.id = p_case and c.owner_id = p_to and c.status <> 'hidden' and c.held_for is null)
      or exists (select 1 from public.cases c join public.messages m on m.case_id = c.id
                 where c.id = p_case and c.owner_id = auth.uid() and m.from_id = p_to and m.to_id = auth.uid()) $$;
create or replace function public.match_photos(query extensions.vector, want_kind text, want_species text, model_name text, max_results int default 20)
returns table (case_id uuid, similarity double precision)
language sql stable
set search_path = public, extensions
as $$
  select pv.case_id, max(1 - (pv.v <=> query)) as similarity
  from public.photo_vectors pv
  join public.cases c on c.id = pv.case_id and c.status = 'open' and c.held_for is null
  where pv.kind = want_kind and pv.species = want_species and pv.model = model_name
    and vector_dims(pv.v) = vector_dims(query)
  group by pv.case_id
  order by similarity desc
  limit least(greatest(max_results, 1), 50);
$$;
-- "Keep hidden" on a held post: the removal log names the screening reason when nobody reported the post.
create or replace function public.log_moderation() returns trigger language plpgsql security definer set search_path = public as $$
declare why text;
begin
  if (old.status = 'hidden') = (new.status = 'hidden') then return new; end if;
  if new.status = 'hidden' then
    select string_agg(r, '; ') into why from (select distinct left(f.reason, 120) as r from public.flags f where f.case_id = new.id order by 1 limit 3) x;
    insert into public.moderation_log (case_id, action, reason) values (new.id, 'hidden',
      left(coalesce(nullif(why, ''), 'held for review: ' || new.held_for, 'moderator decision'), 300));
  else
    insert into public.moderation_log (case_id, action, reason) values (new.id, 'restored', 'shown again by a moderator');
  end if;
  return new;
end $$;

-- g) "I saw this pet" sightings (B005, owner decision 2026-11-27). A signed-in person adds where and when they saw a pet
--    from an open LOST post, with a short note and an optional map point. Only the person who sent it, the post's owner and
--    moderators can read it. The owner can hide it; the sender can delete it. Up to 10 a day per person (deleted ones
--    count), no phone numbers. Deleted with the post, with the sender's account, and 365 days after it was sent.
create table if not exists public.sightings (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  reporter_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  area text not null check (char_length(btrim(area)) between 1 and 120),
  seen_at timestamptz not null,
  note text check (char_length(note) <= 500),
  lat double precision check (lat between 10 and 35),
  lng double precision check (lng between 30 and 60),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists sightings_case_idx on public.sightings (case_id, created_at desc);
create index if not exists sightings_reporter_idx on public.sightings (reporter_id, created_at desc);
alter table public.sightings enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'sightings' and policyname = 'sightings: add to an open lost post') then
    create policy "sightings: add to an open lost post" on public.sightings for insert to authenticated with check (
      reporter_id = auth.uid() and public.can_post()
      and exists (select 1 from public.cases c where c.id = sightings.case_id and c.kind = 'lost' and c.status = 'open'
                  and c.held_for is null and c.owner_id <> auth.uid())); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'sightings' and policyname = 'sightings: sender, post owner and moderators read') then
    create policy "sightings: sender, post owner and moderators read" on public.sightings for select to authenticated using (
      reporter_id = auth.uid() or public.is_admin()
      or exists (select 1 from public.cases c where c.id = sightings.case_id and c.owner_id = auth.uid())); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'sightings' and policyname = 'sightings: post owner hides') then
    create policy "sightings: post owner hides" on public.sightings for update to authenticated
      using (public.is_admin() or exists (select 1 from public.cases c where c.id = sightings.case_id and c.owner_id = auth.uid()))
      with check (public.is_admin() or exists (select 1 from public.cases c where c.id = sightings.case_id and c.owner_id = auth.uid())); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'sightings' and policyname = 'sightings: sender or moderator deletes') then
    create policy "sightings: sender or moderator deletes" on public.sightings for delete to authenticated
      using (reporter_id = auth.uid() or public.is_admin()); end if;
end $$;
create or replace function public.guard_sighting() returns trigger language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if tg_op = 'UPDATE' then
    if auth.uid() is not null and not public.is_admin()
       and (new.id, new.case_id, new.reporter_id, new.area, new.seen_at, new.note, new.lat, new.lng, new.created_at)
           is distinct from (old.id, old.case_id, old.reporter_id, old.area, old.seen_at, old.note, old.lat, old.lng, old.created_at) then
      raise exception 'not_allowed: the post owner can only hide a sighting';
    end if;
    return new;
  end if;
  if auth.uid() is not null then new.created_at := now(); new.hidden := false; end if;
  if public.has_phone(new.area) or public.has_phone(new.note)
     or public.has_phone(concat_ws(' ', nullif(public.phone_edges(new.area), ''), nullif(public.phone_edges(new.note), ''))) then
    raise exception 'phone_in_text' using hint = 'Use private messages to share a number.';
  end if;
  if new.seen_at > now() + interval '1 hour' or new.seen_at < now() - interval '365 days' then
    raise exception 'bad_time: a sighting must be in the past year';
  end if;
  if auth.uid() is not null and not public.is_admin() then
    if (select count(*) from public.sightings where reporter_id = new.reporter_id and created_at > now() - interval '24 hours') >= 10 then
      raise exception 'rate_limit: sightings' using hint = 'Up to 10 sightings a day.';
    end if;
    select case when quota_day = current_date then sightings_quota else 0 end into n from public.profiles where user_id = new.reporter_id;
    if coalesce(n, 0) >= 10 then raise exception 'rate_limit: sightings' using hint = 'Up to 10 sightings a day, deleted ones included.'; end if;
    update public.profiles set sightings_quota = coalesce(n, 0) + 1,
      posts_quota = case when quota_day = current_date then posts_quota else 0 end, quota_day = current_date
      where user_id = new.reporter_id;
  end if;
  return new;
end $$;
revoke execute on function public.guard_sighting() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.sightings'::regclass and tgname = 'sightings_guard') then
    create trigger sightings_guard before insert or update on public.sightings for each row execute function public.guard_sighting(); end if;
end $$;
select cron.unschedule(jobid) from cron.job where jobname = 'lpf-sightings-retention';
select cron.schedule('lpf-sightings-retention', '37 3 * * *', $job$
  delete from public.sightings where created_at < now() - interval '365 days';
$job$);
