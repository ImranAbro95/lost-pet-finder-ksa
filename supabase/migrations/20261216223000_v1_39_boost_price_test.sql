-- 29. v1.39 (backlog B007, owner-approved): "Boost (coming soon)" price test. No DROP; safe to re-run.
--     Switched OFF until lpf_settings 'boost_test' is 'test' (private testing) or 'live' (after the public launch). Off means:
--     the site shows nothing and these functions store nothing. Nothing is sold and no payment data exists.
--     boost_marks: per post, that its button was tapped / its questions answered (so each counts once). Only the post's owner
--       can read it; deleted with the post and the account.
--     boost_taps: tap totals by month, city and kind of post. boost_answers: the 4 prices with month, country and kind only:
--       no account, post, city or exact time. Nobody can read these two through the site.
create table if not exists public.boost_marks (
  case_id uuid primary key references public.cases(id) on delete cascade,
  tapped boolean not null default true,
  answered boolean not null default false
);
create table if not exists public.boost_taps (
  month date not null, city text not null, kind text not null check (kind in ('lost','found')),
  is_test boolean not null, taps integer not null default 0,
  primary key (month, city, kind, is_test)
);
create table if not exists public.boost_answers (
  id uuid primary key default gen_random_uuid(),
  month date not null, country text not null check (country in ('sa','ae','pk')), kind text not null check (kind in ('lost','found')),
  is_test boolean not null,
  too_cheap integer not null, bargain integer not null, expensive integer not null, too_expensive integer not null,
  check (0 <= too_cheap and too_cheap <= bargain and bargain <= expensive and expensive <= too_expensive and too_expensive <= 100000)
);
alter table public.boost_marks enable row level security;
alter table public.boost_taps enable row level security;
alter table public.boost_answers enable row level security;
revoke all on public.boost_marks, public.boost_taps, public.boost_answers from anon, authenticated;
grant select on public.boost_marks to authenticated;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'boost_marks' and policyname = 'boost marks: own posts only') then
    create policy "boost marks: own posts only" on public.boost_marks for select to authenticated
      using (exists (select 1 from public.cases c where c.id = boost_marks.case_id and c.owner_id = auth.uid())); end if;
end $$;

-- 'test', 'live' or null (off).
create or replace function public.boost_mode() returns text language sql stable security definer set search_path = public as $$
  select value from public.lpf_settings where key = 'boost_test' and value in ('test','live') $$;
-- What the owner's own open post shows: null = nothing (test off, not the owner, or post not open).
create or replace function public.boost_state(p_case uuid) returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object('tapped', coalesce(m.tapped, false), 'answered', coalesce(m.answered, false))
  from public.cases c left join public.boost_marks m on m.case_id = c.id
  where c.id = p_case and c.owner_id = auth.uid() and c.status = 'open' and c.held_for is null and public.boost_mode() is not null $$;
-- One tap per post, however often it is called (posts are limited to 5 a day, so a loop cannot fill anything).
create or replace function public.boost_tap(p_case uuid) returns void language plpgsql security definer set search_path = public as $$
declare c public.cases; n integer;
begin
  select * into c from public.cases where id = p_case;
  if public.boost_state(p_case) is null or not public.can_post() then raise exception 'not_allowed: boost'; end if;
  insert into public.boost_marks (case_id) values (p_case) on conflict (case_id) do nothing;
  get diagnostics n = row_count;
  if n = 1 then
    insert into public.boost_taps (month, city, kind, is_test, taps) values (date_trunc('month', now())::date, c.city, c.kind, public.boost_mode() = 'test', 1)
      on conflict (month, city, kind, is_test) do update set taps = boost_taps.taps + 1;
  end if;
end $$;
-- One set of answers per post, only after the tap. The stored row says nothing about who answered.
create or replace function public.boost_answer(p_case uuid, p_country text, p_prices integer[]) returns void language plpgsql security definer set search_path = public as $$
declare k text;
begin
  if public.boost_state(p_case) is null or not public.can_post() then raise exception 'not_allowed: boost'; end if;
  if coalesce(array_length(p_prices, 1), 0) <> 4 then raise exception 'bad_prices'; end if;
  update public.boost_marks set answered = true where case_id = p_case and not answered;
  if not found then raise exception 'not_allowed: boost'; end if;
  select kind into k from public.cases where id = p_case;
  insert into public.boost_answers (month, country, kind, is_test, too_cheap, bargain, expensive, too_expensive)
    values (date_trunc('month', now())::date, p_country, k, public.boost_mode() = 'test', p_prices[1], p_prices[2], p_prices[3], p_prices[4]);
end $$;
revoke execute on function public.boost_mode(), public.boost_state(uuid), public.boost_tap(uuid), public.boost_answer(uuid, text, integer[]) from public, anon, authenticated;
grant execute on function public.boost_state(uuid), public.boost_tap(uuid), public.boost_answer(uuid, text, integer[]) to authenticated;
