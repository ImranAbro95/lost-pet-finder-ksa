-- v1.46 (2026-12-28): public map of posts, owner opt-out (B20261227215405).
-- ===== v1.46 (B20261227215405, approved by Imran 28 Dec with Compliance's conditions): public map of posts. on_map = the owner
-- lets a post with a pin show on the public map (at the stored ~100 m point). Posts made before this release stay off until
-- their owner turns it on (column default false); new posts send their choice (on unless "Don't show my post on the map").
-- No new data: lat/lng are already public on each post. No DROP; safe to re-run.
alter table public.cases add column if not exists on_map boolean not null default false;
