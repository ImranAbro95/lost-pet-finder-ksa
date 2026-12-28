-- v1.45 (2026-12-28): remove the 'seen here again' copy when its sighting is deleted or hidden (B20261228121920).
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
