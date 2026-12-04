-- v1.21: Internal functions can no longer be called directly through the API. Same as supabase/schema.sql section 20.
-- Found by the 2026-12-04 health check (Supabase security advisor, lints 0028/0029). No DROP; safe to re-run.
-- a) Trigger functions run only as triggers. Firing a trigger does not need EXECUTE, so taking it away changes nothing for
--    the site; it only stops anyone from calling them as /rest/v1/rpc/... endpoints.
revoke execute on function public.guard_case(), public.guard_case_owner_edit(), public.guard_case_photos(), public.guard_flag(),
  public.guard_message(), public.stamp_created_at(), public.clear_whatsapp_when_closed(), public.queue_photo_removal(),
  public.log_moderation(), public.guard_sighting() from public, anon, authenticated;
-- b) Account actions need a signed-in person (they already refuse visitors); visitors no longer reach them at all.
revoke execute on function public.accept_privacy(text, boolean), public.log_privacy(text, text), public.delete_my_account() from public, anon;
grant execute on function public.accept_privacy(text, boolean), public.log_privacy(text, text), public.delete_my_account() to authenticated;
-- Kept callable on purpose: is_admin(), can_post(), care_owner(), care_helper(), adopt_owner(), adopt_adopter(), adopt_applied()
-- (the row rules call them for every visitor), has_phone / screen_text / screen_more (pure checks), match_photos (photo search).
