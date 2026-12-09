-- v1.27 migration (backlog B20261130043338, finding F20261130043338). Same text as schema.sql section 24. Run once in Supabase.
-- Safe to re-run; no DROP. Leaves every existing row and file as it is.
-- 24. v1.27 (backlog B20261130043338): upload and record limits per person. No DROP; safe to re-run.
-- a) Photos: at most 20 uploads a day and 80 files in total per person (5 posts x 4 photos a day); moderators unlimited.
--    The count runs in a security-definer function: a storage.objects policy that reads storage.objects would recurse.
create or replace function public.upload_quota_ok() returns boolean
language sql stable security definer set search_path = public, storage as $$
  select public.is_admin() or (
    (select count(*) from storage.objects o where o.bucket_id = 'pet-photos'
       and (storage.foldername(o.name))[1] = auth.uid()::text and o.created_at > now() - interval '24 hours') < 20
    and (select count(*) from storage.objects o where o.bucket_id = 'pet-photos'
       and (storage.foldername(o.name))[1] = auth.uid()::text) < 80) $$;
revoke execute on function public.upload_quota_ok() from public, anon;
grant execute on function public.upload_quota_ok() to authenticated;
alter policy "photos: upload to own folder" on storage.objects
  with check (bucket_id = 'pet-photos' and (storage.foldername(name))[1] = auth.uid()::text and public.can_post() and public.upload_quota_ok());
-- b) The site shrinks photos to 1280 px JPEG (and below 900 KB, data.js shrink) before upload, so 1 MB per file is plenty.
update storage.buckets set file_size_limit = 1048576 where id = 'pet-photos' and coalesce(file_size_limit, 0) <> 1048576;
-- c) Consent rows and the privacy log: at most 50 a day per person (stops a script filling the database through
--    accept_privacy, log_privacy, withdraw_whatsapp or direct consent inserts; normal use writes a handful).
--    Deleting the account and withdrawing consent always work: over the limit, their extra log row is skipped
--    (the person already has 50 log rows today), the action itself goes ahead.
create or replace function public.record_quota_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select (select count(*) from public.consents where user_id = auth.uid() and given_at > now() - interval '24 hours') < 50
     and (select count(*) from public.privacy_log where user_id = auth.uid() and at > now() - interval '24 hours') < 50 $$;
revoke execute on function public.record_quota_ok() from public, anon;
grant execute on function public.record_quota_ok() to authenticated;
alter policy "consents: add own" on public.consents with check (user_id = auth.uid() and public.record_quota_ok());
create or replace function public.guard_record_quota() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.record_quota_ok() then
    if tg_table_name = 'privacy_log' then
      if new.action in ('delete_account', 'withdraw') then return null; end if;
    end if;
    raise exception 'rate_limit: records' using hint = 'Up to 50 consent or privacy records a day.';
  end if;
  return new;
end $$;
revoke execute on function public.guard_record_quota() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.privacy_log'::regclass and tgname = 'privacy_log_quota') then
    create trigger privacy_log_quota before insert on public.privacy_log for each row execute function public.guard_record_quota(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.consents'::regclass and tgname = 'consents_quota') then
    create trigger consents_quota before insert on public.consents for each row execute function public.guard_record_quota(); end if;
end $$;
