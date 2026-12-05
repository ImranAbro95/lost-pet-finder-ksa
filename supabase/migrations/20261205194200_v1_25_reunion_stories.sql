-- 23. v1.25 (backlog B008, owner decision 2026-11-27): reunion stories on the home page. No DROP; safe to re-run.
--     The owner of a REUNITED post may share one short story (10-400 characters) and choose to show the post's first photo.
--     Its own opt-in consent: the row records which consent wording was accepted (consent_version) and when (created_at);
--     removing the story withdraws it. Everyone can read a story only while its post is reunited and not held for review
--     (reopening the post takes it off the site); the owner and moderators always can. No phone numbers; text that the post
--     screening would hold (sale, payment, insult, impersonation, contact details) is refused. Up to 5 stories a day per person.
--     Deleted with the post (on delete cascade, so also by the 365-day retention job) and with the account.
create table if not exists public.reunion_stories (
  case_id uuid primary key references public.cases(id) on delete cascade,
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  story text not null check (char_length(btrim(story)) between 10 and 400),
  show_photo boolean not null default false,
  consent_version text not null check (consent_version ~ '^story-[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  created_at timestamptz not null default now()
);
create index if not exists reunion_stories_created_idx on public.reunion_stories (created_at desc);
create index if not exists reunion_stories_owner_idx on public.reunion_stories (owner_id, created_at desc);
alter table public.reunion_stories enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reunion_stories' and policyname = 'stories: public while the post is reunited') then
    create policy "stories: public while the post is reunited" on public.reunion_stories for select using (
      owner_id = auth.uid() or public.is_admin()
      or exists (select 1 from public.cases c where c.id = reunion_stories.case_id and c.status = 'reunited' and c.held_for is null)); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reunion_stories' and policyname = 'stories: owner of a reunited post adds') then
    create policy "stories: owner of a reunited post adds" on public.reunion_stories for insert to authenticated with check (
      owner_id = auth.uid() and public.can_post()
      and exists (select 1 from public.cases c where c.id = reunion_stories.case_id and c.owner_id = auth.uid()
                  and c.status = 'reunited' and c.held_for is null)); end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'reunion_stories' and policyname = 'stories: owner or moderator deletes') then
    create policy "stories: owner or moderator deletes" on public.reunion_stories for delete to authenticated
      using (owner_id = auth.uid() or public.is_admin()); end if;
end $$;
-- No update rule: to change a story, remove it and write a new one (so each consent stays tied to the text it covered).
create or replace function public.guard_story() returns trigger language plpgsql security definer set search_path = public as $$
declare why text;
begin
  new.story := btrim(new.story);
  if auth.uid() is not null then new.created_at := now(); end if;
  if public.has_phone(new.story) then
    raise exception 'phone_in_text' using hint = 'Use private messages to share a number.';
  end if;
  why := public.screen_text(new.story);
  if why is not null then raise exception 'story_screened: %', why; end if;
  if auth.uid() is not null and not public.is_admin()
     and (select count(*) from public.reunion_stories where owner_id = new.owner_id and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'rate_limit: stories' using hint = 'Up to 5 stories a day.';
  end if;
  return new;
end $$;
revoke execute on function public.guard_story() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.reunion_stories'::regclass and tgname = 'reunion_stories_guard') then
    create trigger reunion_stories_guard before insert on public.reunion_stories for each row execute function public.guard_story(); end if;
end $$;
