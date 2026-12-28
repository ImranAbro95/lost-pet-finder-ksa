-- v1.41 (2026-12-27): match marks only on your own posts, with limits per post and per person (B20261217043920).
alter policy "marks: own only" on public.marks using (owner_id = auth.uid())
  with check (owner_id = auth.uid() and public.can_post()
    and exists (select 1 from public.cases c where c.id = marks.case_id and c.owner_id = auth.uid()));
create or replace function public.guard_mark() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or exists (select 1 from public.marks m where m.owner_id = new.owner_id and m.case_id = new.case_id and m.other_id = new.other_id) then
    return new; -- service jobs, and changing an existing mark, are always fine
  end if;
  if (select count(*) from public.marks m where m.owner_id = new.owner_id and m.case_id = new.case_id) >= 200
     or (select count(*) from public.marks m where m.owner_id = new.owner_id) >= 2000 then
    raise exception 'rate_limit: marks' using hint = 'Up to 200 match marks per post.';
  end if;
  return new;
end $$;
revoke execute on function public.guard_mark() from public, anon, authenticated;
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.marks'::regclass and tgname = 'marks_guard') then
    create trigger marks_guard before insert on public.marks for each row execute function public.guard_mark(); end if;
end $$;
