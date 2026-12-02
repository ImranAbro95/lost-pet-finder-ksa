-- v1.13: Fingerprint visibility (backlog B20261125211700). Same as supabase/schema.sql section 14.
-- Tested on local PostgreSQL 16 with stubbed Supabase auth (runs twice, no DROP).
-- Fingerprints follow their post: a hidden post's fingerprints are readable only by its owner and moderators, the same
-- people who can read the post itself (the check runs through the "cases: anyone can read" rule).
do $$ begin
  if exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'photo_vectors' and policyname = 'vectors: anyone can read') then
    alter policy "vectors: anyone can read" on public.photo_vectors rename to "vectors: read when the post is visible";
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'photo_vectors' and policyname = 'vectors: read when the post is visible') then
    create policy "vectors: read when the post is visible" on public.photo_vectors for select using (false);
  end if;
end $$;
alter policy "vectors: read when the post is visible" on public.photo_vectors
  using (exists (select 1 from public.cases c where c.id = photo_vectors.case_id));
