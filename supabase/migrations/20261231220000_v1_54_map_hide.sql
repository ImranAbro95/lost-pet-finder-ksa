-- v1.54 (2026-12-31): Hide from the map really hides the pin, see schema.sql section 34.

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
