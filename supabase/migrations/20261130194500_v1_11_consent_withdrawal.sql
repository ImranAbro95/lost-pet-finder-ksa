-- v1.11: Consent withdrawal (backlog B20261125211823). Same as supabase/schema.sql section 13.
-- Tested on local PostgreSQL 16 with stubbed Supabase auth (runs twice, no DROP).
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
