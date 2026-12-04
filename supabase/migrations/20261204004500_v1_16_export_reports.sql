-- v1.16: Your own reports in "Download my data" (backlog B20261125211825). Same as supabase/schema.sql section 17.
-- Tested on local PostgreSQL 16 with stubbed Supabase auth (runs twice, no DROP).
-- A signed-in person can read the reports they sent themselves (reason, time, which post or message), so the export
-- can include them. Other people's reports stay readable only by moderators.
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'flags' and policyname = 'flags: reporter reads own') then
    create policy "flags: reporter reads own" on public.flags for select to authenticated using (reporter_id = auth.uid()); end if;
end $$;
