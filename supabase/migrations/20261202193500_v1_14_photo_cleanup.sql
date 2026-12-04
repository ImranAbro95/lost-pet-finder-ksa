-- v1.14: Photo files leave with their post (backlog B20261125211824). Same as supabase/schema.sql section 15.
-- Tested on local PostgreSQL 16 with stubbed Supabase auth, storage, pg_cron and pg_net (runs twice, no DROP).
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
