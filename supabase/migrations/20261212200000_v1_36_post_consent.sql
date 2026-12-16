-- 28. v1.36 (backlog B20261128184948, findings F20261128184948b + F20261205184932b, owner-approved): per-post consent
--     is provable. No DROP; safe to re-run.
--  a) A consent row can say what it was given for (ref_table + ref_id: the post, care request or adoption listing) and
--     which country's privacy notice was in force (notice_country). The profile keeps the country of the accepted notice.
--  b) The database writes the consent row itself, in the same transaction as the post: a post, care request or adoption
--     listing cannot exist without its 'public_post' consent row, and adding a WhatsApp number to a post writes a
--     'public_whatsapp' row linked to that post. The site no longer writes these rows (before, a failed write was ignored).
--  c) People can still add their own plain consent rows (old clients), but never ones that claim to be linked to a post.
alter table public.consents add column if not exists ref_table text check (ref_table in ('cases','care_requests','adoption_listings'));
alter table public.consents add column if not exists ref_id uuid;
alter table public.consents add column if not exists notice_country text check (notice_country in ('sa','ae','pk'));
alter table public.profiles add column if not exists notice_country text check (notice_country in ('sa','ae','pk'));
create index if not exists consents_ref_idx on public.consents (ref_table, ref_id);
alter policy "consents: add own" on public.consents
  with check (user_id = auth.uid() and public.record_quota_ok() and ref_table is null and ref_id is null);

-- Accept the privacy notice and terms, recording which country's version was shown (sa, ae or pk).
create or replace function public.accept_privacy(notice_version text, adult boolean, country text) returns void
language plpgsql security definer set search_path = public as $$
declare c text := case when country in ('sa','ae','pk') then country end;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  if not adult then raise exception 'must be 18 or older'; end if;
  insert into public.profiles (user_id, privacy_version, accepted_at, is_adult, notice_country)
    values (auth.uid(), notice_version, now(), true, c)
    on conflict (user_id) do update set privacy_version = excluded.privacy_version, accepted_at = now(), is_adult = true,
      notice_country = excluded.notice_country;
  insert into public.consents (user_id, purpose, version, notice_country) values
    (auth.uid(), 'privacy_notice', notice_version, c), (auth.uid(), 'terms', notice_version, c), (auth.uid(), 'adult', notice_version, c);
  insert into public.privacy_log (user_id, action, detail) values (auth.uid(), 'accept', left(notice_version || coalesce(' ' || c, ''), 200));
end $$;
-- The old two-argument call (pages opened before v1.36) still works and records no country.
create or replace function public.accept_privacy(notice_version text, adult boolean) returns void
language sql security definer set search_path = public as $$ select public.accept_privacy(notice_version, adult, null::text) $$;
revoke execute on function public.accept_privacy(text, boolean, text), public.accept_privacy(text, boolean) from public, anon;
grant execute on function public.accept_privacy(text, boolean, text), public.accept_privacy(text, boolean) to authenticated;

-- The consent row for a new post (cases) and for a WhatsApp number shown on it.
create or replace function public.record_case_consent() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text; c text;
begin
  select privacy_version, notice_country into v, c from public.profiles where user_id = new.owner_id;
  if tg_op = 'INSERT' then
    insert into public.consents (user_id, purpose, version, ref_table, ref_id, notice_country)
      values (new.owner_id, 'public_post', coalesce(v, 'unknown'), 'cases', new.id, c);
  end if;
  if new.public_whatsapp is not null and (tg_op = 'INSERT' or old.public_whatsapp is null) then
    insert into public.consents (user_id, purpose, version, ref_table, ref_id, notice_country)
      values (new.owner_id, 'public_whatsapp', coalesce(v, 'unknown'), 'cases', new.id, c);
  end if;
  return null;
end $$;
-- The consent row for a new care request or adoption listing (both are public posts).
create or replace function public.record_more_consent() returns trigger
language plpgsql security definer set search_path = public as $$
declare v text; c text;
begin
  select privacy_version, notice_country into v, c from public.profiles where user_id = new.owner_id;
  insert into public.consents (user_id, purpose, version, ref_table, ref_id, notice_country)
    values (new.owner_id, 'public_post', coalesce(v, 'unknown'), tg_table_name, new.id, c);
  return null;
end $$;
revoke execute on function public.record_case_consent(), public.record_more_consent() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'cases_consent' and tgrelid = 'public.cases'::regclass) then
    create trigger cases_consent after insert on public.cases for each row execute function public.record_case_consent(); end if;
  if not exists (select 1 from pg_trigger where tgname = 'cases_whatsapp_consent' and tgrelid = 'public.cases'::regclass) then
    create trigger cases_whatsapp_consent after update of public_whatsapp on public.cases for each row
      when (new.public_whatsapp is not null and old.public_whatsapp is null) execute function public.record_case_consent(); end if;
  if not exists (select 1 from pg_trigger where tgname = 'care_requests_consent' and tgrelid = 'public.care_requests'::regclass) then
    create trigger care_requests_consent after insert on public.care_requests for each row execute function public.record_more_consent(); end if;
  if not exists (select 1 from pg_trigger where tgname = 'adoption_listings_consent' and tgrelid = 'public.adoption_listings'::regclass) then
    create trigger adoption_listings_consent after insert on public.adoption_listings for each row execute function public.record_more_consent(); end if;
end $$;
