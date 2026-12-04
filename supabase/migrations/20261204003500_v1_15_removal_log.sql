-- v1.15: Removal log (backlog B004). Same as supabase/schema.sql section 16.
-- Tested on local PostgreSQL 16 with stubbed Supabase auth and pg_cron (runs twice, no DROP).
-- Every time a moderator hides a post or shows it again, the database writes one line: when, which post, what, and why
-- (the reasons people gave in their reports, or "moderator decision"). No person's id or email is kept. Only moderators
-- read it (Moderation page); nobody can add, change or delete lines through the site. Lines are removed after 365 days.
create table if not exists public.moderation_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  case_id uuid not null,
  action text not null check (action in ('hidden','restored')),
  reason text not null check (char_length(reason) <= 300)
);
alter table public.moderation_log enable row level security;
revoke all on public.moderation_log from anon, authenticated;
grant select on public.moderation_log to authenticated;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'moderation_log' and policyname = 'removal log: moderators read') then
    create policy "removal log: moderators read" on public.moderation_log for select to authenticated using (public.is_admin()); end if;
end $$;
create or replace function public.log_moderation() returns trigger language plpgsql security definer set search_path = public as $$
declare why text;
begin
  if (old.status = 'hidden') = (new.status = 'hidden') then return new; end if;
  if new.status = 'hidden' then
    select string_agg(r, '; ') into why from (select distinct left(f.reason, 120) as r from public.flags f where f.case_id = new.id order by 1 limit 3) x;
    insert into public.moderation_log (case_id, action, reason) values (new.id, 'hidden', left(coalesce(nullif(why, ''), 'moderator decision'), 300));
  else
    insert into public.moderation_log (case_id, action, reason) values (new.id, 'restored', 'shown again by a moderator');
  end if;
  return new;
end $$;
revoke execute on function public.log_moderation() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.cases'::regclass and tgname = 'cases_log_moderation') then
    create trigger cases_log_moderation after update of status on public.cases for each row execute function public.log_moderation(); end if;
end $$;
select cron.unschedule(jobid) from cron.job where jobname = 'lpf-removal-log-retention';
select cron.schedule('lpf-removal-log-retention', '27 3 * * *', $job$
  delete from public.moderation_log where at < now() - interval '365 days';
$job$);
