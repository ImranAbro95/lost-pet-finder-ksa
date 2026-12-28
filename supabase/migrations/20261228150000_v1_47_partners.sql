-- v1.47 (2026-12-28): invite-only verified partners (B20261227215407).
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
