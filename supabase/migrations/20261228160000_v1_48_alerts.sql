-- v1.48 (2026-12-28): match alerts by web push (B006) and neighbour helpers (B20261227215406).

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
