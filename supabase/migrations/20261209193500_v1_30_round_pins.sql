-- v1.30 (B20261203101238): map pins on posts are stored rounded to about 100 m. Same as schema.sql section 27.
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
