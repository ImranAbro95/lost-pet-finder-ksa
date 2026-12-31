-- Lost Pet Finder KSA – database setup.
-- Paste this whole file into Supabase > SQL Editor > New query, then press Run. Safe to run again.

-- 0. People: a profile per signed-in user, holding consent, adult confirmation, admin and blocked flags.
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  privacy_version text,
  accepted_at timestamptz,
  is_adult boolean not null default false,
  is_admin boolean not null default false,
  blocked boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

create or replace function public.is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_admin from public.profiles where user_id = auth.uid()), false) $$;
create or replace function public.can_post() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select accepted_at is not null and is_adult and not blocked from public.profiles where user_id = auth.uid()), false) $$;

drop policy if exists "profiles: read own, admin reads all" on public.profiles;
create policy "profiles: read own, admin reads all" on public.profiles for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "profiles: admin updates" on public.profiles;
create policy "profiles: admin updates" on public.profiles for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- Consent records (PDPL: consent must be provable: what, which version, when; and withdrawable).
create table if not exists public.consents (
  id bigserial primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  purpose text not null check (purpose in ('privacy_notice','terms','adult','public_post','public_whatsapp')),
  version text not null,
  given_at timestamptz not null default now(),
  withdrawn_at timestamptz
);
alter table public.consents enable row level security;
drop policy if exists "consents: read own" on public.consents;
create policy "consents: read own" on public.consents for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "consents: add own" on public.consents;
create policy "consents: add own" on public.consents for insert to authenticated with check (user_id = auth.uid());

-- Privacy action log (accountability): exports, deletions, consent changes. Kept without a link to the
-- account so it survives deletion, and removed after 5 years by the retention job.
create table if not exists public.privacy_log (
  id bigserial primary key,
  user_id uuid not null,
  action text not null check (action in ('accept','export','delete_post','delete_account','withdraw')),
  detail text,
  at timestamptz not null default now()
);
alter table public.privacy_log enable row level security;
drop policy if exists "privacy log: admin reads" on public.privacy_log;
create policy "privacy log: admin reads" on public.privacy_log for select to authenticated using (public.is_admin());

-- Accept the privacy notice and terms (called by the site after sign-in).
create or replace function public.accept_privacy(notice_version text, adult boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not adult then raise exception 'must be 18 or older'; end if;
  insert into public.profiles (user_id, privacy_version, accepted_at, is_adult)
    values (auth.uid(), notice_version, now(), true)
    on conflict (user_id) do update set privacy_version = excluded.privacy_version, accepted_at = now(), is_adult = true;
  insert into public.consents (user_id, purpose, version) values
    (auth.uid(), 'privacy_notice', notice_version), (auth.uid(), 'terms', notice_version), (auth.uid(), 'adult', notice_version);
  insert into public.privacy_log (user_id, action, detail) values (auth.uid(), 'accept', notice_version);
end $$;

create or replace function public.log_privacy(act text, info text default null) returns void
language sql security definer set search_path = public as $$
  insert into public.privacy_log (user_id, action, detail) select auth.uid(), act, left(info, 200) where auth.uid() is not null and act in ('export','delete_post','withdraw') $$;

-- Delete my account and everything linked to it (PDPL right to destruction). Photos are removed by the site first.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  insert into public.privacy_log (user_id, action) values (me, 'delete_account');
  delete from public.flags where reporter_id = me;
  delete from auth.users where id = me; -- cascades to profiles, consents, cases, photo fingerprints, marks, messages
end $$;
grant execute on function public.accept_privacy(text, boolean), public.log_privacy(text, text), public.delete_my_account() to authenticated;

-- 1. Cases: one row per lost or found pet report.
create table if not exists public.cases (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('lost','found')),
  species text not null check (species in ('cat','dog','bird','other')),
  pet_name text check (char_length(pet_name) <= 60),
  breed text check (char_length(breed) <= 80),
  sex text not null default 'unknown' check (sex in ('male','female','unknown')),
  age_group text not null default 'unknown' check (age_group in ('young','adult','senior','unknown')),
  colors text check (char_length(colors) <= 160),
  eye_color text check (char_length(eye_color) <= 40),
  markings text check (char_length(markings) <= 300),
  description text check (char_length(description) <= 2000),
  city text not null check (char_length(city) <= 60),
  district text check (char_length(district) <= 80),
  lat double precision check (lat between 10 and 35),
  lng double precision check (lng between 30 and 60),
  event_date date not null,
  photos text[] not null default '{}' check (cardinality(photos) <= 4),
  public_whatsapp text check (char_length(public_whatsapp) <= 20),
  reward text check (char_length(reward) <= 60),
  status text not null default 'open' check (status in ('open','reunited','closed','hidden')),
  created_at timestamptz not null default now()
);
-- Keep the status rule current when re-running on an older install.
alter table public.cases drop constraint if exists cases_status_check;
alter table public.cases add constraint cases_status_check check (status in ('open','reunited','closed','hidden'));
create index if not exists cases_kind_species_idx on public.cases (kind, species, status, created_at desc);
alter table public.cases enable row level security;
drop policy if exists "cases: anyone can read" on public.cases;
create policy "cases: anyone can read" on public.cases for select using (status <> 'hidden' or owner_id = auth.uid() or public.is_admin());
drop policy if exists "cases: create own" on public.cases;
create policy "cases: create own" on public.cases for insert to authenticated with check (owner_id = auth.uid() and public.can_post());
drop policy if exists "cases: edit own" on public.cases;
create policy "cases: edit own" on public.cases for update to authenticated using (owner_id = auth.uid() or public.is_admin()) with check (owner_id = auth.uid() or public.is_admin());
drop policy if exists "cases: delete own" on public.cases;
create policy "cases: delete own" on public.cases for delete to authenticated using (owner_id = auth.uid() or public.is_admin());

-- 2. Marks: an owner's private tracker (opened / possible / not my pet) for each suggested match.
create table if not exists public.marks (
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  case_id uuid not null references public.cases(id) on delete cascade,
  other_id uuid not null references public.cases(id) on delete cascade,
  state text not null check (state in ('opened','possible','not')),
  updated_at timestamptz not null default now(),
  primary key (owner_id, case_id, other_id)
);
alter table public.marks enable row level security;
drop policy if exists "marks: own only" on public.marks;
create policy "marks: own only" on public.marks for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- 3. Messages: private contact through the site, so phone numbers never have to be shown.
create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  from_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  to_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists messages_to_idx on public.messages (to_id, created_at desc);
alter table public.messages enable row level security;
drop policy if exists "messages: send as yourself" on public.messages;
create policy "messages: send as yourself" on public.messages for insert to authenticated with check (from_id = auth.uid() and from_id <> to_id and public.can_post());
drop policy if exists "messages: read your own" on public.messages;
create policy "messages: read your own" on public.messages for select to authenticated using (from_id = auth.uid() or to_id = auth.uid());

-- 4. Flags: "report this post" (spam, fake reward, wrong info). Only the project owner reads them, in the dashboard.
create table if not exists public.flags (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  reporter_id uuid not null default auth.uid(),
  reason text not null check (char_length(reason) <= 300),
  created_at timestamptz not null default now()
);
alter table public.flags enable row level security;
drop policy if exists "flags: anyone signed in can report" on public.flags;
create policy "flags: anyone signed in can report" on public.flags for insert to authenticated with check (reporter_id = auth.uid());
drop policy if exists "flags: admin reads and clears" on public.flags;
create policy "flags: admin reads and clears" on public.flags for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- 5. External leads. NOT IN USE (owner decision 2026-11-27, backlog B20261125211822): no job fills this table and the
--    site no longer reads it. Kept empty so older set-ups re-run without errors; only the case owner could read it.
create table if not exists public.external_leads (
  id uuid primary key default gen_random_uuid(),
  case_id uuid not null references public.cases(id) on delete cascade,
  source text not null,
  link text not null,
  title text,
  summary text,
  posted date,
  photo_check text,
  created_at timestamptz not null default now(),
  unique (case_id, link)
);
alter table public.external_leads enable row level security;
drop policy if exists "external leads: case owner reads" on public.external_leads;
create policy "external leads: case owner reads" on public.external_leads for select to authenticated
  using (exists (select 1 from public.cases c where c.id = case_id and c.owner_id = auth.uid()));

-- 6. Photo storage: a public bucket; each visitor can only add or delete files in their own folder.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pet-photos', 'pet-photos', true, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
drop policy if exists "photos: upload to own folder" on storage.objects;
create policy "photos: upload to own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'pet-photos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "photos: delete own" on storage.objects;
create policy "photos: delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'pet-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists "photos: list own, admin lists all" on storage.objects;
create policy "photos: list own, admin lists all" on storage.objects for select to authenticated
  using (bucket_id = 'pet-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- 7. AI photo matching: one "fingerprint" (vector) per photo view, made on the owner's device.
create extension if not exists vector with schema extensions;
create table if not exists public.photo_vectors (
  id bigserial primary key,
  case_id uuid not null references public.cases(id) on delete cascade,
  kind text not null check (kind in ('lost','found')),
  species text not null,
  photo_index int not null check (photo_index between 0 and 3),
  crop text not null check (crop in ('full','head')),
  model text not null check (char_length(model) <= 80),
  v extensions.vector not null,
  created_at timestamptz not null default now(),
  unique (case_id, photo_index, crop, model)
);
create index if not exists photo_vectors_lookup_idx on public.photo_vectors (kind, species, model);
alter table public.photo_vectors enable row level security;
-- Who may read fingerprints: see section 14 (only fingerprints of posts the reader may see).
drop policy if exists "vectors: anyone can read" on public.photo_vectors;
drop policy if exists "vectors: case owner writes" on public.photo_vectors;
create policy "vectors: case owner writes" on public.photo_vectors for all to authenticated
  using (exists (select 1 from public.cases c where c.id = photo_vectors.case_id and c.owner_id = auth.uid()))
  with check (exists (select 1 from public.cases c where c.id = photo_vectors.case_id and c.owner_id = auth.uid()
    and c.kind = photo_vectors.kind and c.species = photo_vectors.species));

-- Best photo similarity per open post of the wanted kind (1 = identical, 0 = unrelated). v1.17: replaced in section 18.
create or replace function public.match_photos(query extensions.vector, want_kind text, want_species text, model_name text, max_results int default 20)
returns table (case_id uuid, similarity double precision)
language sql stable
set search_path = public, extensions
as $$
  select pv.case_id, max(1 - (pv.v <=> query)) as similarity
  from public.photo_vectors pv
  join public.cases c on c.id = pv.case_id and c.status = 'open'
  where pv.kind = want_kind and pv.species = want_species and pv.model = model_name
    and vector_dims(pv.v) = vector_dims(query)
  group by pv.case_id
  order by similarity desc
  limit least(greatest(max_results, 1), 50);
$$;
grant execute on function public.match_photos(extensions.vector, text, text, text, int) to anon, authenticated;

-- 8. Retention (PDPL: keep data only as long as needed). Runs daily at 03:17 server time.
--    Open posts close after 120 days; closed, reunited and hidden posts are deleted after 365 days;
--    messages and reports after 365 days; the privacy log after 5 years.
--    Their photo files are removed by the daily photo clean-up (section 15).
create extension if not exists pg_cron;
select cron.unschedule(jobid) from cron.job where jobname = 'lpf-retention';
select cron.schedule('lpf-retention', '17 3 * * *', $job$
  update public.cases set status = 'closed' where status = 'open' and created_at < now() - interval '120 days';
  delete from public.cases where status in ('closed','reunited','hidden') and created_at < now() - interval '365 days';
  delete from public.messages where created_at < now() - interval '365 days';
  delete from public.flags where created_at < now() - interval '365 days';
  delete from public.privacy_log where at < now() - interval '5 years';
$job$);

-- 9. Make yourself the admin (run once, with your own Google email):
-- update public.profiles set is_admin = true where user_id = (select id from auth.users where email = 'you@gmail.com');

-- 10. Abuse protection (also checked in the site, guard.js):
--     a) no phone numbers in public text fields (they bypass the WhatsApp consent tick and attract scammers);
--     b) daily limits per person: 5 posts, 40 messages, 10 reports. The admin is not limited.
-- The phone check understands the same tricks as guard.js (keep both in step): Arabic-Indic, Persian and full-width digits,
-- invisible characters, separators (space . - ( ) _ / , * # – —), number words in English and Arabic, and O / l used for 0 / 1.
-- Dates (24/11/2026) and times (10:30) are set aside first so they are never mistaken for a number.
-- v1.17: phone_text, guard_case and guard_message are replaced in section 18 (more bypasses closed, posts held for review,
-- a daily creation counter so deleted posts still count, and per-person message limits).
create or replace function public.phone_text(t text) returns text language plpgsql immutable set search_path = public as $$
declare s text; prev text; w text[];
begin
  if t is null then return ''; end if;
  s := lower(translate(t, '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹０１２３４５６７８９إأآة', '012345678901234567890123456789اااه'));
  s := regexp_replace(s, '[​-‍⁠﻿]', '', 'g');
  foreach w slice 1 in array array[
    ['zero|oh','0'],['one','1'],['two','2'],['three','3'],['four','4'],['five','5'],['six','6'],['seven','7'],['eight','8'],['nine','9'],
    ['صفر','0'],['واحد|واحده','1'],['اثنين|اثنان|اثنتين|اثنتان','2'],['ثلاثه|ثلاث','3'],['اربعه|اربع','4'],['خمسه|خمس','5'],
    ['سته|ست','6'],['سبعه|سبع','7'],['ثمانيه|ثماني|ثمان','8'],['تسعه|تسع','9']] loop
    s := regexp_replace(s, '(^|[^a-z؀-ۿ])(?:' || w[1] || ')(?=[^a-z؀-ۿ]|$)', '\1' || w[2], 'g');
  end loop;
  loop
    prev := s;
    s := regexp_replace(regexp_replace(s, '(\d)o', '\10', 'g'), 'o(?=\d)', '0', 'g');
    s := regexp_replace(regexp_replace(s, '(\d)[il|]', '\11', 'g'), '[il|](?=\d)', '1', 'g');
    exit when s = prev;
  end loop;
  s := regexp_replace(s, '(^|\D)\d{1,4}[/.-]\d{1,2}[/.-]\d{2,4}(?!\d)', '\1 date ', 'g');
  s := regexp_replace(s, '(^|\D)\d{1,2}:\d{2}(?!\d)', '\1 time ', 'g');
  return regexp_replace(s, '(\d)[[:space:].()_/,*#–—-]+(?=\d)', '\1', 'g');
end $$;

create or replace function public.has_phone(t text) returns boolean language sql immutable set search_path = public as $$
  select coalesce(public.phone_text(t) ~ '(^|\D)((\+|00)?966|0)?5\d{8}(\D|$)|(\+|(^|\D)00)\d{9,14}(\D|$)|(^|\D)0[1-9]\d{7,9}(\D|$)', false)
$$;

-- Digits at the start and end of a field, so a number split across fields (breed "055", marks "123", description "4567") is caught.
create or replace function public.phone_edges(t text) returns text language plpgsql immutable set search_path = public as $$
declare s text := btrim(public.phone_text(t));
begin
  if s ~ '^\+?\d+$' then return s; end if;
  return concat_ws(' ', substring(s from '^\+?\d+'), substring(s from '\d+$'));
end $$;

create or replace function public.guard_case() returns trigger language plpgsql security definer set search_path = public as $$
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
  if tg_op = 'INSERT' and not public.is_admin()
     and (select count(*) from public.cases where owner_id = new.owner_id and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'rate_limit: posts' using hint = 'Up to 5 posts a day.';
  end if;
  return new;
end $$;
drop trigger if exists cases_guard on public.cases;
create trigger cases_guard before insert or update on public.cases for each row execute function public.guard_case();

create or replace function public.guard_message() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and (select count(*) from public.messages where from_id = new.from_id and created_at > now() - interval '24 hours') >= 40 then
    raise exception 'rate_limit: messages' using hint = 'Up to 40 messages a day.';
  end if;
  return new;
end $$;
drop trigger if exists messages_guard on public.messages;
create trigger messages_guard before insert on public.messages for each row execute function public.guard_message();

create or replace function public.guard_flag() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() and (select count(*) from public.flags where reporter_id = new.reporter_id and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'rate_limit: reports' using hint = 'Up to 10 reports a day.';
  end if;
  return new;
end $$;
drop trigger if exists flags_guard on public.flags;
create trigger flags_guard before insert on public.flags for each row execute function public.guard_flag();

-- 11. "Report this message" (v1.6): a person can report a private message they RECEIVED; moderators then see that one
--     message (the privacy notice already says moderators see reported messages). No DROP needed: safe to re-run.
alter table public.flags add column if not exists message_id uuid references public.messages(id) on delete cascade;
create index if not exists flags_message_idx on public.flags (message_id) where message_id is not null;
alter policy "flags: anyone signed in can report" on public.flags with check (
  reporter_id = auth.uid()
  and (flags.message_id is null
       or exists (select 1 from public.messages m where m.id = flags.message_id and m.to_id = auth.uid() and m.case_id = flags.case_id)));
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'messages' and policyname = 'messages: moderators read reported') then
    create policy "messages: moderators read reported" on public.messages for select to authenticated
      using (public.is_admin() and exists (select 1 from public.flags f where f.message_id = messages.id));
  end if;
end $$;

-- 12. Security hardening (backlog B20261124142946). No DROP; safe to re-run.
-- a) The server sets created_at on every insert made by a signed-in person (a client-sent date would dodge the daily limits).
create or replace function public.stamp_created_at() returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null then new.created_at := now(); end if;
  return new;
end $$;
-- b) Owner edits cannot undo moderation, change who owns a post, or reset its age.
create or replace function public.guard_case_owner_edit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if; -- service jobs (retention) and moderators
  if not public.can_post() then raise exception 'not_allowed: blocked'; end if;
  if new.owner_id is distinct from old.owner_id or new.created_at is distinct from old.created_at or new.id is distinct from old.id then
    raise exception 'not_allowed: fixed fields';
  end if;
  if old.status = 'hidden' and new.status is distinct from 'hidden' then raise exception 'not_allowed: hidden by moderator'; end if;
  if new.status = 'hidden' and old.status is distinct from 'hidden' then raise exception 'not_allowed: only moderators hide posts'; end if;
  return new;
end $$;
-- c) Photos must be files in this project's own bucket, in the poster's folder.
create or replace function public.guard_case_photos() returns trigger language plpgsql set search_path = public as $$
declare p text;
begin
  foreach p in array coalesce(new.photos, '{}') loop
    if p !~ ('^https://[a-z0-9]{20}\.supabase\.co/storage/v1/object/public/pet-photos/' || new.owner_id::text || '/[A-Za-z0-9._-]+$') then
      raise exception 'bad_photo_url';
    end if;
  end loop;
  return new;
end $$;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.cases'::regclass and tgname = 'cases_0_stamp') then
    create trigger cases_0_stamp before insert on public.cases for each row execute function public.stamp_created_at(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.messages'::regclass and tgname = 'messages_0_stamp') then
    create trigger messages_0_stamp before insert on public.messages for each row execute function public.stamp_created_at(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.flags'::regclass and tgname = 'flags_0_stamp') then
    create trigger flags_0_stamp before insert on public.flags for each row execute function public.stamp_created_at(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.cases'::regclass and tgname = 'cases_owner_edit_guard') then
    create trigger cases_owner_edit_guard before update on public.cases for each row execute function public.guard_case_owner_edit(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.cases'::regclass and tgname = 'cases_photos_guard') then
    create trigger cases_photos_guard before insert or update of photos on public.cases for each row execute function public.guard_case_photos(); end if;
end $$;
-- d) Messages: only to the post owner (post not hidden), or the post owner replying to someone who wrote about that post.
--    The "who may I write to" test is a security-definer function: a policy on messages that reads messages directly
--    fails with "infinite recursion detected in policy" (tested on PostgreSQL 16).
create or replace function public.may_message(p_case uuid, p_to uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.cases c where c.id = p_case and c.owner_id = p_to and c.status <> 'hidden')
      or exists (select 1 from public.cases c join public.messages m on m.case_id = c.id
                 where c.id = p_case and c.owner_id = auth.uid() and m.from_id = p_to and m.to_id = auth.uid()) $$;
revoke execute on function public.may_message(uuid, uuid) from public, anon;
grant execute on function public.may_message(uuid, uuid) to authenticated;
alter policy "messages: send as yourself" on public.messages with check (
  from_id = auth.uid() and from_id <> to_id and public.can_post() and public.may_message(case_id, to_id));
-- e) Storage: only people allowed to post may upload.
alter policy "photos: upload to own folder" on storage.objects
  with check (bucket_id = 'pet-photos' and (storage.foldername(name))[1] = auth.uid()::text and public.can_post());
-- f) Fingerprints: known models only, sane size (not valid = existing rows are not re-checked).
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.photo_vectors'::regclass and conname = 'photo_vectors_model_known') then
    alter table public.photo_vectors add constraint photo_vectors_model_known
      check (model in ('basic-colour-v1','Xenova/dinov2-small','Xenova/clip-vit-base-patch32')) not valid; end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.photo_vectors'::regclass and conname = 'photo_vectors_dims') then
    alter table public.photo_vectors add constraint photo_vectors_dims check (extensions.vector_dims(v) <= 1024) not valid; end if;
end $$;

-- 13. Consent withdrawal (backlog B20261125211823). No DROP; safe to re-run.
-- a) A closed or reunited post never keeps a WhatsApp number (also when the daily retention job closes it).
--    Reopening does not bring it back: the owner adds it again by editing the post, which records a new consent.
create or replace function public.clear_whatsapp_when_closed() returns trigger language plpgsql set search_path = public as $$
begin
  if new.status in ('closed','reunited') then new.public_whatsapp := null; end if;
  return new;
end $$;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.cases'::regclass and tgname = 'cases_whatsapp_closed') then
    create trigger cases_whatsapp_closed before insert or update on public.cases for each row execute function public.clear_whatsapp_when_closed(); end if;
end $$;
update public.cases set public_whatsapp = null where status in ('closed','reunited') and public_whatsapp is not null;
-- b) "Remove my WhatsApp number" (My account): clears it from all my posts, marks my WhatsApp consents withdrawn, logs it.
create or replace function public.withdraw_whatsapp() returns integer
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n integer;
begin
  if me is null then raise exception 'not signed in'; end if;
  update public.cases set public_whatsapp = null where owner_id = me and public_whatsapp is not null;
  get diagnostics n = row_count;
  update public.consents set withdrawn_at = now() where user_id = me and purpose = 'public_whatsapp' and withdrawn_at is null;
  insert into public.privacy_log (user_id, action, detail) values (me, 'withdraw', 'public_whatsapp');
  return n;
end $$;
revoke execute on function public.withdraw_whatsapp() from public, anon;
grant execute on function public.withdraw_whatsapp() to authenticated;

-- 14. Fingerprint visibility (backlog B20261125211700). No DROP; safe to re-run.
-- Fingerprints follow their post: a hidden post's fingerprints are readable only by its owner and moderators, the same
-- people who can read the post itself (the check runs through the "cases: anyone can read" rule).
do $$ begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'photo_vectors' and policyname = 'vectors: anyone can read') then
    alter policy "vectors: anyone can read" on public.photo_vectors rename to "vectors: read when the post is visible";
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'photo_vectors' and policyname = 'vectors: read when the post is visible') then
    create policy "vectors: read when the post is visible" on public.photo_vectors for select using (false);
  end if;
end $$;
alter policy "vectors: read when the post is visible" on public.photo_vectors
  using (exists (select 1 from public.cases c where c.id = photo_vectors.case_id));

-- 15. Photo files leave with their post (backlog B20261125211824). No DROP; safe to re-run.
-- Photo files leave with their post. Deleting a post in any way (the owner, a moderator, "Delete my account" or the daily
-- retention job) puts its photo files on a removal list; so does taking a photo off a post while editing. Database code
-- cannot delete storage files itself, so the Edge Function "lpf-photo-cleanup" (supabase/functions/lpf-photo-cleanup)
-- removes them through the Storage API every day at 03:47, after the retention job. It also removes files that no post
-- uses (e.g. an upload that was never published) once they are 2 days old. A file a post still uses is never removed.
create table if not exists public.photo_removals (
  path text primary key,
  queued_at timestamptz not null default now(),
  tries integer not null default 0
);
alter table public.photo_removals enable row level security; -- no rules on purpose: only the clean-up function can use it
revoke all on public.photo_removals from anon, authenticated;
-- Settings only the server uses (no rules: nobody can read them through the site).
create table if not exists public.lpf_settings (key text primary key, value text not null);
alter table public.lpf_settings enable row level security;
revoke all on public.lpf_settings from anon, authenticated;

-- 'https://x.supabase.co/storage/v1/object/public/pet-photos/<user>/<file>' -> '<user>/<file>' (null for anything else)
create or replace function public.photo_path(url text) returns text language sql immutable set search_path = public as $$
  select nullif(split_part(coalesce(url, ''), '/storage/v1/object/public/pet-photos/', 2), '') $$;

create or replace function public.queue_photo_removal() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' then
    insert into public.photo_removals (path)
      select distinct public.photo_path(u) from unnest(old.photos) u where public.photo_path(u) is not null
      on conflict (path) do nothing;
  else
    insert into public.photo_removals (path)
      select distinct public.photo_path(u) from unnest(old.photos) u
      where public.photo_path(u) is not null and not (u = any(coalesce(new.photos, '{}')))
      on conflict (path) do nothing;
  end if;
  return null;
end $$;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.cases'::regclass and tgname = 'cases_queue_photo_removal') then
    create trigger cases_queue_photo_removal after delete or update of photos on public.cases
      for each row execute function public.queue_photo_removal(); end if;
end $$;

-- Called only by the clean-up function (service role): adds unused files older than 2 days, drops any path a post still
-- uses, and returns up to max_rows paths to remove. Runs at most once every 10 minutes.
create or replace function public.photo_cleanup_batch(max_rows integer default 1000) returns setof text
language plpgsql security definer set search_path = public as $$
declare last_run timestamptz;
begin
  select value::timestamptz into last_run from public.lpf_settings where key = 'photo_cleanup_last';
  if last_run is not null and last_run > now() - interval '10 minutes' then raise exception 'too_soon'; end if;
  insert into public.lpf_settings (key, value) values ('photo_cleanup_last', now()::text)
    on conflict (key) do update set value = excluded.value;
  insert into public.photo_removals (path)
    select o.name from storage.objects o
    where o.bucket_id = 'pet-photos' and o.created_at < now() - interval '2 days'
      and not exists (select 1 from public.cases c, unnest(c.photos) u where public.photo_path(u) = o.name)
    on conflict (path) do nothing;
  delete from public.photo_removals r
    where exists (select 1 from public.cases c, unnest(c.photos) u where public.photo_path(u) = r.path);
  return query
    update public.photo_removals r set tries = r.tries + 1
    where r.path in (select q.path from public.photo_removals q order by q.queued_at, q.path limit least(greatest(max_rows, 1), 1000))
    returning r.path;
end $$;
-- Called after the files are gone: takes them off the list.
create or replace function public.photo_cleanup_done(done text[]) returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from public.photo_removals where path = any(done);
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.photo_cleanup_batch(integer), public.photo_cleanup_done(text[]) from public, anon, authenticated;
grant execute on function public.photo_cleanup_batch(integer), public.photo_cleanup_done(text[]) to service_role;

-- Daily call of the clean-up function. It runs only once 'project_url' is set (one time, after deploying the function):
-- insert into public.lpf_settings (key, value) values ('project_url', 'https://<project-ref>.supabase.co') on conflict (key) do update set value = excluded.value;
create extension if not exists pg_net;
select cron.unschedule(jobid) from cron.job where jobname = 'lpf-photo-cleanup';
select cron.schedule('lpf-photo-cleanup', '47 3 * * *', $job$
  select net.http_post(url := s.value || '/functions/v1/lpf-photo-cleanup', body := '{}'::jsonb, timeout_milliseconds := 60000)
  from public.lpf_settings s where s.key = 'project_url' and s.value ~ '^https://[a-z0-9]+\.supabase\.co$';
$job$);

-- 16. Removal log (backlog B004, owner decision 2026-11-27). No DROP; safe to re-run.
-- Every time a moderator hides a post or shows it again, the database writes one line: when, which post, what, and why
-- (the reasons people gave in their reports, or "moderator decision"). No person's id or email is kept. Only moderators
-- read it (Moderation page); nobody can add, change or delete lines through the site. Lines are removed after 365 days.
create table if not exists public.moderation_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  case_id uuid not null,
  action text not null check (action in ('hidden','restored')),
  reason text not null check (char_length(reason) <= 300)
);
alter table public.moderation_log enable row level security;
revoke all on public.moderation_log from anon, authenticated;
grant select on public.moderation_log to authenticated;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'moderation_log' and policyname = 'removal log: moderators read') then
    create policy "removal log: moderators read" on public.moderation_log for select to authenticated using (public.is_admin()); end if;
end $$;
create or replace function public.log_moderation() returns trigger language plpgsql security definer set search_path = public as $$
declare why text;
begin
  if (old.status = 'hidden') = (new.status = 'hidden') then return new; end if;
  if new.status = 'hidden' then
    select string_agg(r, '; ') into why from (select distinct left(f.reason, 120) as r from public.flags f where f.case_id = new.id order by 1 limit 3) x;
    insert into public.moderation_log (case_id, action, reason) values (new.id, 'hidden', left(coalesce(nullif(why, ''), 'moderator decision'), 300));
  else
    insert into public.moderation_log (case_id, action, reason) values (new.id, 'restored', 'shown again by a moderator');
  end if;
  return new;
end $$;
revoke execute on function public.log_moderation() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.cases'::regclass and tgname = 'cases_log_moderation') then
    create trigger cases_log_moderation after update of status on public.cases for each row execute function public.log_moderation(); end if;
end $$;
select cron.unschedule(jobid) from cron.job where jobname = 'lpf-removal-log-retention';
select cron.schedule('lpf-removal-log-retention', '27 3 * * *', $job$
  delete from public.moderation_log where at < now() - interval '365 days';
$job$);

-- 17. "Download my data" includes your own reports (backlog B20261125211825). No DROP; safe to re-run.
-- A signed-in person can read the reports they sent themselves (reason, time, which post or message), so the export
-- can include them. Other people's reports stay readable only by moderators.
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'flags' and policyname = 'flags: reporter reads own') then
    create policy "flags: reporter reads own" on public.flags for select to authenticated using (reporter_id = auth.uid()); end if;
end $$;

-- 18. v1.17 (backlog B005, B20261124143045, B20261124143046, B20261202092317, owner approval 2026-12-04). No DROP; safe to re-run.
--     Replaces phone_text (section 10), guard_case and guard_message (section 10), may_message (section 12), match_photos
--     (section 7) and log_moderation (section 16) with the versions below; earlier sections keep the older text so older
--     migrations still match this file.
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

-- 19. v1.18 (owner approval 2026-12-04, board document): Pet care, Adoption (free only), Vets & health, Help. No DROP; safe to re-run.
--     Replaces photo_cleanup_batch (section 15) and delete_my_account (section 0) with the versions below; earlier sections keep
--     the older text so older migrations still match this file. The Help bot needs nothing here: questions never leave the browser.
-- a) Screening for the new pages. Same patterns as guard.js MORE_RULES and MORE_FREE (keep in step). Text that mentions money,
--    payment, a deposit, shipping, delivery, a courier, a rehoming fee or insurance is held as 'payment'; a wild or exotic animal
--    as 'wild'; then the v1.17 screen_text runs ('sale', 'payment', 'insult', 'impersonation', 'contact'). "No fee" is set aside.
-- Updated by v1.28 (B20261207043300): the v1.24 screen_more (AED, dirham, PKR, rupees, JazzCash, Easypaisa), so replaying
-- the migration files in filename order never undoes it. Keep identical to the v1.24 screen_more in schema.sql section 22.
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
-- Phone numbers in any of these public texts, or split across them (same as guard.js textsHavePhone).
create or replace function public.texts_have_phone(variadic t text[]) returns boolean language sql immutable set search_path = public as $$
  select coalesce(bool_or(public.has_phone(x)), false)
      or public.has_phone((select string_agg(nullif(public.phone_edges(x), ''), ' ') from unnest(t) x))
  from unnest(t) x $$;

-- b) Monthly counter for adoption listings (only a number and the month, no content), so deleting a listing does not reset it.
alter table public.profiles add column if not exists adopt_month date;
alter table public.profiles add column if not exists adopt_quota integer not null default 0;

-- c) Pet care (neighbour sitting). Public: species, dates, city and DISTRICT only (there is no address column at all) and the
--    care needs. Signed-in neighbours offer help with a short note; the owner accepts ONE offer, and only then a private chat
--    opens for the two of them (section f). Everything is a free favour: money words and wild animals are held for review.
create table if not exists public.care_requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  species text not null check (species in ('cat','dog','bird','rabbit','rodent')),
  start_date date not null,
  end_date date not null,
  city text not null check (char_length(city) <= 60),
  district text not null check (char_length(btrim(district)) between 1 and 80),
  needs text not null check (char_length(btrim(needs)) between 1 and 1000),
  acks boolean not null default false check (acks),
  status text not null default 'open' check (status in ('open','matched','done','closed','hidden')),
  held_for text check (held_for in ('wild','payment','sale','insult','impersonation','contact')),
  accepted_offer uuid,
  thank_note text check (char_length(thank_note) <= 300),
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint care_requests_dates check (end_date >= start_date and end_date <= start_date + 30)
);
create index if not exists care_requests_open_idx on public.care_requests (status, city, start_date);
create index if not exists care_requests_owner_idx on public.care_requests (owner_id, status);
create table if not exists public.care_offers (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.care_requests(id) on delete cascade,
  helper_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  note text not null check (char_length(btrim(note)) between 1 and 300),
  acks boolean not null default false check (acks),
  status text not null default 'pending' check (status in ('pending','accepted','not_chosen','hidden')),
  held_for text check (held_for in ('wild','payment','sale','insult','impersonation','contact')),
  created_at timestamptz not null default now(),
  unique (request_id, helper_id)
);
create index if not exists care_offers_helper_idx on public.care_offers (helper_id, created_at desc);

-- d) Adoption (free only). Public: species, photos, age, sex, vaccinated / neutered, temperament, city and district.
create table if not exists public.adoption_listings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  species text not null check (species in ('cat','dog','bird','rabbit','rodent')),
  pet_name text check (char_length(pet_name) <= 60),
  age_group text not null default 'unknown' check (age_group in ('young','adult','senior','unknown')),
  sex text not null default 'unknown' check (sex in ('male','female','unknown')),
  vaccinated text not null default 'unknown' check (vaccinated in ('yes','no','unknown')),
  neutered text not null default 'unknown' check (neutered in ('yes','no','unknown')),
  temperament text not null check (char_length(btrim(temperament)) between 1 and 500),
  city text not null check (char_length(city) <= 60),
  district text not null check (char_length(btrim(district)) between 1 and 80),
  photos text[] not null default '{}' check (cardinality(photos) <= 4),
  photo_hashes text[] not null default '{}' check (cardinality(photo_hashes) <= 4),
  photo_reused boolean not null default false,
  acks boolean not null default false check (acks),
  status text not null default 'open' check (status in ('open','matched','adopted','closed','hidden')),
  held_for text check (held_for in ('wild','payment','sale','insult','impersonation','contact')),
  chosen_app uuid,
  closed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists adoption_listings_open_idx on public.adoption_listings (status, city, created_at desc);
create table if not exists public.adoption_applications (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.adoption_listings(id) on delete cascade,
  applicant_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  home_type text not null check (home_type in ('house','apartment','other')),
  other_pets text check (char_length(other_pets) <= 200),
  experience text check (char_length(experience) <= 500),
  acks boolean not null default false check (acks),
  status text not null default 'pending' check (status in ('pending','chosen','not_chosen','hidden')),
  held_for text check (held_for in ('wild','payment','sale','insult','impersonation','contact')),
  created_at timestamptz not null default now(),
  unique (listing_id, applicant_id)
);
create index if not exists adoption_applications_applicant_idx on public.adoption_applications (applicant_id, created_at desc);

-- e) Who is who (security definer, so the rules below never read a table whose own rules read them back: that would be
--    "infinite recursion detected in policy").
create or replace function public.care_owner(r uuid) returns uuid language sql stable security definer set search_path = public as $$
  select owner_id from public.care_requests where id = r $$;
create or replace function public.care_helper(r uuid) returns uuid language sql stable security definer set search_path = public as $$
  select o.helper_id from public.care_requests q join public.care_offers o on o.id = q.accepted_offer and o.status = 'accepted' where q.id = r $$;
create or replace function public.adopt_owner(l uuid) returns uuid language sql stable security definer set search_path = public as $$
  select owner_id from public.adoption_listings where id = l $$;
create or replace function public.adopt_adopter(l uuid) returns uuid language sql stable security definer set search_path = public as $$
  select a.applicant_id from public.adoption_listings x join public.adoption_applications a on a.id = x.chosen_app and a.status = 'chosen' where x.id = l $$;
create or replace function public.adopt_applied(l uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.adoption_applications where listing_id = l and applicant_id = auth.uid()) $$;
revoke execute on function public.care_owner(uuid), public.care_helper(uuid), public.adopt_owner(uuid), public.adopt_adopter(uuid), public.adopt_applied(uuid) from public;
grant execute on function public.care_owner(uuid), public.care_helper(uuid), public.adopt_owner(uuid), public.adopt_adopter(uuid), public.adopt_applied(uuid) to anon, authenticated;

alter table public.care_requests enable row level security;
alter table public.care_offers enable row level security;
alter table public.adoption_listings enable row level security;
alter table public.adoption_applications enable row level security;
do $$ begin
  -- Care requests: the public sees open requests that are not held; the owner, the accepted helper and moderators see more.
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'care_requests' and policyname = 'care: public reads open, parties read theirs') then
    create policy "care: public reads open, parties read theirs" on public.care_requests for select using (
      (status = 'open' and held_for is null) or owner_id = auth.uid() or public.is_admin() or public.care_helper(id) = auth.uid()); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'care_requests' and policyname = 'care: create own') then
    create policy "care: create own" on public.care_requests for insert to authenticated with check (owner_id = auth.uid() and public.can_post()); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'care_requests' and policyname = 'care: moderators update') then
    create policy "care: moderators update" on public.care_requests for update to authenticated using (public.is_admin()) with check (public.is_admin()); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'care_requests' and policyname = 'care: owner or moderator deletes') then
    create policy "care: owner or moderator deletes" on public.care_requests for delete to authenticated using (owner_id = auth.uid() or public.is_admin()); end if;
  -- Offers: the helper and moderators; the request owner sees offers that are not held.
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'care_offers' and policyname = 'care offers: helper, request owner, moderators read') then
    create policy "care offers: helper, request owner, moderators read" on public.care_offers for select to authenticated using (
      helper_id = auth.uid() or public.is_admin()
      or (public.care_owner(request_id) = auth.uid() and held_for is null and status <> 'hidden')); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'care_offers' and policyname = 'care offers: offer as yourself') then
    create policy "care offers: offer as yourself" on public.care_offers for insert to authenticated with check (helper_id = auth.uid() and public.can_post()); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'care_offers' and policyname = 'care offers: moderators update') then
    create policy "care offers: moderators update" on public.care_offers for update to authenticated using (public.is_admin()) with check (public.is_admin()); end if;
  -- Adoption listings: the public sees open listings that are not held; the lister, every applicant (to see "found a home")
  -- and moderators see more.
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'adoption_listings' and policyname = 'adoption: public reads open, parties read theirs') then
    create policy "adoption: public reads open, parties read theirs" on public.adoption_listings for select using (
      (status = 'open' and held_for is null) or owner_id = auth.uid() or public.is_admin() or public.adopt_applied(id)); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'adoption_listings' and policyname = 'adoption: create own') then
    create policy "adoption: create own" on public.adoption_listings for insert to authenticated with check (owner_id = auth.uid() and public.can_post()); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'adoption_listings' and policyname = 'adoption: moderators update') then
    create policy "adoption: moderators update" on public.adoption_listings for update to authenticated using (public.is_admin()) with check (public.is_admin()); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'adoption_listings' and policyname = 'adoption: owner or moderator deletes') then
    create policy "adoption: owner or moderator deletes" on public.adoption_listings for delete to authenticated using (owner_id = auth.uid() or public.is_admin()); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'adoption_applications' and policyname = 'adoption apps: applicant, lister, moderators read') then
    create policy "adoption apps: applicant, lister, moderators read" on public.adoption_applications for select to authenticated using (
      applicant_id = auth.uid() or public.is_admin()
      or (public.adopt_owner(listing_id) = auth.uid() and held_for is null and status <> 'hidden')); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'adoption_applications' and policyname = 'adoption apps: apply as yourself') then
    create policy "adoption apps: apply as yourself" on public.adoption_applications for insert to authenticated with check (applicant_id = auth.uid() and public.can_post()); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'adoption_applications' and policyname = 'adoption apps: moderators update') then
    create policy "adoption apps: moderators update" on public.adoption_applications for update to authenticated using (public.is_admin()) with check (public.is_admin()); end if;
end $$;

-- Guards: dates, phone numbers, screening, limits (3 open care requests, 5 offers a day, 3 listings a month, 5 applications a
-- day), "not on your own", and closed_at (the 365-day retention clock starts when a request or listing closes).
create or replace function public.guard_care_request() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_at := now(); new.status := 'open'; new.accepted_offer := null; new.thank_note := null; new.closed_at := null; new.held_for := null;
      if new.start_date < current_date then raise exception 'bad_dates: the care must start today or later'; end if;
    end if;
    if new.end_date < new.start_date or new.end_date > new.start_date + 30 then raise exception 'bad_dates: at most 30 days'; end if;
    if public.texts_have_phone(new.district, new.needs) then raise exception 'phone_in_text' using hint = 'The chat opens after you accept an offer.'; end if;
    if auth.uid() is not null and not public.is_admin() then
      if (select count(*) from public.care_requests where owner_id = new.owner_id and status in ('open','matched')) >= 3 then
        raise exception 'rate_limit: care requests' using hint = 'Up to 3 open care requests.';
      end if;
      new.held_for := public.screen_more(concat_ws(' | ', new.district, new.needs));
    end if;
  else
    if new.status is distinct from old.status then
      new.closed_at := case when new.status in ('done','closed','hidden') then now() else null end;
    end if;
  end if;
  return new;
end $$;
create or replace function public.guard_care_offer() returns trigger language plpgsql security definer set search_path = public as $$
declare r public.care_requests;
begin
  if tg_op = 'UPDATE' then return new; end if;
  select * into r from public.care_requests where id = new.request_id;
  if not found or r.status <> 'open' or r.held_for is not null then raise exception 'not_allowed: this request is not open'; end if;
  if r.owner_id = new.helper_id then raise exception 'not_allowed: you cannot offer on your own request'; end if;
  if public.texts_have_phone(new.note) then raise exception 'phone_in_text' using hint = 'The chat opens if the owner accepts your offer.'; end if;
  if auth.uid() is not null then
    new.created_at := now(); new.status := 'pending'; new.held_for := null;
    if not public.is_admin() then
      if (select count(*) from public.care_offers where helper_id = new.helper_id and created_at > now() - interval '24 hours') >= 5 then
        raise exception 'rate_limit: care offers' using hint = 'Up to 5 offers a day.';
      end if;
      new.held_for := public.screen_more(new.note);
    end if;
  end if;
  return new;
end $$;
create or replace function public.guard_adoption_listing() returns trigger language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then
      new.created_at := now(); new.status := 'open'; new.chosen_app := null; new.closed_at := null; new.held_for := null; new.photo_reused := false;
    end if;
    if public.texts_have_phone(new.pet_name, new.temperament, new.district) then raise exception 'phone_in_text' using hint = 'The chat opens after you choose an adopter.'; end if;
    -- A photo already used by another person's adoption listing (same file address or same picture fingerprint) is flagged.
    if exists (select 1 from public.adoption_listings x where x.owner_id <> new.owner_id
               and (x.photos && new.photos or (cardinality(new.photo_hashes) > 0 and x.photo_hashes && new.photo_hashes))) then
      new.photo_reused := true;
    end if;
    if auth.uid() is not null and not public.is_admin() then
      select case when adopt_month = date_trunc('month', now())::date then adopt_quota else 0 end into n from public.profiles where user_id = new.owner_id;
      if coalesce(n, 0) >= 3 or (select count(*) from public.adoption_listings where owner_id = new.owner_id and created_at >= date_trunc('month', now())) >= 3 then
        raise exception 'rate_limit: adoption listings' using hint = 'Up to 3 adoption listings a month.';
      end if;
      update public.profiles set adopt_quota = coalesce(n, 0) + 1, adopt_month = date_trunc('month', now())::date where user_id = new.owner_id;
      new.held_for := public.screen_more(concat_ws(' | ', new.pet_name, new.temperament, new.district));
    end if;
  else
    if new.status is distinct from old.status then
      new.closed_at := case when new.status in ('adopted','closed','hidden') then now() else null end;
    end if;
  end if;
  return new;
end $$;
create or replace function public.guard_adoption_application() returns trigger language plpgsql security definer set search_path = public as $$
declare x public.adoption_listings;
begin
  if tg_op = 'UPDATE' then return new; end if;
  select * into x from public.adoption_listings where id = new.listing_id;
  if not found or x.status <> 'open' or x.held_for is not null then raise exception 'not_allowed: this listing is not open'; end if;
  if x.owner_id = new.applicant_id then raise exception 'not_allowed: you cannot apply for your own listing'; end if;
  if public.texts_have_phone(new.other_pets, new.experience) then raise exception 'phone_in_text' using hint = 'The chat opens if the lister chooses you.'; end if;
  if auth.uid() is not null then
    new.created_at := now(); new.status := 'pending'; new.held_for := null;
    if not public.is_admin() then
      if (select count(*) from public.adoption_applications where applicant_id = new.applicant_id and created_at > now() - interval '24 hours') >= 5 then
        raise exception 'rate_limit: adoption applications' using hint = 'Up to 5 applications a day.';
      end if;
      new.held_for := public.screen_more(concat_ws(' | ', new.other_pets, new.experience));
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.guard_care_request(), public.guard_care_offer(), public.guard_adoption_listing(), public.guard_adoption_application() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.care_requests'::regclass and tgname = 'care_requests_guard') then
    create trigger care_requests_guard before insert or update on public.care_requests for each row execute function public.guard_care_request(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.care_offers'::regclass and tgname = 'care_offers_guard') then
    create trigger care_offers_guard before insert or update on public.care_offers for each row execute function public.guard_care_offer(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.adoption_listings'::regclass and tgname = 'adoption_listings_guard') then
    create trigger adoption_listings_guard before insert or update on public.adoption_listings for each row execute function public.guard_adoption_listing(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.adoption_applications'::regclass and tgname = 'adoption_applications_guard') then
    create trigger adoption_applications_guard before insert or update on public.adoption_applications for each row execute function public.guard_adoption_application(); end if;
  -- Adoption photos follow the same rules as post photos (section 12 c and section 15): own bucket and folder only, and the
  -- files leave with the listing.
  if not exists (select 1 from pg_trigger where tgrelid = 'public.adoption_listings'::regclass and tgname = 'adoption_photos_guard') then
    create trigger adoption_photos_guard before insert or update of photos on public.adoption_listings for each row execute function public.guard_case_photos(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.adoption_listings'::regclass and tgname = 'adoption_queue_photo_removal') then
    create trigger adoption_queue_photo_removal after delete or update of photos on public.adoption_listings for each row execute function public.queue_photo_removal(); end if;
end $$;

-- The owner's buttons (owners cannot edit these rows directly; these functions check who is asking).
create or replace function public.accept_care_offer(p_offer uuid) returns void language plpgsql security definer set search_path = public as $$
declare o public.care_offers; r public.care_requests;
begin
  select * into o from public.care_offers where id = p_offer;
  if not found then raise exception 'not_allowed: no such offer'; end if;
  select * into r from public.care_requests where id = o.request_id for update;
  if auth.uid() is null or r.owner_id <> auth.uid() or not public.can_post() then raise exception 'not_allowed: not your request'; end if;
  if r.status <> 'open' then raise exception 'not_allowed: an offer was already accepted'; end if;
  if o.status <> 'pending' or o.held_for is not null then raise exception 'not_allowed: this offer cannot be accepted'; end if;
  update public.care_offers set status = 'accepted' where id = p_offer;
  update public.care_offers set status = 'not_chosen' where request_id = r.id and id <> p_offer and status = 'pending';
  update public.care_requests set status = 'matched', accepted_offer = p_offer where id = r.id;
end $$;
create or replace function public.finish_care(p_request uuid, p_done boolean, p_note text default null) returns void language plpgsql security definer set search_path = public as $$
declare r public.care_requests;
begin
  select * into r from public.care_requests where id = p_request for update;
  if not found or auth.uid() is null or r.owner_id <> auth.uid() then raise exception 'not_allowed: not your request'; end if;
  if r.status not in ('open','matched') then raise exception 'not_allowed: already closed'; end if;
  if public.texts_have_phone(p_note) then raise exception 'phone_in_text'; end if;
  update public.care_requests set status = case when p_done and r.status = 'matched' then 'done' else 'closed' end,
    thank_note = left(nullif(btrim(p_note), ''), 300) where id = p_request;
end $$;
create or replace function public.choose_adopter(p_app uuid) returns void language plpgsql security definer set search_path = public as $$
declare a public.adoption_applications; x public.adoption_listings;
begin
  select * into a from public.adoption_applications where id = p_app;
  if not found then raise exception 'not_allowed: no such application'; end if;
  select * into x from public.adoption_listings where id = a.listing_id for update;
  if auth.uid() is null or x.owner_id <> auth.uid() or not public.can_post() then raise exception 'not_allowed: not your listing'; end if;
  if x.status <> 'open' then raise exception 'not_allowed: an adopter was already chosen'; end if;
  if a.status <> 'pending' or a.held_for is not null then raise exception 'not_allowed: this application cannot be chosen'; end if;
  update public.adoption_applications set status = 'chosen' where id = p_app;
  update public.adoption_applications set status = 'not_chosen' where listing_id = x.id and id <> p_app and status = 'pending';
  update public.adoption_listings set status = 'matched', chosen_app = p_app where id = x.id;
end $$;
create or replace function public.finish_adoption(p_listing uuid, p_adopted boolean) returns void language plpgsql security definer set search_path = public as $$
declare x public.adoption_listings;
begin
  select * into x from public.adoption_listings where id = p_listing for update;
  if not found or auth.uid() is null or x.owner_id <> auth.uid() then raise exception 'not_allowed: not your listing'; end if;
  if x.status not in ('open','matched') then raise exception 'not_allowed: already closed'; end if;
  update public.adoption_listings set status = case when p_adopted and x.status = 'matched' then 'adopted' else 'closed' end where id = p_listing;
  update public.adoption_applications set status = 'not_chosen' where listing_id = p_listing and status = 'pending';
end $$;
revoke execute on function public.accept_care_offer(uuid), public.finish_care(uuid, boolean, text), public.choose_adopter(uuid), public.finish_adoption(uuid, boolean) from public, anon;
grant execute on function public.accept_care_offer(uuid), public.finish_care(uuid, boolean, text), public.choose_adopter(uuid), public.finish_adoption(uuid, boolean) to authenticated;

-- f) Private two-person chat for an accepted care offer or a chosen adopter. Same rules as messages: only the two people read
--    it, the same daily limits (counted together with messages), no repeat of the same text within 10 minutes. Either person
--    may share a map pin or a place in words; it is seen only by the two of them (moderators read a chat message only when the
--    person who received it reports it).
create table if not exists public.pair_messages (
  id uuid primary key default gen_random_uuid(),
  care_id uuid references public.care_requests(id) on delete cascade,
  adoption_id uuid references public.adoption_listings(id) on delete cascade,
  from_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  to_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  lat double precision check (lat between 10 and 35),
  lng double precision check (lng between 30 and 60),
  created_at timestamptz not null default now(),
  constraint pair_messages_one_thread check ((care_id is null) <> (adoption_id is null))
);
create index if not exists pair_messages_care_idx on public.pair_messages (care_id, created_at);
create index if not exists pair_messages_adoption_idx on public.pair_messages (adoption_id, created_at);
create index if not exists pair_messages_from_idx on public.pair_messages (from_id, created_at desc);
alter table public.pair_messages enable row level security;
create or replace function public.may_pair_message(p_care uuid, p_adoption uuid, p_to uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select case when p_care is not null then exists (
      select 1 from public.care_requests r join public.care_offers o on o.id = r.accepted_offer and o.status = 'accepted'
      where r.id = p_care and r.status in ('matched','done')
        and ((r.owner_id = auth.uid() and o.helper_id = p_to) or (o.helper_id = auth.uid() and r.owner_id = p_to)))
    else exists (
      select 1 from public.adoption_listings x join public.adoption_applications a on a.id = x.chosen_app and a.status = 'chosen'
      where x.id = p_adoption and x.status in ('matched','adopted')
        and ((x.owner_id = auth.uid() and a.applicant_id = p_to) or (a.applicant_id = auth.uid() and x.owner_id = p_to))) end $$;
revoke execute on function public.may_pair_message(uuid, uuid, uuid) from public, anon;
grant execute on function public.may_pair_message(uuid, uuid, uuid) to authenticated;

-- g) Reports about the new items (care request or offer, adoption listing or application, chat message, rating, suggested place).
create table if not exists public.item_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  item_kind text not null check (item_kind in ('care','offer','adoption','application','chat','rating','vet_place')),
  item_id text not null check (char_length(item_id) between 1 and 80),
  reason text not null check (char_length(btrim(reason)) between 1 and 300),
  created_at timestamptz not null default now()
);
alter table public.item_reports enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'pair_messages' and policyname = 'chat: the two people read; moderators read reported') then
    create policy "chat: the two people read; moderators read reported" on public.pair_messages for select to authenticated using (
      from_id = auth.uid() or to_id = auth.uid()
      or (public.is_admin() and exists (select 1 from public.item_reports r where r.item_kind = 'chat' and r.item_id = pair_messages.id::text))); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'pair_messages' and policyname = 'chat: send as yourself to the other person') then
    create policy "chat: send as yourself to the other person" on public.pair_messages for insert to authenticated with check (
      from_id = auth.uid() and from_id <> to_id and public.can_post() and public.may_pair_message(care_id, adoption_id, to_id)); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'item_reports' and policyname = 'item reports: report as yourself') then
    create policy "item reports: report as yourself" on public.item_reports for insert to authenticated with check (reporter_id = auth.uid()); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'item_reports' and policyname = 'item reports: reporter and moderators read') then
    create policy "item reports: reporter and moderators read" on public.item_reports for select to authenticated using (reporter_id = auth.uid() or public.is_admin()); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'item_reports' and policyname = 'item reports: moderators clear') then
    create policy "item reports: moderators clear" on public.item_reports for delete to authenticated using (public.is_admin()); end if;
end $$;
create or replace function public.guard_pair_message() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then new.created_at := now(); end if;
  if auth.uid() is not null and not public.is_admin() then
    if (select count(*) from public.messages where from_id = new.from_id and created_at > now() - interval '24 hours')
       + (select count(*) from public.pair_messages where from_id = new.from_id and created_at > now() - interval '24 hours') >= 40 then
      raise exception 'rate_limit: messages' using hint = 'Up to 40 messages a day.';
    end if;
    if (select count(*) from public.pair_messages where from_id = new.from_id and to_id = new.to_id and created_at > now() - interval '24 hours') >= 10 then
      raise exception 'rate_limit: messages to one person' using hint = 'Up to 10 messages a day to the same person.';
    end if;
    if exists (select 1 from public.pair_messages where from_id = new.from_id and btrim(body) = btrim(new.body) and created_at > now() - interval '10 minutes') then
      raise exception 'duplicate_message' using hint = 'This message was already sent a few minutes ago.';
    end if;
  end if;
  return new;
end $$;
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
  end if;
  return new;
end $$;
revoke execute on function public.guard_pair_message(), public.guard_item_report() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.pair_messages'::regclass and tgname = 'pair_messages_guard') then
    create trigger pair_messages_guard before insert on public.pair_messages for each row execute function public.guard_pair_message(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.item_reports'::regclass and tgname = 'item_reports_guard') then
    create trigger item_reports_guard before insert on public.item_reports for each row execute function public.guard_item_report(); end if;
end $$;

-- h) Vets & health. Places come from the static file vets.json (OpenStreetMap data, refreshed by a person with
--    scripts/vets-refresh.mjs; the site never calls Overpass) plus places people suggest here, shown only after a moderator
--    approves them. Ratings: 1-5 stars and an optional comment (300 characters), one per person per place (changing it is
--    allowed), no phone numbers; abusive or money comments are held for review.
create table if not exists public.vet_places (
  id uuid primary key default gen_random_uuid(),
  suggested_by uuid default auth.uid() references auth.users(id) on delete set null,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  name_ar text check (char_length(name_ar) <= 120),
  type text not null default 'vet' check (type in ('vet','hospital','petshop')),
  city text not null check (char_length(city) <= 60),
  district text check (char_length(district) <= 80),
  lat double precision not null check (lat between 10 and 35),
  lng double precision not null check (lng between 30 and 60),
  phone text check (char_length(phone) <= 30 and phone ~ '^[0-9+ ()-]*$'),
  hours text check (char_length(hours) <= 120),
  open24 boolean not null default false,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists public.vet_ratings (
  id uuid primary key default gen_random_uuid(),
  place_id text not null check (char_length(place_id) between 1 and 80),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  stars smallint not null check (stars between 1 and 5),
  comment text check (char_length(comment) <= 300),
  held_for text check (held_for in ('wild','payment','sale','insult','impersonation','contact')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (place_id, user_id)
);
alter table public.vet_places enable row level security;
alter table public.vet_ratings enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'vet_places' and policyname = 'vet places: approved are public') then
    create policy "vet places: approved are public" on public.vet_places for select using (status = 'approved' or suggested_by = auth.uid() or public.is_admin()); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'vet_places' and policyname = 'vet places: suggest as yourself') then
    create policy "vet places: suggest as yourself" on public.vet_places for insert to authenticated with check (suggested_by = auth.uid() and public.can_post()); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'vet_places' and policyname = 'vet places: moderators review') then
    create policy "vet places: moderators review" on public.vet_places for update to authenticated using (public.is_admin()) with check (public.is_admin()); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'vet_places' and policyname = 'vet places: moderators delete') then
    create policy "vet places: moderators delete" on public.vet_places for delete to authenticated using (public.is_admin() or (suggested_by = auth.uid() and status = 'pending')); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'vet_ratings' and policyname = 'vet ratings: public unless held') then
    create policy "vet ratings: public unless held" on public.vet_ratings for select using (held_for is null or user_id = auth.uid() or public.is_admin()); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'vet_ratings' and policyname = 'vet ratings: rate as yourself') then
    create policy "vet ratings: rate as yourself" on public.vet_ratings for insert to authenticated with check (user_id = auth.uid() and public.can_post()); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'vet_ratings' and policyname = 'vet ratings: change your own') then
    create policy "vet ratings: change your own" on public.vet_ratings for update to authenticated
      using (user_id = auth.uid() or public.is_admin()) with check ((user_id = auth.uid() and public.can_post()) or public.is_admin()); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'vet_ratings' and policyname = 'vet ratings: delete your own') then
    create policy "vet ratings: delete your own" on public.vet_ratings for delete to authenticated using (user_id = auth.uid() or public.is_admin()); end if;
end $$;
create or replace function public.guard_vet_place() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    if new.status is distinct from old.status then new.reviewed_at := case when new.status = 'pending' then null else now() end; end if;
    return new;
  end if;
  if public.texts_have_phone(new.name, new.name_ar, new.district, new.hours) then raise exception 'phone_in_text' using hint = 'Put the clinic number in the phone field.'; end if;
  if auth.uid() is not null and not public.is_admin() then
    new.created_at := now(); new.status := 'pending'; new.reviewed_at := null;
    if (select count(*) from public.vet_places where suggested_by = new.suggested_by and created_at > now() - interval '24 hours') >= 5 then
      raise exception 'rate_limit: vet suggestions' using hint = 'Up to 5 suggestions a day.';
    end if;
  end if;
  return new;
end $$;
create or replace function public.guard_vet_rating() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.texts_have_phone(new.comment) then raise exception 'phone_in_text'; end if;
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.created_at := now(); new.updated_at := now(); new.held_for := null; end if;
    if auth.uid() is not null and not public.is_admin() then
      if (select count(*) from public.vet_ratings where user_id = new.user_id and created_at > now() - interval '24 hours') >= 20 then
        raise exception 'rate_limit: ratings' using hint = 'Up to 20 ratings a day.';
      end if;
      new.held_for := public.screen_more(new.comment);
    end if;
    return new;
  end if;
  if auth.uid() is not null and not public.is_admin() then
    if new.id is distinct from old.id or new.place_id is distinct from old.place_id or new.user_id is distinct from old.user_id or new.created_at is distinct from old.created_at then
      raise exception 'not_allowed: fixed fields';
    end if;
    new.updated_at := now();
    new.held_for := case when new.comment is distinct from old.comment then public.screen_more(new.comment) else old.held_for end;
  end if;
  return new;
end $$;
revoke execute on function public.guard_vet_place(), public.guard_vet_rating() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.vet_places'::regclass and tgname = 'vet_places_guard') then
    create trigger vet_places_guard before insert or update on public.vet_places for each row execute function public.guard_vet_place(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.vet_ratings'::regclass and tgname = 'vet_ratings_guard') then
    create trigger vet_ratings_guard before insert or update on public.vet_ratings for each row execute function public.guard_vet_rating(); end if;
end $$;

-- i) Photo clean-up (section 15) now also keeps the files that adoption listings use. Replaces photo_cleanup_batch.
create or replace function public.photo_cleanup_batch(max_rows integer default 1000) returns setof text
language plpgsql security definer set search_path = public as $$
declare last_run timestamptz;
begin
  select value::timestamptz into last_run from public.lpf_settings where key = 'photo_cleanup_last';
  if last_run is not null and last_run > now() - interval '10 minutes' then raise exception 'too_soon'; end if;
  insert into public.lpf_settings (key, value) values ('photo_cleanup_last', now()::text)
    on conflict (key) do update set value = excluded.value;
  insert into public.photo_removals (path)
    select o.name from storage.objects o
    where o.bucket_id = 'pet-photos' and o.created_at < now() - interval '2 days'
      and not exists (select 1 from public.cases c, unnest(c.photos) u where public.photo_path(u) = o.name)
      and not exists (select 1 from public.adoption_listings a, unnest(a.photos) u where public.photo_path(u) = o.name)
    on conflict (path) do nothing;
  delete from public.photo_removals r
    where exists (select 1 from public.cases c, unnest(c.photos) u where public.photo_path(u) = r.path)
       or exists (select 1 from public.adoption_listings a, unnest(a.photos) u where public.photo_path(u) = r.path);
  return query
    update public.photo_removals r set tries = r.tries + 1
    where r.path in (select q.path from public.photo_removals q order by q.queued_at, q.path limit least(greatest(max_rows, 1), 1000))
    returning r.path;
end $$;
revoke execute on function public.photo_cleanup_batch(integer) from public, anon, authenticated;
grant execute on function public.photo_cleanup_batch(integer) to service_role;

-- j) "Delete my account" also removes places I suggested that are still waiting (approved places stay, without my id);
--    everything else of mine in these tables goes with the account (on delete cascade). Replaces delete_my_account.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  insert into public.privacy_log (user_id, action) values (me, 'delete_account');
  delete from public.flags where reporter_id = me;
  delete from public.vet_places where suggested_by = me and status <> 'approved';
  delete from auth.users where id = me; -- cascades to profiles, consents, cases, care requests and offers, adoption listings and
                                        -- applications, chats, ratings, item reports, photo fingerprints, marks, messages
end $$;
grant execute on function public.delete_my_account() to authenticated;

-- k) Retention (daily at 03:57): care requests close the day after their end date; adoption listings close after 120 days open;
--    closed, done, adopted and hidden ones are deleted 365 days after closing (with their offers, applications and chats);
--    chat messages and item reports 365 days after sending; rejected place suggestions 365 days after the review.
select cron.unschedule(jobid) from cron.job where jobname = 'lpf-more-retention';
select cron.schedule('lpf-more-retention', '57 3 * * *', $job$
  update public.care_requests set status = 'closed' where status in ('open','matched') and end_date < current_date;
  update public.adoption_listings set status = 'closed' where status = 'open' and created_at < now() - interval '120 days';
  delete from public.care_requests where status in ('done','closed','hidden') and closed_at < now() - interval '365 days';
  delete from public.adoption_listings where status in ('adopted','closed','hidden') and closed_at < now() - interval '365 days';
  delete from public.pair_messages where created_at < now() - interval '365 days';
  delete from public.item_reports where created_at < now() - interval '365 days';
  delete from public.vet_places where status = 'rejected' and reviewed_at < now() - interval '365 days';
$job$);

-- 20. v1.21 (health check 2026-12-04): internal functions are not callable through the API. No DROP; safe to re-run.
-- a) Trigger functions run only as triggers. Firing a trigger does not need EXECUTE, so taking it away changes nothing for
--    the site; it only stops anyone from calling them as /rest/v1/rpc/... endpoints.
revoke execute on function public.guard_case(), public.guard_case_owner_edit(), public.guard_case_photos(), public.guard_flag(),
  public.guard_message(), public.stamp_created_at(), public.clear_whatsapp_when_closed(), public.queue_photo_removal(),
  public.log_moderation(), public.guard_sighting() from public, anon, authenticated;
-- b) Account actions need a signed-in person (they already refuse visitors); visitors no longer reach them at all.
revoke execute on function public.accept_privacy(text, boolean), public.log_privacy(text, text), public.delete_my_account() from public, anon;
grant execute on function public.accept_privacy(text, boolean), public.log_privacy(text, text), public.delete_my_account() to authenticated;
-- Kept callable on purpose: is_admin(), can_post(), care_owner(), care_helper(), adopt_owner(), adopt_adopter(), adopt_applied()
-- (the row rules call them for every visitor), has_phone / screen_text / screen_more (pure checks), match_photos (photo search).

-- 21. v1.22 (owner request 2026-12-04): administrator dashboard. No DROP; safe to re-run.
-- Read-only functions for the site's administrator: totals, a 30-day chart, every account with its sign-up and last sign-in
-- time and what it has done, and one account's activity. Each one refuses anyone who is not an administrator
-- (profiles.is_admin). Message TEXT is never returned here (only that a message was sent, when, and on which post); moderators
-- still read a message only when it is reported. Nothing is stored: no new table, no new data. No DROP; safe to re-run.

create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_admin() then raise exception 'not_allowed: administrators only'; end if;
  select jsonb_build_object(
    'users', (select count(*) from auth.users),
    'users_7d', (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'active_7d', (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
    'active_30d', (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days'),
    'blocked', (select count(*) from public.profiles where blocked),
    'admins', (select count(*) from public.profiles where is_admin),
    'lost_open', (select count(*) from public.cases where kind = 'lost' and status = 'open'),
    'found_open', (select count(*) from public.cases where kind = 'found' and status = 'open'),
    'reunited', (select count(*) from public.cases where status = 'reunited'),
    'posts', (select count(*) from public.cases),
    'posts_7d', (select count(*) from public.cases where created_at > now() - interval '7 days'),
    'messages', (select count(*) from public.messages) + (select count(*) from public.pair_messages),
    'messages_7d', (select count(*) from public.messages where created_at > now() - interval '7 days')
                 + (select count(*) from public.pair_messages where created_at > now() - interval '7 days'),
    'sightings', (select count(*) from public.sightings),
    'care_open', (select count(*) from public.care_requests where status in ('open','matched')),
    'adopt_open', (select count(*) from public.adoption_listings where status in ('open','matched')),
    'adopted', (select count(*) from public.adoption_listings where status = 'adopted'),
    'ratings', (select count(*) from public.vet_ratings),
    'reports_open', (select count(*) from public.flags) + (select count(*) from public.item_reports),
    'held', (select count(*) from public.cases where held_for is not null and status <> 'hidden')
          + (select count(*) from public.care_requests where held_for is not null and status <> 'hidden')
          + (select count(*) from public.care_offers where held_for is not null and status <> 'hidden')
          + (select count(*) from public.adoption_listings where held_for is not null and status <> 'hidden')
          + (select count(*) from public.adoption_applications where held_for is not null and status <> 'hidden')
          + (select count(*) from public.vet_ratings where held_for is not null),
    'places_pending', (select count(*) from public.vet_places where status = 'pending'),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', d::date,
        'signups', (select count(*) from auth.users where created_at::date = d::date),
        'signins', (select count(*) from auth.users where last_sign_in_at::date = d::date),
        'posts', (select count(*) from public.cases where created_at::date = d::date),
        'messages', (select count(*) from public.messages where created_at::date = d::date)
                  + (select count(*) from public.pair_messages where created_at::date = d::date)) order by d), '[]'::jsonb)
      from generate_series(current_date - 29, current_date, interval '1 day') d)
  ) into r;
  return r;
end $$;

-- Every account, newest first, with what it has done (counts only).
create or replace function public.admin_users() returns table (
  user_id uuid, email text, provider text, signed_up timestamptz, last_sign_in timestamptz,
  accepted_at timestamptz, privacy_version text, is_adult boolean, is_admin boolean, blocked boolean,
  posts bigint, posts_open bigint, messages_sent bigint, messages_received bigint, sightings bigint,
  reports_made bigint, reports_against bigint, care bigint, offers bigint, listings bigint, applications bigint, ratings bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_allowed: administrators only'; end if;
  return query
  select u.id, u.email::text, coalesce(u.raw_app_meta_data->>'provider', 'email'), u.created_at, u.last_sign_in_at,
    p.accepted_at, p.privacy_version, coalesce(p.is_adult, false), coalesce(p.is_admin, false), coalesce(p.blocked, false),
    (select count(*) from public.cases c where c.owner_id = u.id),
    (select count(*) from public.cases c where c.owner_id = u.id and c.status = 'open'),
    (select count(*) from public.messages m where m.from_id = u.id) + (select count(*) from public.pair_messages m where m.from_id = u.id),
    (select count(*) from public.messages m where m.to_id = u.id) + (select count(*) from public.pair_messages m where m.to_id = u.id),
    (select count(*) from public.sightings s where s.reporter_id = u.id),
    (select count(*) from public.flags f where f.reporter_id = u.id) + (select count(*) from public.item_reports i where i.reporter_id = u.id),
    (select count(*) from public.flags f join public.cases c on c.id = f.case_id where c.owner_id = u.id),
    (select count(*) from public.care_requests x where x.owner_id = u.id),
    (select count(*) from public.care_offers x where x.helper_id = u.id),
    (select count(*) from public.adoption_listings x where x.owner_id = u.id),
    (select count(*) from public.adoption_applications x where x.applicant_id = u.id),
    (select count(*) from public.vet_ratings x where x.user_id = u.id)
  from auth.users u left join public.profiles p on p.user_id = u.id
  order by u.created_at desc
  limit 2000;
end $$;

-- What happened, newest first: for one account (p_user) or for everyone (null). Message text is never included.
create or replace function public.admin_activity(p_user uuid default null, max_rows integer default 200) returns table (
  at timestamptz, user_id uuid, email text, kind text, detail text, ref text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_allowed: administrators only'; end if;
  return query
  select a.at, a.uid, u.email::text, a.kind, a.detail, a.ref from (
    select x.created_at at, x.id uid, 'signup'::text kind, coalesce(x.raw_app_meta_data->>'provider', 'email') detail, null::text ref from auth.users x
    union all select x.last_sign_in_at, x.id, 'signin', null, null from auth.users x where x.last_sign_in_at is not null
    union all select c.created_at, c.owner_id, 'post_' || c.kind, c.species || ' · ' || c.city || coalesce(' · ' || c.district, '') || ' · ' || c.status
      || coalesce(' · held: ' || c.held_for, ''), c.id::text from public.cases c
    union all select m.created_at, m.from_id, 'message', 'to ' || left(m.to_id::text, 8), m.case_id::text from public.messages m
    union all select m.created_at, m.from_id, 'chat', 'to ' || left(m.to_id::text, 8), coalesce(m.care_id, m.adoption_id)::text from public.pair_messages m
    union all select s.created_at, s.reporter_id, 'sighting', s.area, s.case_id::text from public.sightings s
    union all select f.created_at, f.reporter_id, 'report', left(f.reason, 120), f.case_id::text from public.flags f
    union all select i.created_at, i.reporter_id, 'report_' || i.item_kind, left(i.reason, 120), i.item_id from public.item_reports i
    union all select r.created_at, r.owner_id, 'care_request', r.species || ' · ' || r.city || ' · ' || r.district || ' · ' || r.status, r.id::text from public.care_requests r
    union all select o.created_at, o.helper_id, 'care_offer', o.status, o.request_id::text from public.care_offers o
    union all select l.created_at, l.owner_id, 'adoption_listing', l.species || ' · ' || l.city || ' · ' || l.status, l.id::text from public.adoption_listings l
    union all select ap.created_at, ap.applicant_id, 'adoption_application', ap.status, ap.listing_id::text from public.adoption_applications ap
    union all select v.updated_at, v.user_id, 'rating', v.stars || '★' || coalesce(' · held: ' || v.held_for, ''), v.place_id from public.vet_ratings v
    union all select v.created_at, v.suggested_by, 'place_suggested', v.name || ' · ' || v.status, v.id::text from public.vet_places v where v.suggested_by is not null
    union all select g.at, g.user_id, 'privacy_' || g.action, g.detail, null from public.privacy_log g
  ) a left join auth.users u on u.id = a.uid
  where (p_user is null or a.uid = p_user) and a.at is not null
  order by a.at desc
  limit least(greatest(coalesce(max_rows, 200), 1), 1000);
end $$;

revoke execute on function public.admin_overview(), public.admin_users(), public.admin_activity(uuid, integer) from public, anon;
grant execute on function public.admin_overview(), public.admin_users(), public.admin_activity(uuid, integer) to authenticated;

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

-- 23. v1.25 (backlog B008, owner decision 2026-11-27): reunion stories on the home page. No DROP; safe to re-run.
--     The owner of a REUNITED post may share one short story (10-400 characters) and choose to show the post's first photo.
--     Its own opt-in consent: the row records which consent wording was accepted (consent_version) and when (created_at);
--     removing the story withdraws it. Everyone can read a story only while its post is reunited and not held for review
--     (reopening the post takes it off the site); the owner and moderators always can. No phone numbers; text that the post
--     screening would hold (sale, payment, insult, impersonation, contact details) is refused. Up to 5 stories a day per person.
--     Deleted with the post (on delete cascade, so also by the 365-day retention job) and with the account.
create table if not exists public.reunion_stories (
  case_id uuid primary key references public.cases(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  story text not null check (char_length(btrim(story)) between 10 and 400),
  show_photo boolean not null default false,
  consent_version text not null check (consent_version ~ '^story-[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  created_at timestamptz not null default now()
);
create index if not exists reunion_stories_created_idx on public.reunion_stories (created_at desc);
create index if not exists reunion_stories_owner_idx on public.reunion_stories (owner_id, created_at desc);
alter table public.reunion_stories enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reunion_stories' and policyname = 'stories: public while the post is reunited') then
    create policy "stories: public while the post is reunited" on public.reunion_stories for select using (
      owner_id = auth.uid() or public.is_admin()
      or exists (select 1 from public.cases c where c.id = reunion_stories.case_id and c.status = 'reunited' and c.held_for is null)); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reunion_stories' and policyname = 'stories: owner of a reunited post adds') then
    create policy "stories: owner of a reunited post adds" on public.reunion_stories for insert to authenticated with check (
      owner_id = auth.uid() and public.can_post()
      and exists (select 1 from public.cases c where c.id = reunion_stories.case_id and c.owner_id = auth.uid()
                  and c.status = 'reunited' and c.held_for is null)); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reunion_stories' and policyname = 'stories: owner or moderator deletes') then
    create policy "stories: owner or moderator deletes" on public.reunion_stories for delete to authenticated
      using (owner_id = auth.uid() or public.is_admin()); end if;
end $$;
-- No update rule: to change a story, remove it and write a new one (so each consent stays tied to the text it covered).
create or replace function public.guard_story() returns trigger language plpgsql security definer set search_path = public as $$
declare why text;
begin
  new.story := btrim(new.story);
  if auth.uid() is not null then new.created_at := now(); end if;
  if public.has_phone(new.story) then
    raise exception 'phone_in_text' using hint = 'Use private messages to share a number.';
  end if;
  why := public.screen_text(new.story);
  if why is not null then raise exception 'story_screened: %', why; end if;
  if auth.uid() is not null and not public.is_admin()
     and (select count(*) from public.reunion_stories where owner_id = new.owner_id and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'rate_limit: stories' using hint = 'Up to 5 stories a day.';
  end if;
  return new;
end $$;
revoke execute on function public.guard_story() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.reunion_stories'::regclass and tgname = 'reunion_stories_guard') then
    create trigger reunion_stories_guard before insert on public.reunion_stories for each row execute function public.guard_story(); end if;
end $$;

-- 24. v1.27 (backlog B20261130043338): upload and record limits per person. No DROP; safe to re-run.
-- a) Photos: at most 20 uploads a day and 80 files in total per person (5 posts x 4 photos a day); moderators unlimited.
--    The count runs in a security-definer function: a storage.objects policy that reads storage.objects would recurse.
create or replace function public.upload_quota_ok() returns boolean
language sql stable security definer set search_path = public, storage as $$
  select public.is_admin() or (
    (select count(*) from storage.objects o where o.bucket_id = 'pet-photos'
       and (storage.foldername(o.name))[1] = auth.uid()::text and o.created_at > now() - interval '24 hours') < 20
    and (select count(*) from storage.objects o where o.bucket_id = 'pet-photos'
       and (storage.foldername(o.name))[1] = auth.uid()::text) < 80) $$;
revoke execute on function public.upload_quota_ok() from public, anon;
grant execute on function public.upload_quota_ok() to authenticated;
alter policy "photos: upload to own folder" on storage.objects
  with check (bucket_id = 'pet-photos' and (storage.foldername(name))[1] = auth.uid()::text and public.can_post() and public.upload_quota_ok());
-- b) The site shrinks photos to 1280 px JPEG (and below 900 KB, data.js shrink) before upload, so 1 MB per file is plenty.
update storage.buckets set file_size_limit = 1048576 where id = 'pet-photos' and coalesce(file_size_limit, 0) <> 1048576;
-- c) Consent rows and the privacy log: at most 50 a day per person (stops a script filling the database through
--    accept_privacy, log_privacy, withdraw_whatsapp or direct consent inserts; normal use writes a handful).
--    Deleting the account and withdrawing consent always work: over the limit, their extra log row is skipped
--    (the person already has 50 log rows today), the action itself goes ahead.
create or replace function public.record_quota_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select (select count(*) from public.consents where user_id = auth.uid() and given_at > now() - interval '24 hours') < 50
     and (select count(*) from public.privacy_log where user_id = auth.uid() and at > now() - interval '24 hours') < 50 $$;
revoke execute on function public.record_quota_ok() from public, anon;
grant execute on function public.record_quota_ok() to authenticated;
alter policy "consents: add own" on public.consents with check (user_id = auth.uid() and public.record_quota_ok());
create or replace function public.guard_record_quota() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.record_quota_ok() then
    if tg_table_name = 'privacy_log' then
      if new.action in ('delete_account', 'withdraw') then return null; end if;
    end if;
    raise exception 'rate_limit: records' using hint = 'Up to 50 consent or privacy records a day.';
  end if;
  return new;
end $$;
revoke execute on function public.guard_record_quota() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.privacy_log'::regclass and tgname = 'privacy_log_quota') then
    create trigger privacy_log_quota before insert on public.privacy_log for each row execute function public.guard_record_quota(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.consents'::regclass and tgname = 'consents_quota') then
    create trigger consents_quota before insert on public.consents for each row execute function public.guard_record_quota(); end if;
end $$;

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

-- 27. v1.30 (backlog B20261203101238, owner decision 2026-12-09): a post's map pin is public, so it is stored rounded to
--     3 decimals (about 100 m), never to the metre ("Use my location" at home must not publish the home). Same rule as
--     guard.js roundPin; any client is rounded here. Existing pins are rounded once. Private chat points and sightings
--     (seen only by the post owner) are not changed. No DROP; safe to re-run.
create or replace function public.round_case_pin() returns trigger language plpgsql set search_path = public as $$
begin
  if new.lat is not null then new.lat := round(new.lat::numeric, 3)::double precision; end if;
  if new.lng is not null then new.lng := round(new.lng::numeric, 3)::double precision; end if;
  return new;
end $$;
revoke execute on function public.round_case_pin() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'cases_0_round_pin' and tgrelid = 'public.cases'::regclass) then
    create trigger cases_0_round_pin before insert or update of lat, lng on public.cases for each row execute function public.round_case_pin(); end if;
end $$;
update public.cases set lat = round(lat::numeric, 3)::double precision, lng = round(lng::numeric, 3)::double precision
  where (lat is not null and lat <> round(lat::numeric, 3)::double precision) or (lng is not null and lng <> round(lng::numeric, 3)::double precision);

-- 28. v1.36 (backlog B20261128184948, findings F20261128184948b + F20261205184932b, owner-approved): per-post consent
--     is provable. No DROP; safe to re-run.
--  a) A consent row can say what it was given for (ref_table + ref_id: the post, care request or adoption listing) and
--     which country's privacy notice was in force (notice_country). The profile keeps the country of the accepted notice.
--  b) The database writes the consent row itself, in the same transaction as the post: a post, care request or adoption
--     listing cannot exist without its 'public_post' consent row, and adding a WhatsApp number to a post writes a
--     'public_whatsapp' row linked to that post. The site no longer writes these rows (before, a failed write was ignored).
--  c) People can still add their own plain consent rows (old clients), but never ones that claim to be linked to a post.
alter table public.consents add column if not exists ref_table text check (ref_table in ('cases','care_requests','adoption_listings'));
alter table public.consents add column if not exists ref_id uuid;
alter table public.consents add column if not exists notice_country text check (notice_country in ('sa','ae','pk'));
alter table public.profiles add column if not exists notice_country text check (notice_country in ('sa','ae','pk'));
create index if not exists consents_ref_idx on public.consents (ref_table, ref_id);
alter policy "consents: add own" on public.consents
  with check (user_id = auth.uid() and public.record_quota_ok() and ref_table is null and ref_id is null);

-- Accept the privacy notice and terms, recording which country's version was shown (sa, ae or pk).
create or replace function public.accept_privacy(notice_version text, adult boolean, country text) returns void
language plpgsql security definer set search_path = public as $$
declare c text := case when country in ('sa','ae','pk') then country end;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not adult then raise exception 'must be 18 or older'; end if;
  insert into public.profiles (user_id, privacy_version, accepted_at, is_adult, notice_country)
    values (auth.uid(), notice_version, now(), true, c)
    on conflict (user_id) do update set privacy_version = excluded.privacy_version, accepted_at = now(), is_adult = true,
      notice_country = excluded.notice_country;
  insert into public.consents (user_id, purpose, version, notice_country) values
    (auth.uid(), 'privacy_notice', notice_version, c), (auth.uid(), 'terms', notice_version, c), (auth.uid(), 'adult', notice_version, c);
  insert into public.privacy_log (user_id, action, detail) values (auth.uid(), 'accept', left(notice_version || coalesce(' ' || c, ''), 200));
end $$;
-- The old two-argument call (pages opened before v1.36) still works and records no country.
create or replace function public.accept_privacy(notice_version text, adult boolean) returns void
language sql security definer set search_path = public as $$ select public.accept_privacy(notice_version, adult, null::text) $$;
revoke execute on function public.accept_privacy(text, boolean, text), public.accept_privacy(text, boolean) from public, anon;
grant execute on function public.accept_privacy(text, boolean, text), public.accept_privacy(text, boolean) to authenticated;

-- The consent row for a new post (cases) and for a WhatsApp number shown on it.
create or replace function public.record_case_consent() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text; c text;
begin
  select privacy_version, notice_country into v, c from public.profiles where user_id = new.owner_id;
  if tg_op = 'INSERT' then
    insert into public.consents (user_id, purpose, version, ref_table, ref_id, notice_country)
      values (new.owner_id, 'public_post', coalesce(v, 'unknown'), 'cases', new.id, c);
  end if;
  if new.public_whatsapp is not null and (tg_op = 'INSERT' or old.public_whatsapp is null) then
    insert into public.consents (user_id, purpose, version, ref_table, ref_id, notice_country)
      values (new.owner_id, 'public_whatsapp', coalesce(v, 'unknown'), 'cases', new.id, c);
  end if;
  return null;
end $$;
-- The consent row for a new care request or adoption listing (both are public posts).
create or replace function public.record_more_consent() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text; c text;
begin
  select privacy_version, notice_country into v, c from public.profiles where user_id = new.owner_id;
  insert into public.consents (user_id, purpose, version, ref_table, ref_id, notice_country)
    values (new.owner_id, 'public_post', coalesce(v, 'unknown'), tg_table_name, new.id, c);
  return null;
end $$;
revoke execute on function public.record_case_consent(), public.record_more_consent() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'cases_consent' and tgrelid = 'public.cases'::regclass) then
    create trigger cases_consent after insert on public.cases for each row execute function public.record_case_consent(); end if;
  if not exists (select 1 from pg_trigger where tgname = 'cases_whatsapp_consent' and tgrelid = 'public.cases'::regclass) then
    create trigger cases_whatsapp_consent after update of public_whatsapp on public.cases for each row
      when (new.public_whatsapp is not null and old.public_whatsapp is null) execute function public.record_case_consent(); end if;
  if not exists (select 1 from pg_trigger where tgname = 'care_requests_consent' and tgrelid = 'public.care_requests'::regclass) then
    create trigger care_requests_consent after insert on public.care_requests for each row execute function public.record_more_consent(); end if;
  if not exists (select 1 from pg_trigger where tgname = 'adoption_listings_consent' and tgrelid = 'public.adoption_listings'::regclass) then
    create trigger adoption_listings_consent after insert on public.adoption_listings for each row execute function public.record_more_consent(); end if;
end $$;

-- 29. v1.39 (backlog B007, owner-approved): "Boost (coming soon)" price test. No DROP; safe to re-run.
--     Switched OFF until lpf_settings 'boost_test' is 'test' (private testing) or 'live' (after the public launch). Off means:
--     the site shows nothing and these functions store nothing. Nothing is sold and no payment data exists.
--     boost_marks: per post, that its button was tapped / its questions answered (so each counts once). Only the post's owner
--       can read it; deleted with the post and the account.
--     boost_taps: tap totals by month, city and kind of post. boost_answers: the 4 prices with month, country and kind only:
--       no account, post, city or exact time. Nobody can read these two through the site.
create table if not exists public.boost_marks (
  case_id uuid primary key references public.cases(id) on delete cascade,
  tapped boolean not null default true,
  answered boolean not null default false
);
create table if not exists public.boost_taps (
  month date not null, city text not null, kind text not null check (kind in ('lost','found')),
  is_test boolean not null, taps integer not null default 0,
  primary key (month, city, kind, is_test)
);
create table if not exists public.boost_answers (
  id uuid primary key default gen_random_uuid(),
  month date not null, country text not null check (country in ('sa','ae','pk')), kind text not null check (kind in ('lost','found')),
  is_test boolean not null,
  too_cheap integer not null, bargain integer not null, expensive integer not null, too_expensive integer not null,
  check (0 <= too_cheap and too_cheap <= bargain and bargain <= expensive and expensive <= too_expensive and too_expensive <= 100000)
);
alter table public.boost_marks enable row level security;
alter table public.boost_taps enable row level security;
alter table public.boost_answers enable row level security;
revoke all on public.boost_marks, public.boost_taps, public.boost_answers from anon, authenticated;
grant select on public.boost_marks to authenticated;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'boost_marks' and policyname = 'boost marks: own posts only') then
    create policy "boost marks: own posts only" on public.boost_marks for select to authenticated
      using (exists (select 1 from public.cases c where c.id = boost_marks.case_id and c.owner_id = auth.uid())); end if;
end $$;

-- 'test', 'live' or null (off).
create or replace function public.boost_mode() returns text language sql stable security definer set search_path = public as $$
  select value from public.lpf_settings where key = 'boost_test' and value in ('test','live') $$;
-- What the owner's own open post shows: null = nothing (test off, not the owner, or post not open).
create or replace function public.boost_state(p_case uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('tapped', coalesce(m.tapped, false), 'answered', coalesce(m.answered, false))
  from public.cases c left join public.boost_marks m on m.case_id = c.id
  where c.id = p_case and c.owner_id = auth.uid() and c.status = 'open' and c.held_for is null and public.boost_mode() is not null $$;
-- One tap per post, however often it is called (posts are limited to 5 a day, so a loop cannot fill anything).
create or replace function public.boost_tap(p_case uuid) returns void language plpgsql security definer set search_path = public as $$
declare c public.cases; n integer;
begin
  select * into c from public.cases where id = p_case;
  if public.boost_state(p_case) is null or not public.can_post() then raise exception 'not_allowed: boost'; end if;
  insert into public.boost_marks (case_id) values (p_case) on conflict (case_id) do nothing;
  get diagnostics n = row_count;
  if n = 1 then
    insert into public.boost_taps (month, city, kind, is_test, taps) values (date_trunc('month', now())::date, c.city, c.kind, public.boost_mode() = 'test', 1)
      on conflict (month, city, kind, is_test) do update set taps = boost_taps.taps + 1;
  end if;
end $$;
-- One set of answers per post, only after the tap. The stored row says nothing about who answered.
create or replace function public.boost_answer(p_case uuid, p_country text, p_prices integer[]) returns void language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if public.boost_state(p_case) is null or not public.can_post() then raise exception 'not_allowed: boost'; end if;
  if coalesce(array_length(p_prices, 1), 0) <> 4 then raise exception 'bad_prices'; end if;
  update public.boost_marks set answered = true where case_id = p_case and not answered;
  if not found then raise exception 'not_allowed: boost'; end if;
  select kind into k from public.cases where id = p_case;
  insert into public.boost_answers (month, country, kind, is_test, too_cheap, bargain, expensive, too_expensive)
    values (date_trunc('month', now())::date, p_country, k, public.boost_mode() = 'test', p_prices[1], p_prices[2], p_prices[3], p_prices[4]);
end $$;
revoke execute on function public.boost_mode(), public.boost_state(uuid), public.boost_tap(uuid), public.boost_answer(uuid, text, integer[]) from public, anon, authenticated;
grant execute on function public.boost_state(uuid), public.boost_tap(uuid), public.boost_answer(uuid, text, integer[]) to authenticated;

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

-- ===== v1.41 (B20261217043920, finding F20261217043920): match marks only on your own posts, with per-person limits.
-- Up to 200 marks per post and 2,000 per person; changing or removing a mark always works. No DROP; safe to re-run.
alter policy "marks: own only" on public.marks using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and public.can_post()
    and exists (select 1 from public.cases c where c.id = marks.case_id and c.owner_id = auth.uid()));
create or replace function public.guard_mark() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or exists (select 1 from public.marks m where m.owner_id = new.owner_id and m.case_id = new.case_id and m.other_id = new.other_id) then
    return new; -- service jobs, and changing an existing mark, are always fine
  end if;
  if (select count(*) from public.marks m where m.owner_id = new.owner_id and m.case_id = new.case_id) >= 200
     or (select count(*) from public.marks m where m.owner_id = new.owner_id) >= 2000 then
    raise exception 'rate_limit: marks' using hint = 'Up to 200 match marks per post.';
  end if;
  return new;
end $$;
revoke execute on function public.guard_mark() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.marks'::regclass and tgname = 'marks_guard') then
    create trigger marks_guard before insert on public.marks for each row execute function public.guard_mark(); end if;
end $$;

-- ===== v1.44 (B20261227215404 + B20261227215408, approved by Imran 28 Dec): "seen here again" and collar-tag codes. No DROP; safe to re-run.
-- a) "Seen here again": the owner of an open lost post may show ONE sighting's area, date and rounded map point on the post
--    (never the note or the sender). Only sightings sent after this release (notice wording changed 28 Dec), only through
--    use_sighting(); clear_seen_again() undoes it. The post keeps its first last-seen place.
-- b) Collar tag: a found post may carry tag_hash = sha256 of the code printed on a collar tag (the code itself never leaves the
--    finder's and owner's browsers). Only on found posts.
alter table public.cases add column if not exists seen_again_area text check (seen_again_area is null or char_length(btrim(seen_again_area)) between 1 and 120);
alter table public.cases add column if not exists seen_again_at timestamptz;
alter table public.cases add column if not exists seen_again_lat double precision check (seen_again_lat is null or seen_again_lat between 10 and 40);
alter table public.cases add column if not exists seen_again_lng double precision check (seen_again_lng is null or seen_again_lng between 30 and 80);
alter table public.cases add column if not exists tag_hash text check (tag_hash is null or tag_hash ~ '^[0-9a-f]{64}$');
create index if not exists cases_tag_hash_idx on public.cases (tag_hash) where tag_hash is not null;
insert into public.lpf_settings (key, value) values ('seen_again_from', now()::text) on conflict (key) do nothing;
create or replace function public.guard_case_v144() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.tag_hash is not null and new.kind <> 'found' then raise exception 'not_allowed: tag code only on found posts'; end if;
  if tg_op = 'UPDATE' and new.tag_hash is distinct from old.tag_hash and auth.uid() is not null and not public.is_admin() then
    raise exception 'not_allowed: tag code is set when posting';
  end if;
  if (tg_op = 'INSERT' and (new.seen_again_area, new.seen_again_at, new.seen_again_lat, new.seen_again_lng) is distinct from (null::text, null::timestamptz, null::float8, null::float8))
     or (tg_op = 'UPDATE' and (new.seen_again_area, new.seen_again_at, new.seen_again_lat, new.seen_again_lng) is distinct from (old.seen_again_area, old.seen_again_at, old.seen_again_lat, old.seen_again_lng)) then
    if coalesce(current_setting('lpf.seen_again', true), '') <> '1' and auth.uid() is not null then
      raise exception 'not_allowed: use_sighting only';
    end if;
  end if;
  return new;
end $$;
revoke execute on function public.guard_case_v144() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.cases'::regclass and tgname = 'cases_v144_guard') then
    create trigger cases_v144_guard before insert or update on public.cases for each row execute function public.guard_case_v144(); end if;
end $$;
create or replace function public.use_sighting(p_sighting uuid) returns void language plpgsql security definer set search_path = public as $$
declare s public.sightings; c public.cases;
begin
  select * into s from public.sightings where id = p_sighting;
  select * into c from public.cases where id = s.case_id;
  if s.id is null or c.id is null or c.owner_id is distinct from auth.uid() or c.kind <> 'lost' or c.status <> 'open' or s.hidden
     or s.created_at < coalesce((select value::timestamptz from public.lpf_settings where key = 'seen_again_from'), now()) then
    raise exception 'not_allowed: sighting';
  end if;
  perform set_config('lpf.seen_again', '1', true);
  update public.cases set seen_again_area = btrim(s.area), seen_again_at = s.seen_at,
    seen_again_lat = case when s.lat is null then null else round(s.lat::numeric, 3)::float8 end,
    seen_again_lng = case when s.lng is null then null else round(s.lng::numeric, 3)::float8 end
  where id = c.id;
  perform set_config('lpf.seen_again', '', true);
end $$;
create or replace function public.clear_seen_again(p_case uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.cases where id = p_case and owner_id = auth.uid()) then raise exception 'not_allowed: seen_again'; end if;
  perform set_config('lpf.seen_again', '1', true);
  update public.cases set seen_again_area = null, seen_again_at = null, seen_again_lat = null, seen_again_lng = null where id = p_case;
  perform set_config('lpf.seen_again', '', true);
end $$;
revoke execute on function public.use_sighting(uuid), public.clear_seen_again(uuid) from public, anon;
grant execute on function public.use_sighting(uuid), public.clear_seen_again(uuid) to authenticated;

-- ===== v1.45 (B20261228121920, finding F20261228121920b, approved by Imran 28 Dec): the "seen here again" copy on a post goes
-- away when its sighting does: deleted by the sender, hidden by the owner or a moderator, or deleted with the sender's account.
-- The post remembers which sighting it came from. Existing copies are linked to their sighting (same post, area and time) or
-- cleared if none matches. No DROP; safe to re-run.
alter table public.cases add column if not exists seen_again_sighting uuid;
update public.cases c set seen_again_sighting = s.id from public.sightings s
  where c.seen_again_area is not null and c.seen_again_sighting is null and s.case_id = c.id and btrim(s.area) = c.seen_again_area and s.seen_at = c.seen_again_at;
update public.cases set seen_again_area = null, seen_again_at = null, seen_again_lat = null, seen_again_lng = null
  where seen_again_area is not null and seen_again_sighting is null;
create or replace function public.use_sighting(p_sighting uuid) returns void language plpgsql security definer set search_path = public as $$
declare s public.sightings; c public.cases;
begin
  select * into s from public.sightings where id = p_sighting;
  select * into c from public.cases where id = s.case_id;
  if s.id is null or c.id is null or c.owner_id is distinct from auth.uid() or c.kind <> 'lost' or c.status <> 'open' or s.hidden
     or s.created_at < coalesce((select value::timestamptz from public.lpf_settings where key = 'seen_again_from'), now()) then
    raise exception 'not_allowed: sighting';
  end if;
  perform set_config('lpf.seen_again', '1', true);
  update public.cases set seen_again_area = btrim(s.area), seen_again_at = s.seen_at, seen_again_sighting = s.id,
    seen_again_lat = case when s.lat is null then null else round(s.lat::numeric, 3)::float8 end,
    seen_again_lng = case when s.lng is null then null else round(s.lng::numeric, 3)::float8 end
  where id = c.id;
  perform set_config('lpf.seen_again', '', true);
end $$;
create or replace function public.clear_seen_again(p_case uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.cases where id = p_case and owner_id = auth.uid()) then raise exception 'not_allowed: seen_again'; end if;
  perform set_config('lpf.seen_again', '1', true);
  update public.cases set seen_again_area = null, seen_again_at = null, seen_again_lat = null, seen_again_lng = null, seen_again_sighting = null where id = p_case;
  perform set_config('lpf.seen_again', '', true);
end $$;
create or replace function public.guard_case_v145() returns trigger language plpgsql security definer set search_path = public as $$
begin -- the link to the sighting changes only together with the shown place (through use_sighting / clear_seen_again / the clean-up below)
  if new.seen_again_sighting is distinct from (case when tg_op = 'UPDATE' then old.seen_again_sighting else null end)
     and coalesce(current_setting('lpf.seen_again', true), '') <> '1' and auth.uid() is not null then
    raise exception 'not_allowed: use_sighting only';
  end if;
  return new;
end $$;
revoke execute on function public.guard_case_v145() from public, anon, authenticated;
create or replace function public.clear_seen_again_from_sighting() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'DELETE' or (new.hidden and not old.hidden) then
    perform set_config('lpf.seen_again', '1', true);
    update public.cases set seen_again_area = null, seen_again_at = null, seen_again_lat = null, seen_again_lng = null, seen_again_sighting = null
      where seen_again_sighting = old.id;
    perform set_config('lpf.seen_again', '', true);
  end if;
  return null;
end $$;
revoke execute on function public.clear_seen_again_from_sighting() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.cases'::regclass and tgname = 'cases_v145_guard') then
    create trigger cases_v145_guard before insert or update on public.cases for each row execute function public.guard_case_v145(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.sightings'::regclass and tgname = 'sightings_clear_seen_again') then
    create trigger sightings_clear_seen_again after delete or update of hidden on public.sightings for each row execute function public.clear_seen_again_from_sighting(); end if;
end $$;

-- ===== v1.46 (B20261227215405, approved by Imran 28 Dec with Compliance's conditions): public map of posts. on_map = the owner
-- lets a post with a pin show on the public map (at the stored ~100 m point). Posts made before this release stay off until
-- their owner turns it on (column default false); new posts send their choice (on unless "Don't show my post on the map").
-- No new data: lat/lng are already public on each post. No DROP; safe to re-run.
alter table public.cases add column if not exists on_map boolean not null default false;

-- ===== v1.47 (B20261227215407, approved by Imran 28 Dec with Compliance's wording): invite-only verified partners.
-- Only the site owner (profiles.is_owner, set once by the operator in the database, never through the API) can create an invite.
-- An invite is a one-time link; only its sha256 is stored; nothing about the invitee is stored before they accept. A partner's
-- found posts show a "Verified partner" badge with an organisation name only if they gave one. Partners get no extra access.
-- No DROP; safe to re-run.
alter table public.profiles add column if not exists is_owner boolean not null default false;
alter table public.profiles add column if not exists partner boolean not null default false;
alter table public.profiles add column if not exists partner_org text check (partner_org is null or char_length(btrim(partner_org)) between 2 and 80);
alter table public.profiles add column if not exists partner_since timestamptz;
alter table public.profiles add column if not exists partner_removed_at timestamptz;
create table if not exists public.partner_invites (
  token_hash text primary key check (token_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '7 days',
  used_by uuid references auth.users(id) on delete set null,
  used_at timestamptz
);
alter table public.partner_invites enable row level security; -- no policies: only the functions below touch it
revoke all on public.partner_invites from anon, authenticated;
create or replace function public.is_owner() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select is_owner from public.profiles where user_id = auth.uid()), false) $$;
create or replace function public.guard_profile_v147() returns trigger language plpgsql security definer set search_path = public as $$
begin -- owner and partner fields change only through the partner functions (or the operator in the database)
  if auth.uid() is not null and coalesce(current_setting('lpf.partner', true), '') <> '1'
     and (new.is_owner, new.partner, new.partner_org, new.partner_since, new.partner_removed_at)
         is distinct from (case when tg_op = 'UPDATE' then old.is_owner else false end, case when tg_op = 'UPDATE' then old.partner else false end,
                           case when tg_op = 'UPDATE' then old.partner_org end, case when tg_op = 'UPDATE' then old.partner_since end, case when tg_op = 'UPDATE' then old.partner_removed_at end) then
    raise exception 'not_allowed: partner fields';
  end if;
  return new;
end $$;
revoke execute on function public.guard_profile_v147() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.profiles'::regclass and tgname = 'profiles_v147_guard') then
    create trigger profiles_v147_guard before insert or update on public.profiles for each row execute function public.guard_profile_v147(); end if;
end $$;
create or replace function public.create_partner_invite() returns text language plpgsql security definer set search_path = public, extensions as $$
declare tok text;
begin
  if not public.is_owner() then raise exception 'not_allowed: only the owner invites partners'; end if;
  delete from public.partner_invites where used_at is null and expires_at < now();
  if (select count(*) from public.partner_invites where used_at is null) >= 20 then raise exception 'rate_limit: invites' using hint = 'Up to 20 open invites.'; end if;
  tok := encode(gen_random_bytes(24), 'hex');
  insert into public.partner_invites (token_hash, created_by) values (encode(digest(tok, 'sha256'), 'hex'), auth.uid());
  return tok; -- shown once to the owner; only the hash is kept
end $$;
create or replace function public.accept_partner_invite(p_token text, p_org text) returns void language plpgsql security definer set search_path = public, extensions as $$
declare h text := encode(digest(coalesce(p_token, ''), 'sha256'), 'hex'); org text := nullif(btrim(coalesce(p_org, '')), '');
begin
  if auth.uid() is null or not public.can_post() then raise exception 'not_allowed: sign in first'; end if;
  if org is not null and (public.has_phone(org) or char_length(org) not between 2 and 80) then raise exception 'not_allowed: organisation name'; end if;
  update public.partner_invites set used_by = auth.uid(), used_at = now() where token_hash = h and used_at is null and expires_at > now();
  if not found then raise exception 'not_allowed: invite used or expired'; end if;
  perform set_config('lpf.partner', '1', true);
  update public.profiles set partner = true, partner_org = org, partner_since = now(), partner_removed_at = null where user_id = auth.uid();
  perform set_config('lpf.partner', '', true);
end $$;
create or replace function public.end_partner(p_user uuid) returns void language plpgsql security definer set search_path = public as $$
begin -- the owner removes a badge, or partners give it up themselves
  if not (public.is_owner() or p_user = auth.uid()) then raise exception 'not_allowed: partner'; end if;
  perform set_config('lpf.partner', '1', true);
  update public.profiles set partner = false, partner_removed_at = now() where user_id = p_user and partner;
  -- the record of when the status was given and removed is kept 365 days after it ends
  update public.profiles set partner_since = null, partner_removed_at = null, partner_org = null where not partner and partner_removed_at < now() - interval '365 days';
  perform set_config('lpf.partner', '', true);
end $$;
create or replace function public.list_partners() returns table (user_id uuid, partner_org text, partner_since timestamptz) language sql stable security definer set search_path = public as $$
  select p.user_id, p.partner_org, p.partner_since from public.profiles p where p.partner and public.is_owner() order by p.partner_since desc $$;
-- Public: which accounts are verified partners (account id and the organisation name they agreed to show). Post owner ids are
-- already public on posts, so this adds only the badge.
create or replace function public.partner_badges() returns table (user_id uuid, partner_org text) language sql stable security definer set search_path = public as $$
  select p.user_id, p.partner_org from public.profiles p where p.partner and not p.blocked $$;
revoke execute on function public.create_partner_invite(), public.accept_partner_invite(text, text), public.end_partner(uuid), public.list_partners() from public, anon;
grant execute on function public.create_partner_invite(), public.accept_partner_invite(text, text), public.end_partner(uuid), public.list_partners() to authenticated;
grant execute on function public.partner_badges() to anon, authenticated;

-- ===== v1.48 match alerts by web push (B006) and neighbour helpers (B20261227215406). No DROP; safe to re-run.
-- Compliance conditions (a)-(h), approved by the owner 2026-12-28: opt-in per device by a tap; the message is encrypted and
-- carries no phone, exact place or photo; a subscription keeps only endpoint, keys, user, post or helper choice and dates;
-- it goes when the post closes or is deleted, when turned off, on account deletion, after 90 days and when the push
-- service says it is gone; alert logs go with the post or after 90 days; moderators see counts only.
create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('match','helper')),
  case_id uuid references public.cases(id) on delete cascade,
  endpoint text not null check (char_length(endpoint) <= 1000 and endpoint ~ '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)/'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{16,40}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '90 days',
  check ((kind = 'match') = (case_id is not null))
);
create unique index if not exists push_subscriptions_one on public.push_subscriptions (user_id, kind, coalesce(case_id, '00000000-0000-0000-0000-000000000000'::uuid), endpoint);
create index if not exists push_subscriptions_case on public.push_subscriptions (case_id);
alter table public.push_subscriptions enable row level security;
do $$ begin if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'push_subscriptions' and policyname = 'push own read') then
  create policy "push own read" on public.push_subscriptions for select to authenticated using (user_id = auth.uid()); end if; end $$;
do $$ begin if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'push_subscriptions' and policyname = 'push own add') then
  create policy "push own add" on public.push_subscriptions for insert to authenticated with check (user_id = auth.uid()); end if; end $$;
do $$ begin if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'push_subscriptions' and policyname = 'push own remove') then
  create policy "push own remove" on public.push_subscriptions for delete to authenticated using (user_id = auth.uid()); end if; end $$;

create table if not exists public.helper_choices (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  city text not null default 'riyadh' check (city = 'riyadh'),
  districts text[] not null check (cardinality(districts) between 1 and 5 and array_to_string(districts, ',') ~ '^[a-z0-9]{2,40}(,[a-z0-9]{2,40})*$'),
  species text[] not null check (cardinality(species) between 1 and 4 and species <@ array['cat','dog','bird','other']),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '90 days'
);
alter table public.helper_choices enable row level security;
do $$ begin if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'helper_choices' and policyname = 'helper own') then
  create policy "helper own" on public.helper_choices for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid()); end if; end $$;

-- Logs the sender keeps so an alert is never repeated and the daily caps hold. No policies: only the sender reads them.
create table if not exists public.match_alerts (
  case_id uuid not null references public.cases(id) on delete cascade,   -- the subscribed post that was told
  other_id uuid not null references public.cases(id) on delete cascade,  -- the new post it may match
  score integer not null check (score between 0 and 100),
  sent_at timestamptz not null default now(),
  primary key (case_id, other_id)
);
create table if not exists public.helper_alerts (
  user_id uuid not null references auth.users(id) on delete cascade,
  case_id uuid not null references public.cases(id) on delete cascade,
  sent_at timestamptz not null default now(),
  primary key (user_id, case_id)
);
create table if not exists public.alert_runs (case_id uuid primary key references public.cases(id) on delete cascade, at timestamptz not null default now());
alter table public.match_alerts enable row level security;
alter table public.helper_alerts enable row level security;
alter table public.alert_runs enable row level security;
revoke all on public.match_alerts, public.helper_alerts, public.alert_runs from anon, authenticated;

-- Who may add a subscription: only for yourself, a match alert only for your own open post, at most 10 per person.
create or replace function public.guard_push_v148() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.user_id is distinct from auth.uid() then raise exception 'not_allowed: alerts are your own'; end if;
  if new.kind = 'match' and not exists (select 1 from public.cases c where c.id = new.case_id and c.owner_id = auth.uid() and c.status = 'open') then
    raise exception 'not_allowed: alerts only for your own open post';
  end if;
  if (select count(*) from public.push_subscriptions where user_id = new.user_id) >= 10 then raise exception 'rate_limit: alerts' using hint = 'Up to 10 alert devices and posts.'; end if;
  new.created_at := now(); new.expires_at := now() + interval '90 days';
  return new;
end $$;
create or replace trigger push_v148_guard before insert on public.push_subscriptions for each row execute function public.guard_push_v148();
revoke execute on function public.guard_push_v148() from public, anon, authenticated;

-- Saving helper choices again renews them for 90 days.
create or replace function public.guard_helper_v148() returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.created_at := case when tg_op = 'INSERT' then now() else old.created_at end; new.expires_at := now() + interval '90 days';
  return new;
end $$;
create or replace trigger helper_v148_guard before insert or update on public.helper_choices for each row execute function public.guard_helper_v148();
revoke execute on function public.guard_helper_v148() from public, anon, authenticated;

-- Keep my alerts for another 90 days (the person taps "Keep alerts on").
create or replace function public.renew_alerts() returns void language sql security definer set search_path = public as $$
  update public.push_subscriptions set expires_at = now() + interval '90 days' where user_id = auth.uid();
  update public.helper_choices set expires_at = now() + interval '90 days' where user_id = auth.uid();
$$;
revoke execute on function public.renew_alerts() from public, anon;
grant execute on function public.renew_alerts() to authenticated;

-- Moderators see counts only, never who or which districts (condition f).
create or replace function public.alert_counts() returns json language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_allowed: moderators only'; end if;
  return json_build_object('match_devices', (select count(*) from public.push_subscriptions where kind = 'match'),
    'helpers', (select count(*) from public.helper_choices where expires_at > now()),
    'sent_7d', (select count(*) from public.match_alerts where sent_at > now() - interval '7 days') + (select count(*) from public.helper_alerts where sent_at > now() - interval '7 days'));
end $$;
revoke execute on function public.alert_counts() from public, anon;
grant execute on function public.alert_counts() to authenticated;

-- The sender claims a post once: returns it only if it is open, not held, recent, and not handled before.
create or replace function public.alert_claim(p_case uuid) returns setof public.cases language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.cases where id = p_case and status = 'open' and held_for is null and created_at > now() - interval '30 days') then return; end if;
  insert into public.alert_runs (case_id) values (p_case) on conflict do nothing;
  if not found then return; end if;
  return query select * from public.cases where id = p_case;
end $$;
revoke execute on function public.alert_claim(uuid) from public, anon, authenticated;
grant execute on function public.alert_claim(uuid) to service_role;

-- A post that opens (new, or released by a moderator) asks the Edge Function "lpf-alerts" to check it; a post that stops
-- being open loses its match alerts. Nothing is called until 'alerts_on' = '1' is set after the function is deployed,
-- and a failure here never blocks saving the post.
create or replace function public.case_alerts_v148() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.status <> 'open' and old.status = 'open' then
    delete from public.push_subscriptions where case_id = new.id;
  end if;
  if new.status = 'open' and new.held_for is null and (tg_op = 'INSERT' or old.status <> 'open' or old.held_for is not null)
     and exists (select 1 from public.lpf_settings where key = 'alerts_on' and value = '1') then
    begin
      perform net.http_post(url := s.value || '/functions/v1/lpf-alerts', body := jsonb_build_object('case_id', new.id), timeout_milliseconds := 30000)
      from public.lpf_settings s where s.key = 'project_url' and s.value ~ '^https://[a-z0-9]+\.supabase\.co$';
    exception when others then raise warning 'lpf-alerts call failed: %', sqlerrm;
    end;
  end if;
  return new;
end $$;
create or replace trigger cases_alerts_v148 after insert or update of status, held_for on public.cases for each row execute function public.case_alerts_v148();
revoke execute on function public.case_alerts_v148() from public, anon, authenticated;

-- Daily clean-up (conditions d and e): expired subscriptions and helper choices; logs after 90 days.
create or replace function public.alerts_retention() returns void language sql security definer set search_path = public as $$
  delete from public.push_subscriptions where expires_at < now();
  delete from public.helper_choices where expires_at < now();
  delete from public.match_alerts where sent_at < now() - interval '90 days';
  delete from public.helper_alerts where sent_at < now() - interval '90 days';
  delete from public.alert_runs where at < now() - interval '90 days';
$$;
revoke execute on function public.alerts_retention() from public, anon, authenticated;
select cron.unschedule(jobid) from cron.job where jobname = 'lpf-alerts-retention';
select cron.schedule('lpf-alerts-retention', '7 4 * * *', 'select public.alerts_retention()');

-- The public half of the alert key, set once after the function is deployed (the private half is a Supabase function
-- secret only). Browsers need it to make a push address.
create or replace function public.push_public_key() returns text language sql stable security definer set search_path = public as $$
  select value from public.lpf_settings where key = 'vapid_public' and value ~ '^[A-Za-z0-9_-]{87}$';
$$;
grant execute on function public.push_public_key() to anon, authenticated;

-- The site's alert key pair (VAPID). The Edge Function makes it itself the first time it runs, so the private half is never
-- typed, shown or copied anywhere: it is kept only here, in a schema no visitor, account or moderator can reach, and only the
-- function (service role) reads it. The public half is copied to lpf_settings for browsers.
create schema if not exists lpf_private;
revoke all on schema lpf_private from public, anon, authenticated;
create table if not exists lpf_private.push_keys (id integer primary key default 1 check (id = 1), public_key text not null, private_key text not null, created_at timestamptz not null default now());
revoke all on lpf_private.push_keys from public, anon, authenticated;
create or replace function public.alert_keys() returns table (public_key text, private_key text) language sql stable security definer set search_path = public as $$
  select public_key, private_key from lpf_private.push_keys where id = 1;
$$;
create or replace function public.alert_keys_set(p_public text, p_private text) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_public !~ '^[A-Za-z0-9_-]{87}$' or p_private !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'not_allowed: key format'; end if;
  insert into lpf_private.push_keys (id, public_key, private_key) values (1, p_public, p_private) on conflict (id) do nothing;
  if found then insert into public.lpf_settings (key, value) values ('vapid_public', p_public) on conflict (key) do update set value = excluded.value; end if;
end $$;
revoke execute on function public.alert_keys(), public.alert_keys_set(text, text) from public, anon, authenticated;
grant execute on function public.alert_keys(), public.alert_keys_set(text, text) to service_role;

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

-- 32. v1.51 (backlog B20261231165402, finding F20261231165400b, owner approval in chat 2026-12-31): the Edge Functions
--     lpf-photo-cleanup and lpf-alerts answer only calls that carry the database's own secret (header x-lpf-key).
--     The secret is made here once, kept in lpf_private (no one but the database and the service role can read it) and never
--     leaves the database except in that header. The functions check it with fn_key_ok(). No DROP; safe to re-run.
create schema if not exists lpf_private;
revoke all on schema lpf_private from public, anon, authenticated;
create table if not exists lpf_private.fn_key (id integer primary key default 1 check (id = 1), secret text not null, created_at timestamptz not null default now());
revoke all on lpf_private.fn_key from public, anon, authenticated;
insert into lpf_private.fn_key (id, secret) values (1, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')) on conflict (id) do nothing;
create or replace function public.fn_key_ok(p_key text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(p_key, '') <> '' and exists (select 1 from lpf_private.fn_key where id = 1 and secret = p_key);
$$;
revoke execute on function public.fn_key_ok(text) from public, anon, authenticated;
grant execute on function public.fn_key_ok(text) to service_role;
create or replace function public.fn_headers() returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('Content-Type', 'application/json', 'x-lpf-key', (select secret from lpf_private.fn_key where id = 1));
$$;
revoke execute on function public.fn_headers() from public, anon, authenticated;

select cron.unschedule(jobid) from cron.job where jobname = 'lpf-photo-cleanup';
select cron.schedule('lpf-photo-cleanup', '47 3 * * *', $job$
  select net.http_post(url := s.value || '/functions/v1/lpf-photo-cleanup', body := '{}'::jsonb, headers := public.fn_headers(), timeout_milliseconds := 60000)
  from public.lpf_settings s where s.key = 'project_url' and s.value ~ '^https://[a-z0-9]+\.supabase\.co$';
$job$);

create or replace function public.case_alerts_v148() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.status <> 'open' and old.status = 'open' then
    delete from public.push_subscriptions where case_id = new.id;
  end if;
  if new.status = 'open' and new.held_for is null and (tg_op = 'INSERT' or old.status <> 'open' or old.held_for is not null)
     and exists (select 1 from public.lpf_settings where key = 'alerts_on' and value = '1') then
    begin
      perform net.http_post(url := s.value || '/functions/v1/lpf-alerts', body := jsonb_build_object('case_id', new.id), headers := public.fn_headers(), timeout_milliseconds := 30000)
      from public.lpf_settings s where s.key = 'project_url' and s.value ~ '^https://[a-z0-9]+\.supabase\.co$';
    exception when others then raise warning 'lpf-alerts call failed: %', sqlerrm;
    end;
  end if;
  return new;
end $$;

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

-- 34. v1.54 (backlog B20261231043331, finding F20261231043331, owner approval in chat 2026-12-31, option A): "Hide from the map"
--     really hides the pin. A post with on_map = false keeps only a point rounded to 2 decimals (about 1 km) in the public
--     columns; its ~100 m pin is kept in lpf_private.case_pins (nobody but the database can read it) and comes back when the
--     owner shows the post on the map again. Distance matching and alerts keep working with the ~1 km point. No DROP; safe to re-run.
create schema if not exists lpf_private;
revoke all on schema lpf_private from public, anon, authenticated;
create table if not exists lpf_private.case_pins (
  case_id uuid primary key references public.cases(id) on delete cascade deferrable initially deferred,
  lat double precision not null, lng double precision not null, updated_at timestamptz not null default now());
revoke all on lpf_private.case_pins from public, anon, authenticated;
create or replace function public.case_hide_pin() returns trigger language plpgsql security definer set search_path = public as $$
declare moved boolean; p record;
begin
  if current_setting('lpf.pin_backfill', true) = '1' then return new; end if;
  moved := tg_op = 'INSERT' or new.lat is distinct from old.lat or new.lng is distinct from old.lng;
  if moved then
    if new.lat is null or new.lng is null then delete from lpf_private.case_pins where case_id = new.id;
    else insert into lpf_private.case_pins (case_id, lat, lng) values (new.id, new.lat, new.lng)
      on conflict (case_id) do update set lat = excluded.lat, lng = excluded.lng, updated_at = now(); end if;
  end if;
  if new.on_map is not true then
    if not moved and old.on_map is true and new.lat is not null and new.lng is not null then
      insert into lpf_private.case_pins (case_id, lat, lng) values (new.id, new.lat, new.lng)
        on conflict (case_id) do update set lat = excluded.lat, lng = excluded.lng, updated_at = now();
    end if;
    if new.lat is not null then new.lat := round(new.lat::numeric, 2)::double precision; end if;
    if new.lng is not null then new.lng := round(new.lng::numeric, 2)::double precision; end if;
  elsif tg_op = 'UPDATE' and old.on_map is not true and not moved then
    select c.lat, c.lng into p from lpf_private.case_pins c where c.case_id = new.id;
    if found then new.lat := p.lat; new.lng := p.lng; end if;
  end if;
  return new;
end $$;
revoke execute on function public.case_hide_pin() from public, anon, authenticated;
create or replace trigger cases_1_hide_pin before insert or update of lat, lng, on_map on public.cases for each row execute function public.case_hide_pin();
-- Posts already off the map: keep their ~100 m pin privately, then show only ~1 km (runs once; a second run changes nothing).
-- One DO block = one transaction, so the "skip the trigger" setting is still on when the UPDATE runs (security review, 1 Jan 2027).
do $$ begin
  insert into lpf_private.case_pins (case_id, lat, lng)
    select id, lat, lng from public.cases where on_map is not true and lat is not null and lng is not null on conflict (case_id) do nothing;
  perform set_config('lpf.pin_backfill', '1', true);
  update public.cases set lat = round(lat::numeric, 2)::double precision, lng = round(lng::numeric, 2)::double precision
    where on_map is not true and lat is not null and lng is not null and (lat <> round(lat::numeric, 2)::double precision or lng <> round(lng::numeric, 2)::double precision);
  perform set_config('lpf.pin_backfill', '', true);
end $$;
-- v1.54 (UAT-03): a public WhatsApp number is a whole number (9 to 15 digits, optional leading +), never a fragment like "123"
-- that sends people to a stranger. Mirrors waValid() in guard.js. An old number that is not a whole number (it would only
-- give a broken or wrong wa.me link) is removed first, so every row passes and no later edit of an old post is blocked.
update public.cases set public_whatsapp = null where public_whatsapp is not null and public_whatsapp !~ '^\+?[0-9]{9,15}$';
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'cases_wa_format' and conrelid = 'public.cases'::regclass) then
    alter table public.cases add constraint cases_wa_format check (public_whatsapp is null or public_whatsapp ~ '^\+?[0-9]{9,15}$') not valid;
  end if;
end $$;
alter table public.cases validate constraint cases_wa_format;
