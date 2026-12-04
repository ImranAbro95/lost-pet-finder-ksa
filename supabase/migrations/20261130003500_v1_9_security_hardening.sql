-- v1.9: Security hardening (backlog B20261124142946). Same as supabase/schema.sql section 12.
-- Tested on local PostgreSQL 16 with stubbed Supabase auth (runs twice, no DROP).
-- a) The server sets created_at on every insert made by a signed-in person (a client-sent date would dodge the daily limits).
create or replace function public.stamp_created_at() returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null then new.created_at := now(); end if;
  return new;
end $$;
-- b) Owner edits cannot undo moderation, change who owns a post, or reset its age.
create or replace function public.guard_case_owner_edit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin() then return new; end if; -- service jobs (retention) and moderators
  if not public.can_post() then raise exception 'not_allowed: blocked'; end if;
  if new.owner_id is distinct from old.owner_id or new.created_at is distinct from old.created_at or new.id is distinct from old.id then
    raise exception 'not_allowed: fixed fields';
  end if;
  if old.status = 'hidden' and new.status is distinct from 'hidden' then raise exception 'not_allowed: hidden by moderator'; end if;
  if new.status = 'hidden' and old.status is distinct from 'hidden' then raise exception 'not_allowed: only moderators hide posts'; end if;
  return new;
end $$;
-- c) Photos must be files in this project's own bucket, in the poster's folder.
create or replace function public.guard_case_photos() returns trigger language plpgsql set search_path = public as $$
declare p text;
begin
  foreach p in array coalesce(new.photos, '{}') loop
    if p !~ ('^https://[a-z0-9]{20}\.supabase\.co/storage/v1/object/public/pet-photos/' || new.owner_id::text || '/[A-Za-z0-9._-]+$') then
      raise exception 'bad_photo_url';
    end if;
  end loop;
  return new;
end $$;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.cases'::regclass and tgname = 'cases_0_stamp') then
    create trigger cases_0_stamp before insert on public.cases for each row execute function public.stamp_created_at(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.messages'::regclass and tgname = 'messages_0_stamp') then
    create trigger messages_0_stamp before insert on public.messages for each row execute function public.stamp_created_at(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.flags'::regclass and tgname = 'flags_0_stamp') then
    create trigger flags_0_stamp before insert on public.flags for each row execute function public.stamp_created_at(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.cases'::regclass and tgname = 'cases_owner_edit_guard') then
    create trigger cases_owner_edit_guard before update on public.cases for each row execute function public.guard_case_owner_edit(); end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.cases'::regclass and tgname = 'cases_photos_guard') then
    create trigger cases_photos_guard before insert or update of photos on public.cases for each row execute function public.guard_case_photos(); end if;
end $$;
-- d) Messages: only to the post owner (post not hidden), or the post owner replying to someone who wrote about that post.
--    The "who may I write to" test is a security-definer function: a policy on messages that reads messages directly
--    fails with "infinite recursion detected in policy" (tested on PostgreSQL 16).
create or replace function public.may_message(p_case uuid, p_to uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.cases c where c.id = p_case and c.owner_id = p_to and c.status <> 'hidden')
      or exists (select 1 from public.cases c join public.messages m on m.case_id = c.id
                 where c.id = p_case and c.owner_id = auth.uid() and m.from_id = p_to and m.to_id = auth.uid()) $$;
revoke execute on function public.may_message(uuid, uuid) from public, anon;
grant execute on function public.may_message(uuid, uuid) to authenticated;
alter policy "messages: send as yourself" on public.messages with check (
  from_id = auth.uid() and from_id <> to_id and public.can_post() and public.may_message(case_id, to_id));
-- e) Storage: only people allowed to post may upload.
alter policy "photos: upload to own folder" on storage.objects
  with check (bucket_id = 'pet-photos' and (storage.foldername(name))[1] = auth.uid()::text and public.can_post());
-- f) Fingerprints: known models only, sane size (not valid = existing rows are not re-checked).
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.photo_vectors'::regclass and conname = 'photo_vectors_model_known') then
    alter table public.photo_vectors add constraint photo_vectors_model_known
      check (model in ('basic-colour-v1','Xenova/dinov2-small','Xenova/clip-vit-base-patch32')) not valid; end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.photo_vectors'::regclass and conname = 'photo_vectors_dims') then
    alter table public.photo_vectors add constraint photo_vectors_dims check (extensions.vector_dims(v) <= 1024) not valid; end if;
end $$;
