-- v1.22: Administrator dashboard (owner request, Imran 2026-12-04). Same as supabase/schema.sql section 21.
-- Read-only functions for the site's administrator: totals, a 30-day chart, every account with its sign-up and last sign-in
-- time and what it has done, and one account's activity. Each one refuses anyone who is not an administrator
-- (profiles.is_admin). Message TEXT is never returned here (only that a message was sent, when, and on which post); moderators
-- still read a message only when it is reported. Nothing is stored: no new table, no new data. No DROP; safe to re-run.

create or replace function public.admin_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if not public.is_admin() then raise exception 'not_allowed: administrators only'; end if;
  select jsonb_build_object(
    'users', (select count(*) from auth.users),
    'users_7d', (select count(*) from auth.users where created_at > now() - interval '7 days'),
    'active_7d', (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
    'active_30d', (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days'),
    'blocked', (select count(*) from public.profiles where blocked),
    'admins', (select count(*) from public.profiles where is_admin),
    'lost_open', (select count(*) from public.cases where kind = 'lost' and status = 'open'),
    'found_open', (select count(*) from public.cases where kind = 'found' and status = 'open'),
    'reunited', (select count(*) from public.cases where status = 'reunited'),
    'posts', (select count(*) from public.cases),
    'posts_7d', (select count(*) from public.cases where created_at > now() - interval '7 days'),
    'messages', (select count(*) from public.messages) + (select count(*) from public.pair_messages),
    'messages_7d', (select count(*) from public.messages where created_at > now() - interval '7 days')
                 + (select count(*) from public.pair_messages where created_at > now() - interval '7 days'),
    'sightings', (select count(*) from public.sightings),
    'care_open', (select count(*) from public.care_requests where status in ('open','matched')),
    'adopt_open', (select count(*) from public.adoption_listings where status in ('open','matched')),
    'adopted', (select count(*) from public.adoption_listings where status = 'adopted'),
    'ratings', (select count(*) from public.vet_ratings),
    'reports_open', (select count(*) from public.flags) + (select count(*) from public.item_reports),
    'held', (select count(*) from public.cases where held_for is not null and status <> 'hidden')
          + (select count(*) from public.care_requests where held_for is not null and status <> 'hidden')
          + (select count(*) from public.care_offers where held_for is not null and status <> 'hidden')
          + (select count(*) from public.adoption_listings where held_for is not null and status <> 'hidden')
          + (select count(*) from public.adoption_applications where held_for is not null and status <> 'hidden')
          + (select count(*) from public.vet_ratings where held_for is not null),
    'places_pending', (select count(*) from public.vet_places where status = 'pending'),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('day', d::date,
        'signups', (select count(*) from auth.users where created_at::date = d::date),
        'signins', (select count(*) from auth.users where last_sign_in_at::date = d::date),
        'posts', (select count(*) from public.cases where created_at::date = d::date),
        'messages', (select count(*) from public.messages where created_at::date = d::date)
                  + (select count(*) from public.pair_messages where created_at::date = d::date)) order by d), '[]'::jsonb)
      from generate_series(current_date - 29, current_date, interval '1 day') d)
  ) into r;
  return r;
end $$;

-- Every account, newest first, with what it has done (counts only).
create or replace function public.admin_users() returns table (
  user_id uuid, email text, provider text, signed_up timestamptz, last_sign_in timestamptz,
  accepted_at timestamptz, privacy_version text, is_adult boolean, is_admin boolean, blocked boolean,
  posts bigint, posts_open bigint, messages_sent bigint, messages_received bigint, sightings bigint,
  reports_made bigint, reports_against bigint, care bigint, offers bigint, listings bigint, applications bigint, ratings bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_allowed: administrators only'; end if;
  return query
  select u.id, u.email::text, coalesce(u.raw_app_meta_data->>'provider', 'email'), u.created_at, u.last_sign_in_at,
    p.accepted_at, p.privacy_version, coalesce(p.is_adult, false), coalesce(p.is_admin, false), coalesce(p.blocked, false),
    (select count(*) from public.cases c where c.owner_id = u.id),
    (select count(*) from public.cases c where c.owner_id = u.id and c.status = 'open'),
    (select count(*) from public.messages m where m.from_id = u.id) + (select count(*) from public.pair_messages m where m.from_id = u.id),
    (select count(*) from public.messages m where m.to_id = u.id) + (select count(*) from public.pair_messages m where m.to_id = u.id),
    (select count(*) from public.sightings s where s.reporter_id = u.id),
    (select count(*) from public.flags f where f.reporter_id = u.id) + (select count(*) from public.item_reports i where i.reporter_id = u.id),
    (select count(*) from public.flags f join public.cases c on c.id = f.case_id where c.owner_id = u.id),
    (select count(*) from public.care_requests x where x.owner_id = u.id),
    (select count(*) from public.care_offers x where x.helper_id = u.id),
    (select count(*) from public.adoption_listings x where x.owner_id = u.id),
    (select count(*) from public.adoption_applications x where x.applicant_id = u.id),
    (select count(*) from public.vet_ratings x where x.user_id = u.id)
  from auth.users u left join public.profiles p on p.user_id = u.id
  order by u.created_at desc
  limit 2000;
end $$;

-- What happened, newest first: for one account (p_user) or for everyone (null). Message text is never included.
create or replace function public.admin_activity(p_user uuid default null, max_rows integer default 200) returns table (
  at timestamptz, user_id uuid, email text, kind text, detail text, ref text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_allowed: administrators only'; end if;
  return query
  select a.at, a.uid, u.email::text, a.kind, a.detail, a.ref from (
    select x.created_at at, x.id uid, 'signup'::text kind, coalesce(x.raw_app_meta_data->>'provider', 'email') detail, null::text ref from auth.users x
    union all select x.last_sign_in_at, x.id, 'signin', null, null from auth.users x where x.last_sign_in_at is not null
    union all select c.created_at, c.owner_id, 'post_' || c.kind, c.species || ' · ' || c.city || coalesce(' · ' || c.district, '') || ' · ' || c.status
      || coalesce(' · held: ' || c.held_for, ''), c.id::text from public.cases c
    union all select m.created_at, m.from_id, 'message', 'to ' || left(m.to_id::text, 8), m.case_id::text from public.messages m
    union all select m.created_at, m.from_id, 'chat', 'to ' || left(m.to_id::text, 8), coalesce(m.care_id, m.adoption_id)::text from public.pair_messages m
    union all select s.created_at, s.reporter_id, 'sighting', s.area, s.case_id::text from public.sightings s
    union all select f.created_at, f.reporter_id, 'report', left(f.reason, 120), f.case_id::text from public.flags f
    union all select i.created_at, i.reporter_id, 'report_' || i.item_kind, left(i.reason, 120), i.item_id from public.item_reports i
    union all select r.created_at, r.owner_id, 'care_request', r.species || ' · ' || r.city || ' · ' || r.district || ' · ' || r.status, r.id::text from public.care_requests r
    union all select o.created_at, o.helper_id, 'care_offer', o.status, o.request_id::text from public.care_offers o
    union all select l.created_at, l.owner_id, 'adoption_listing', l.species || ' · ' || l.city || ' · ' || l.status, l.id::text from public.adoption_listings l
    union all select ap.created_at, ap.applicant_id, 'adoption_application', ap.status, ap.listing_id::text from public.adoption_applications ap
    union all select v.updated_at, v.user_id, 'rating', v.stars || '★' || coalesce(' · held: ' || v.held_for, ''), v.place_id from public.vet_ratings v
    union all select v.created_at, v.suggested_by, 'place_suggested', v.name || ' · ' || v.status, v.id::text from public.vet_places v where v.suggested_by is not null
    union all select g.at, g.user_id, 'privacy_' || g.action, g.detail, null from public.privacy_log g
  ) a left join auth.users u on u.id = a.uid
  where (p_user is null or a.uid = p_user) and a.at is not null
  order by a.at desc
  limit least(greatest(coalesce(max_rows, 200), 1), 1000);
end $$;

revoke execute on function public.admin_overview(), public.admin_users(), public.admin_activity(uuid, integer) from public, anon;
grant execute on function public.admin_overview(), public.admin_users(), public.admin_activity(uuid, integer) to authenticated;
