-- v1.51 (2026-12-31): secret header for the Edge Functions, see schema.sql section 32.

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
