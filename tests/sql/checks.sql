-- Behaviour checks for section 12 (B20261124142946). Each check prints "CHECK PASS <name>" or "CHECK FAIL <name>".
\set QUIET on
set client_min_messages = notice;
-- people: A poster, B visitor, C stranger, M moderator, X blocked
insert into auth.users values
 ('aaaaaaaa-0000-0000-0000-000000000001','a@example.test'),('bbbbbbbb-0000-0000-0000-000000000002','b@example.test'),
 ('cccccccc-0000-0000-0000-000000000003','c@example.test'),('dddddddd-0000-0000-0000-000000000004','m@example.test'),
 ('eeeeeeee-0000-0000-0000-000000000005','x@example.test');
insert into public.profiles (user_id, privacy_version, accepted_at, is_adult, is_admin, blocked) values
 ('aaaaaaaa-0000-0000-0000-000000000001','2026-11-25',now(),true,false,false),
 ('bbbbbbbb-0000-0000-0000-000000000002','2026-11-25',now(),true,false,false),
 ('cccccccc-0000-0000-0000-000000000003','2026-11-25',now(),true,false,false),
 ('dddddddd-0000-0000-0000-000000000004','2026-11-25',now(),true,true,false),
 ('eeeeeeee-0000-0000-0000-000000000005','2026-11-25',now(),true,false,true);

create or replace function public.t_ok(name text, q text) returns void language plpgsql as $$
begin execute q; raise notice 'CHECK PASS %', name;
exception when others then raise notice 'CHECK FAIL % (%)', name, sqlerrm; end $$;
create or replace function public.t_no(name text, q text, pat text) returns void language plpgsql as $$
begin execute q; raise notice 'CHECK FAIL % (was allowed)', name;
exception when others then
  if sqlerrm ~* pat then raise notice 'CHECK PASS %', name; else raise notice 'CHECK FAIL % (wrong error: %)', name, sqlerrm; end if; end $$;
create or replace function public.t_true(name text, q text) returns void language plpgsql as $$
declare r boolean; begin execute q into r;
if r then raise notice 'CHECK PASS %', name; else raise notice 'CHECK FAIL % (false)', name; end if;
exception when others then raise notice 'CHECK FAIL % (%)', name, sqlerrm; end $$;
grant execute on function public.t_ok(text,text), public.t_no(text,text,text), public.t_true(text,text) to authenticated;

-- ===== as A (poster)
set role authenticated; select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
select t_ok('normal post with own-bucket photo', $q$insert into public.cases (id,kind,species,colors,city,event_date,photos) values
  ('11111111-0000-0000-0000-000000000001','lost','cat','white','riyadh',current_date,
   array['https://bpgplywscvfwfqdhwgfk.supabase.co/storage/v1/object/public/pet-photos/aaaaaaaa-0000-0000-0000-000000000001/p1.jpg'])$q$);
select t_no('outside photo URL refused', $q$insert into public.cases (kind,species,colors,city,event_date,photos) values
  ('lost','cat','white','riyadh',current_date, array['https://evil.example/track.gif'])$q$, 'bad_photo_url');
select t_no('photo in someone else''s folder refused', $q$insert into public.cases (kind,species,colors,city,event_date,photos) values
  ('lost','cat','white','riyadh',current_date, array['https://bpgplywscvfwfqdhwgfk.supabase.co/storage/v1/object/public/pet-photos/bbbbbbbb-0000-0000-0000-000000000002/p.jpg'])$q$, 'bad_photo_url');
select t_no('outside photo URL refused on edit', $q$update public.cases set photos = array['https://evil.example/x.gif'] where id='11111111-0000-0000-0000-000000000001'$q$, 'bad_photo_url');
select t_ok('owner edits text', $q$update public.cases set description='Very shy, answers to Milo' where id='11111111-0000-0000-0000-000000000001'$q$);
select t_ok('owner closes and reopens own post', $q$update public.cases set status='closed' where id='11111111-0000-0000-0000-000000000001'; update public.cases set status='open' where id='11111111-0000-0000-0000-000000000001'$q$);
select t_no('owner cannot hide (only moderators)', $q$update public.cases set status='hidden' where id='11111111-0000-0000-0000-000000000001'$q$, 'only moderators');
select t_no('owner cannot backdate a post by edit', $q$update public.cases set created_at = now() - interval '200 days' where id='11111111-0000-0000-0000-000000000001'$q$, 'fixed fields');
select t_no('owner cannot hand the post to someone else', $q$update public.cases set owner_id='bbbbbbbb-0000-0000-0000-000000000002' where id='11111111-0000-0000-0000-000000000001'$q$, 'fixed fields|row-level security');
select t_ok('future-dated post accepted', $q$insert into public.cases (id,kind,species,colors,city,event_date,created_at) values
  ('11111111-0000-0000-0000-000000000002','found','dog','brown','riyadh',current_date,'2030-01-01')$q$);
select t_true('future-dated post stored as now', $q$select created_at < now() + interval '1 minute' from public.cases where id='11111111-0000-0000-0000-000000000002'$q$);
select t_ok('3 more posts (5 today)', $q$insert into public.cases (kind,species,colors,city,event_date,created_at) select 'lost','cat','grey','riyadh',current_date, now() - interval '2 days' from generate_series(1,3)$q$);
select t_no('6th post in a day refused even when backdated', $q$insert into public.cases (kind,species,colors,city,event_date,created_at) values ('lost','cat','grey','riyadh',current_date, now() - interval '2 days')$q$, 'rate_limit');
select t_ok('known fingerprint model saved', $q$insert into public.photo_vectors (case_id,kind,species,photo_index,crop,model,v) values ('11111111-0000-0000-0000-000000000001','lost','cat',0,'full','Xenova/dinov2-small', array[0.1,0.2,0.3]::real[])$q$);
select t_no('junk fingerprint model refused', $q$insert into public.photo_vectors (case_id,kind,species,photo_index,crop,model,v) values ('11111111-0000-0000-0000-000000000001','lost','cat',1,'full','junk-model', array[0.1]::real[])$q$, 'photo_vectors_model_known');
select t_no('oversized fingerprint refused', $q$insert into public.photo_vectors (case_id,kind,species,photo_index,crop,model,v) values ('11111111-0000-0000-0000-000000000001','lost','cat',2,'full','basic-colour-v1', (select array_agg(0.1::real) from generate_series(1,5000)))$q$, 'photo_vectors_dims');
select t_ok('normal photo upload to own folder', $q$insert into storage.objects (bucket_id,name) values ('pet-photos','aaaaaaaa-0000-0000-0000-000000000001/p2.jpg')$q$);

-- ===== as B (visitor)
select set_config('request.jwt.claim.sub','bbbbbbbb-0000-0000-0000-000000000002',false);
select t_ok('visitor writes to post owner', $q$insert into public.messages (id,case_id,to_id,body) values ('22222222-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','I think I saw your cat')$q$);
select t_no('message to an unrelated user refused', $q$insert into public.messages (case_id,to_id,body) values ('11111111-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000003','hello')$q$, 'row-level security');
select t_ok('39 more messages (40 today)', $q$insert into public.messages (case_id,to_id,body,created_at) select '11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','again', now() - interval '2 days' from generate_series(1,39)$q$);
select t_no('41st message in a day refused even when backdated', $q$insert into public.messages (case_id,to_id,body,created_at) values ('11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','again', now() - interval '2 days')$q$, 'rate_limit');
select t_ok('10 reports (10 today)', $q$insert into public.flags (case_id,reason,created_at) select '11111111-0000-0000-0000-000000000002','test', now() - interval '2 days' from generate_series(1,10)$q$);
select t_no('11th report in a day refused even when backdated', $q$insert into public.flags (case_id,reason,created_at) values ('11111111-0000-0000-0000-000000000002','test', now() - interval '2 days')$q$, 'rate_limit');
select t_no('upload into someone else''s folder refused', $q$insert into storage.objects (bucket_id,name) values ('pet-photos','aaaaaaaa-0000-0000-0000-000000000001/b.jpg')$q$, 'row-level security');

-- ===== as A again: replies and reports
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
select t_ok('owner replies to the visitor', $q$insert into public.messages (case_id,to_id,body) values ('11111111-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000002','Thank you! Where?')$q$);
select t_no('owner cannot message a stranger about own post', $q$insert into public.messages (case_id,to_id,body) values ('11111111-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000003','hi')$q$, 'row-level security');
select t_ok('v1.6 report of a received message still works', $q$insert into public.flags (case_id,reason,message_id) values ('11111111-0000-0000-0000-000000000001','asks for money','22222222-0000-0000-0000-000000000001')$q$);
select t_true('visitor and owner both see the conversation', $q$select count(*) >= 2 from public.messages where case_id='11111111-0000-0000-0000-000000000001' and (from_id = auth.uid() or to_id = auth.uid())$q$);

-- ===== as M (moderator): hide, then the owner cannot un-hide
select set_config('request.jwt.claim.sub','dddddddd-0000-0000-0000-000000000004',false);
select t_ok('moderator hides a post', $q$update public.cases set status='hidden' where id='11111111-0000-0000-0000-000000000001'$q$);
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
select t_no('owner cannot un-hide a moderated post', $q$update public.cases set status='open' where id='11111111-0000-0000-0000-000000000001'$q$, 'hidden by moderator');
select set_config('request.jwt.claim.sub','cccccccc-0000-0000-0000-000000000003',false);
select t_no('message about a hidden post refused', $q$insert into public.messages (case_id,to_id,body) values ('11111111-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','hi')$q$, 'row-level security');
select set_config('request.jwt.claim.sub','dddddddd-0000-0000-0000-000000000004',false);
select t_ok('moderator un-hides a post', $q$update public.cases set status='open' where id='11111111-0000-0000-0000-000000000001'$q$);

-- ===== as X (blocked)
select set_config('request.jwt.claim.sub','eeeeeeee-0000-0000-0000-000000000005',false);
select t_no('upload by a blocked user refused', $q$insert into storage.objects (bucket_id,name) values ('pet-photos','eeeeeeee-0000-0000-0000-000000000005/x.jpg')$q$, 'row-level security');

-- ===== service job (no signed-in user), like the daily retention run
reset role; select set_config('request.jwt.claim.sub','',false);
select t_ok('retention-style service update and dated insert', $q$update public.cases set created_at = now() - interval '130 days' where id='11111111-0000-0000-0000-000000000002'; update public.cases set status = 'closed' where status = 'open' and created_at < now() - interval '120 days'$q$);
select t_true('service insert keeps its own created_at', $q$select (select created_at from public.cases where id='11111111-0000-0000-0000-000000000002') < now() - interval '100 days'$q$);

-- ===== v1.11 consent withdrawal (B20261125211823): closed/reunited posts keep no WhatsApp number; "Remove my WhatsApp number"
grant execute on function public.t_no(text,text,text) to anon;
set role authenticated; select set_config('request.jwt.claim.sub','cccccccc-0000-0000-0000-000000000003',false);
select t_ok('two posts with a WhatsApp number and its consent', $q$insert into public.cases (id,kind,species,colors,city,event_date,public_whatsapp) values
  ('33333333-0000-0000-0000-000000000001','lost','dog','black','jeddah',current_date,'0551234567'),
  ('33333333-0000-0000-0000-000000000002','lost','cat','white','jeddah',current_date,'0551234567');
  insert into public.consents (user_id,purpose,version) values (auth.uid(),'public_whatsapp','post'),(auth.uid(),'public_post','post')$q$);
select t_ok('owner marks a post reunited', $q$update public.cases set status='reunited' where id='33333333-0000-0000-0000-000000000001'$q$);
select t_true('reunited post keeps no WhatsApp number', $q$select public_whatsapp is null from public.cases where id='33333333-0000-0000-0000-000000000001'$q$);
select t_ok('owner reopens it', $q$update public.cases set status='open' where id='33333333-0000-0000-0000-000000000001'$q$);
select t_true('reopening does not bring the number back', $q$select public_whatsapp is null from public.cases where id='33333333-0000-0000-0000-000000000001'$q$);
select t_ok('owner closes it with a number in the same edit', $q$update public.cases set status='closed', public_whatsapp='0551234567' where id='33333333-0000-0000-0000-000000000001'$q$);
select t_true('closed post keeps no WhatsApp number even if one is sent', $q$select public_whatsapp is null from public.cases where id='33333333-0000-0000-0000-000000000001'$q$);
select t_true('open post still shows its WhatsApp number', $q$select public_whatsapp = '0551234567' from public.cases where id='33333333-0000-0000-0000-000000000002'$q$);
select set_config('request.jwt.claim.sub','bbbbbbbb-0000-0000-0000-000000000002',false);
select t_ok('someone else presses "Remove my WhatsApp number"', $q$select public.withdraw_whatsapp()$q$);
select set_config('request.jwt.claim.sub','cccccccc-0000-0000-0000-000000000003',false);
select t_true('another person''s withdrawal does not touch my posts or consents', $q$select (select public_whatsapp from public.cases where id='33333333-0000-0000-0000-000000000002') = '0551234567'
  and (select bool_and(withdrawn_at is null) from public.consents where user_id = auth.uid())$q$);
select t_ok('owner presses "Remove my WhatsApp number"', $q$select public.withdraw_whatsapp()$q$);
select t_true('number removed from all my posts', $q$select count(*) = 0 from public.cases where owner_id = auth.uid() and public_whatsapp is not null$q$);
select t_true('my WhatsApp consent is marked withdrawn, other consents untouched', $q$select (select count(*) = 1 and bool_and(withdrawn_at is not null) from public.consents where user_id = auth.uid() and purpose = 'public_whatsapp')
  and (select bool_and(withdrawn_at is null) from public.consents where user_id = auth.uid() and purpose <> 'public_whatsapp')$q$);
select t_ok('trying to un-withdraw a consent directly', $q$update public.consents set withdrawn_at = null where user_id = auth.uid()$q$);
select t_true('consents cannot be edited directly (withdrawal stays recorded)', $q$select bool_and(withdrawn_at is not null) from public.consents where user_id = auth.uid() and purpose = 'public_whatsapp'$q$);
select t_ok('adding the number again later still works', $q$update public.cases set public_whatsapp='0551234567' where id='33333333-0000-0000-0000-000000000002'; insert into public.consents (user_id,purpose,version) values (auth.uid(),'public_whatsapp','post')$q$);
reset role; set role anon; select set_config('request.jwt.claim.sub','',false);
select t_no('signed-out visitor cannot call withdraw_whatsapp', $q$select public.withdraw_whatsapp()$q$, 'permission denied|not signed in');
reset role;
select t_ok('daily retention closes an old open post with a number', $q$update public.cases set created_at = now() - interval '130 days' where id='33333333-0000-0000-0000-000000000002'; update public.cases set status = 'closed' where status = 'open' and created_at < now() - interval '120 days'$q$);
select t_true('post closed by the retention job keeps no WhatsApp number', $q$select status = 'closed' and public_whatsapp is null from public.cases where id='33333333-0000-0000-0000-000000000002'$q$);
select t_true('privacy log records each withdrawal', $q$select count(*) >= 2 from public.privacy_log where action = 'withdraw' and detail = 'public_whatsapp'$q$);

-- ===== v1.13 (B20261125211700): fingerprints follow their post's visibility
reset role;
insert into public.photo_vectors (case_id,kind,species,photo_index,crop,model,v)
  select id,kind,species,0,'full','basic-colour-v1','{0.1,0.2,0.3}' from public.cases where id in ('11111111-0000-0000-0000-000000000001','11111111-0000-0000-0000-000000000002') on conflict do nothing;
update public.cases set status = 'hidden' where id = '11111111-0000-0000-0000-000000000001';
update public.cases set status = 'open' where id = '11111111-0000-0000-0000-000000000002';
set role anon; select set_config('request.jwt.claim.sub','',false);
select t_true('visitor reads fingerprints of a visible post', $q$select count(*) = 1 from public.photo_vectors where case_id='11111111-0000-0000-0000-000000000002'$q$);
select t_true('visitor cannot read fingerprints of a hidden post', $q$select count(*) = 0 from public.photo_vectors where case_id='11111111-0000-0000-0000-000000000001'$q$);
reset role; set role authenticated; select set_config('request.jwt.claim.sub','cccccccc-0000-0000-0000-000000000003',false);
select t_true('signed-in stranger cannot read fingerprints of a hidden post', $q$select count(*) = 0 from public.photo_vectors where case_id='11111111-0000-0000-0000-000000000001'$q$);
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
select t_true('owner still reads fingerprints of own hidden post', $q$select count(*) >= 1 from public.photo_vectors where case_id='11111111-0000-0000-0000-000000000001'$q$);
select set_config('request.jwt.claim.sub','dddddddd-0000-0000-0000-000000000004',false);
select t_true('moderator reads fingerprints of a hidden post', $q$select count(*) >= 1 from public.photo_vectors where case_id='11111111-0000-0000-0000-000000000001'$q$);
reset role;
select t_true('only one read rule on fingerprints (no leftover "anyone can read")', $q$select count(*) = 1 and bool_and(policyname = 'vectors: read when the post is visible') from pg_policies where schemaname='public' and tablename='photo_vectors' and cmd = 'SELECT'$q$);
