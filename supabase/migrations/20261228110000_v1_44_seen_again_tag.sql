-- v1.44 (2026-12-28): 'seen here again' from a sighting, and collar-tag codes on found posts (B20261227215404, B20261227215408).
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
