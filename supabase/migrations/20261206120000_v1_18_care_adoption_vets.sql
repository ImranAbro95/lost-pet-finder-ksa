-- v1.18: Pet care, Adoption (free only), Vets & health, Help. Same as supabase/schema.sql section 19.
-- Tested on local PostgreSQL 16 with stubbed Supabase auth (runs twice, no DROP). Owner approval 2026-12-04 (board document, release v1.18).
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
