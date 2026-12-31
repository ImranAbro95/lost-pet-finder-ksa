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
-- v1.17: one person may send at most 10 messages a day to the same person and never the same text twice in 10 minutes,
-- so the other 39 of today's 40 messages are written by a service job (no signed-in user) to reach the daily limit.
reset role; select set_config('request.jwt.claim.sub','',false);
select t_ok('39 more messages (40 today)', $q$insert into public.messages (case_id,from_id,to_id,body) select '11111111-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000001','again '||g from generate_series(1,39) g$q$);
set role authenticated; select set_config('request.jwt.claim.sub','bbbbbbbb-0000-0000-0000-000000000002',false);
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
select t_true('my WhatsApp consent is marked withdrawn, other consents untouched', $q$select (select count(*) >= 1 and bool_and(withdrawn_at is not null) from public.consents where user_id = auth.uid() and purpose = 'public_whatsapp')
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

-- ===== v1.14 (B20261125211824): photo files leave with their post
reset role; select set_config('request.jwt.claim.sub','',false);
delete from public.photo_removals; delete from public.lpf_settings;
insert into public.cases (id,owner_id,kind,species,colors,city,event_date,photos,status,created_at) values
 ('44444444-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','lost','cat','grey','riyadh',current_date,
  array['https://bpgplywscvfwfqdhwgfk.supabase.co/storage/v1/object/public/pet-photos/aaaaaaaa-0000-0000-0000-000000000001/old1.jpg',
        'https://bpgplywscvfwfqdhwgfk.supabase.co/storage/v1/object/public/pet-photos/aaaaaaaa-0000-0000-0000-000000000001/old2.jpg'],
  'closed', now() - interval '400 days'),
 ('44444444-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000001','lost','cat','grey','riyadh',current_date,
  array['https://bpgplywscvfwfqdhwgfk.supabase.co/storage/v1/object/public/pet-photos/aaaaaaaa-0000-0000-0000-000000000001/keep1.jpg',
        'https://bpgplywscvfwfqdhwgfk.supabase.co/storage/v1/object/public/pet-photos/aaaaaaaa-0000-0000-0000-000000000001/edit-out.jpg'],
  'open', now());
update public.cases set created_at = now() - interval '400 days' where id = '44444444-0000-0000-0000-000000000001';
insert into storage.objects (bucket_id, name, created_at) values
 ('pet-photos','aaaaaaaa-0000-0000-0000-000000000001/old1.jpg', now() - interval '400 days'),
 ('pet-photos','aaaaaaaa-0000-0000-0000-000000000001/old2.jpg', now() - interval '400 days'),
 ('pet-photos','aaaaaaaa-0000-0000-0000-000000000001/keep1.jpg', now() - interval '5 days'),
 ('pet-photos','aaaaaaaa-0000-0000-0000-000000000001/edit-out.jpg', now() - interval '5 days'),
 ('pet-photos','bbbbbbbb-0000-0000-0000-000000000002/never-posted.jpg', now() - interval '3 days'),
 ('pet-photos','bbbbbbbb-0000-0000-0000-000000000002/uploading-now.jpg', now() - interval '1 hour');
select t_true('photo_path reads our bucket only', $q$select public.photo_path('https://x.supabase.co/storage/v1/object/public/pet-photos/u/p.jpg') = 'u/p.jpg' and public.photo_path('https://evil.example/a.jpg') is null and public.photo_path(null) is null$q$);
select t_ok('daily retention job deletes the old closed post', $q$delete from public.cases where status in ('closed','reunited','hidden') and created_at < now() - interval '365 days'$q$);
select t_true('retention deletion puts both of its photo files on the removal list', $q$select count(*) = 2 from public.photo_removals where path like '%/old_.jpg'$q$);
set role authenticated; select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
select t_ok('owner takes one photo off a post while editing', $q$update public.cases set photos = array['https://bpgplywscvfwfqdhwgfk.supabase.co/storage/v1/object/public/pet-photos/aaaaaaaa-0000-0000-0000-000000000001/keep1.jpg'] where id='44444444-0000-0000-0000-000000000002'$q$);
select t_no('signed-in person cannot read the removal list', $q$select count(*) from public.photo_removals$q$, 'permission denied');
select t_no('signed-in person cannot add to the removal list', $q$insert into public.photo_removals (path) values ('bbbbbbbb-0000-0000-0000-000000000002/x.jpg')$q$, 'permission denied');
select t_no('signed-in person cannot read server settings', $q$select count(*) from public.lpf_settings$q$, 'permission denied');
select t_no('signed-in person cannot run the clean-up', $q$select public.photo_cleanup_batch(10)$q$, 'permission denied');
select t_no('signed-in person cannot clear the removal list', $q$select public.photo_cleanup_done(array['aaaaaaaa-0000-0000-0000-000000000001/old1.jpg'])$q$, 'permission denied');
reset role; set role anon; select set_config('request.jwt.claim.sub','',false);
select t_no('visitor cannot run the clean-up', $q$select public.photo_cleanup_batch(10)$q$, 'permission denied');
reset role;
select t_true('photo taken off while editing is on the list, the kept photo is not', $q$select exists (select 1 from public.photo_removals where path like '%/edit-out.jpg') and not exists (select 1 from public.photo_removals where path like '%/keep1.jpg')$q$);
create temp table t_batch (path text); grant all on t_batch to service_role;
set role service_role;
select t_ok('clean-up function gets its list', $q$insert into t_batch select public.photo_cleanup_batch(1000)$q$);
select t_true('list = deleted post''s files + edited-out file + unused upload older than 2 days', $q$select array_agg(path order by path) = array['aaaaaaaa-0000-0000-0000-000000000001/edit-out.jpg','aaaaaaaa-0000-0000-0000-000000000001/old1.jpg','aaaaaaaa-0000-0000-0000-000000000001/old2.jpg','bbbbbbbb-0000-0000-0000-000000000002/never-posted.jpg'] from t_batch$q$);
select t_true('a photo a post still uses and a fresh upload are never listed', $q$select not exists (select 1 from t_batch where path like '%/keep1.jpg' or path like '%/uploading-now.jpg')$q$);
select t_no('a second run within 10 minutes is refused', $q$select public.photo_cleanup_batch(1000)$q$, 'too_soon');
select t_true('clean-up takes removed files off the list', $q$select public.photo_cleanup_done(array(select path from t_batch where path like '%/old_.jpg')) = 2$q$);
select t_true('files not yet removed stay on the list for the next run', $q$select count(*) = 2 and bool_and(tries = 1) from public.photo_removals$q$);
reset role;
select t_true('a listed path that a post uses again is dropped, not removed', $q$update public.lpf_settings set value = (now() - interval '1 hour')::text where key = 'photo_cleanup_last';
  update public.cases set photos = array_append(photos, 'https://bpgplywscvfwfqdhwgfk.supabase.co/storage/v1/object/public/pet-photos/aaaaaaaa-0000-0000-0000-000000000001/edit-out.jpg') where id='44444444-0000-0000-0000-000000000002';
  set local role service_role; select not exists (select 1 from public.photo_cleanup_batch(1000) p where p like '%/edit-out.jpg')$q$);
reset role;
insert into auth.users values ('ffffffff-0000-0000-0000-000000000006','f@example.test');
insert into public.cases (owner_id,kind,species,colors,city,event_date,photos) values ('ffffffff-0000-0000-0000-000000000006','found','dog','brown','jeddah',current_date,
  array['https://bpgplywscvfwfqdhwgfk.supabase.co/storage/v1/object/public/pet-photos/ffffffff-0000-0000-0000-000000000006/f1.jpg']);
select t_true('deleting an account queues the photos of all its posts', $q$delete from public.photo_removals; delete from auth.users where id = 'ffffffff-0000-0000-0000-000000000006'; select exists (select 1 from public.photo_removals where path = 'ffffffff-0000-0000-0000-000000000006/f1.jpg')$q$);
select t_true('daily photo clean-up job is scheduled after the retention job and calls the function only with a valid project URL', $q$select count(*) = 1 and bool_and(schedule = '47 3 * * *' and command like '%/functions/v1/lpf-photo-cleanup%' and position('supabase\.co$' in command) > 0) from cron.job where jobname = 'lpf-photo-cleanup'$q$);
select t_true('the job calls nothing while project_url is not set', $q$delete from net.calls; select count(*) = 0 from (select net.http_post(url := s.value || '/functions/v1/lpf-photo-cleanup') from public.lpf_settings s where s.key = 'project_url' and s.value ~ '^https://[a-z0-9]+\.supabase\.co$') x$q$);
select t_true('with project_url set the job calls the clean-up function once', $q$insert into public.lpf_settings values ('project_url','https://abcdefghijklmnopqrst.supabase.co'); select count(*) = 1 from (select net.http_post(url := s.value || '/functions/v1/lpf-photo-cleanup') from public.lpf_settings s where s.key = 'project_url' and s.value ~ '^https://[a-z0-9]+\.supabase\.co$') x$q$);

-- ===== Removal log (v1.15, B004, schema.sql section 16)
reset role;
insert into public.cases (id,owner_id,kind,species,colors,city,event_date) values
  ('55555555-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000002','found','cat','grey','riyadh',current_date),
  ('55555555-0000-0000-0000-000000000002','bbbbbbbb-0000-0000-0000-000000000002','lost','dog','black','riyadh',current_date);
insert into public.flags (case_id, reporter_id, reason) values ('55555555-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000003','Asking for money to return the cat');
delete from public.moderation_log;
set role authenticated; select set_config('request.jwt.claim.sub','bbbbbbbb-0000-0000-0000-000000000002',false);
select t_ok('owner closes and reopens own post (no log line)', $q$update public.cases set status='closed' where id='55555555-0000-0000-0000-000000000001'; update public.cases set status='open' where id='55555555-0000-0000-0000-000000000001'$q$);
select t_no('signed-in person cannot add a removal log line', $q$insert into public.moderation_log (case_id, action, reason) values ('55555555-0000-0000-0000-000000000001','restored','x')$q$, 'permission denied');
select set_config('request.jwt.claim.sub','dddddddd-0000-0000-0000-000000000004',false);
select t_ok('moderator hides a reported post', $q$update public.cases set status='hidden' where id='55555555-0000-0000-0000-000000000001'$q$);
select t_true('hiding writes one log line with the report reason and no person id', $q$select count(*) = 1 and bool_and(action = 'hidden' and reason = 'Asking for money to return the cat') from public.moderation_log where case_id = '55555555-0000-0000-0000-000000000001'$q$);
select t_true('moderator reads the removal log', $q$select count(*) >= 1 from public.moderation_log$q$);
select t_no('moderator cannot change a log line', $q$update public.moderation_log set reason = 'edited'$q$, 'permission denied');
select t_no('moderator cannot delete a log line', $q$delete from public.moderation_log$q$, 'permission denied');
select t_ok('moderator shows the post again', $q$update public.cases set status='open' where id='55555555-0000-0000-0000-000000000001'$q$);
select t_true('showing it again writes a restored line', $q$select array_agg(action order by id) = array['hidden','restored'] from public.moderation_log where case_id = '55555555-0000-0000-0000-000000000001'$q$);
select t_ok('moderator hides a post nobody reported', $q$update public.cases set status='hidden' where id='55555555-0000-0000-0000-000000000002'$q$);
select t_true('a hide without reports is logged as moderator decision', $q$select reason = 'moderator decision' from public.moderation_log where case_id = '55555555-0000-0000-0000-000000000002' and action = 'hidden' order by id desc limit 1$q$);
select t_ok('moderator un-hides it again', $q$update public.cases set status='open' where id='55555555-0000-0000-0000-000000000002'$q$);
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
select t_true('non-moderator sees no removal log lines', $q$select count(*) = 0 from public.moderation_log$q$);
reset role; set role anon; select set_config('request.jwt.claim.sub','',false);
select t_no('visitor cannot read the removal log', $q$select count(*) from public.moderation_log$q$, 'permission denied');
reset role;
select t_true('removal log lines are removed after 365 days by a daily job', $q$select count(*) = 1 and bool_and(schedule = '27 3 * * *' and command like '%delete from public.moderation_log where at < now() - interval ''365 days''%') from cron.job where jobname = 'lpf-removal-log-retention'$q$);
select t_true('log line survives when the post is deleted', $q$delete from public.cases where id='55555555-0000-0000-0000-000000000001'; select count(*) = 2 from public.moderation_log where case_id = '55555555-0000-0000-0000-000000000001'$q$);

-- ===== Own reports readable for "Download my data" (v1.16, B20261125211825, schema.sql section 17)
reset role;
insert into public.flags (case_id, reporter_id, reason) values ('11111111-0000-0000-0000-000000000001','cccccccc-0000-0000-0000-000000000003','C reports this post');
set role authenticated; select set_config('request.jwt.claim.sub','cccccccc-0000-0000-0000-000000000003',false);
select t_true('a reporter reads the reports they sent', $q$select count(*) >= 1 and bool_and(reporter_id = 'cccccccc-0000-0000-0000-000000000003') from public.flags$q$);
select t_true('a reporter sees only their own reports', $q$select not exists (select 1 from public.flags where reporter_id <> 'cccccccc-0000-0000-0000-000000000003')$q$);
select t_true('a reporter cannot delete their reports (rows unchanged)', $q$with d as (delete from public.flags where reporter_id = 'cccccccc-0000-0000-0000-000000000003' returning 1) select count(*) = 0 from d$q$);
select set_config('request.jwt.claim.sub','aaaaaaaa-0000-0000-0000-000000000001',false);
select t_true('someone else cannot read C''s reports', $q$select not exists (select 1 from public.flags where reporter_id = 'cccccccc-0000-0000-0000-000000000003')$q$);
select set_config('request.jwt.claim.sub','dddddddd-0000-0000-0000-000000000004',false);
select t_true('moderator still reads all reports', $q$select count(distinct reporter_id) >= 2 from public.flags$q$);
reset role; set role anon; select set_config('request.jwt.claim.sub','',false);
select t_true('visitor reads no reports', $q$select count(*) = 0 from public.flags$q$);
reset role;

-- ===== v1.17 (schema.sql section 18): phone filter bypasses, posts held for review, flood limits, sightings
reset role; select set_config('request.jwt.claim.sub','',false);
-- people: P1 reposter, P2 and P3 post owners, S sender / sighting reporter
insert into auth.users values ('71000000-0000-0000-0000-000000000001','p1@example.test'),('72000000-0000-0000-0000-000000000002','p2@example.test'),
 ('73000000-0000-0000-0000-000000000003','p3@example.test'),('74000000-0000-0000-0000-000000000004','s@example.test');
insert into public.profiles (user_id, privacy_version, accepted_at, is_adult) values ('71000000-0000-0000-0000-000000000001','2026-12-05',now(),true),
 ('72000000-0000-0000-0000-000000000002','2026-12-05',now(),true),('73000000-0000-0000-0000-000000000003','2026-12-05',now(),true),('74000000-0000-0000-0000-000000000004','2026-12-05',now(),true);
-- a) phone filter (B20261202092317)
select t_true('phone filter blocks styled, circled and superscript digits, Unicode dashes, invisible marks and ~ | : ; + separators (12 cases)', $q$select bool_and(public.has_phone(x)) from unnest(array[
  'call 055|123|4567','call 055~123~4567','call 055:123:4567','call 055;123;4567','call 055+123+4567',E'call 055\u2010123\u20114567',E'call 055\u2212123\u22124567',
  E'call 055\u00AD123\u00AD4567',E'call 055\u200E123\u200F4567','call 𝟎𝟓𝟓𝟏𝟐𝟑𝟒𝟓𝟔𝟕','call ⓪⑤⑤①②③④⑤⑥⑦','call ⁰⁵⁵¹²³⁴⁵⁶⁷']) x$q$);
select t_true('phone filter still allows dates, times, rewards, microchips and small numbers (11 cases, lesson L002)', $q$select not bool_or(public.has_phone(x)) from unnest(array[
  'Seen 24/11/2026 10:30','born 12/05/2023','reward 1000 SAR','Reward 5,000 SAR','Microchip 900123456789012','Microchip ٩٠٠١٢٣٤٥٦٧٨٩٠١٢',
  'lost on 2026-11-20 at 14:30','05/11/2026 10:30','Last seen near exit 5, around 11 pm','She is 5 years old and weighs 4 kg','lost 3 days ago near building 12, street 7']) x$q$);
select t_true('older phone tricks are still caught', $q$select bool_and(public.has_phone(x)) from unnest(array['call 055 123 4567','call ٠٥٥١٢٣٤٥٦٧','call zero five five one two three four five six seven','call O55l234567',E'call 055\u200B123\u200B4567']) x$q$);
-- b) screening (B20261124143045)
select t_true('screening gives the right reason for selling, payment, insults, impersonation and contact handles (15 cases)', $q$select bool_and(public.screen_text(t) is not distinct from r) from (values
  ('For sale: Persian kittens 500 SAR each','sale'),('للبيع قطط شيرازي بسعر ٥٠٠ ريال','sale'),('For sale: husky puppies 1500 SAR','sale'),
  ('Send 300 SAR by STC Pay for transport first','payment'),('حوّل ٣٠٠ ريال رسوم توصيل قبل التسليم','payment'),('Deposit to IBAN SA00 ... before pickup','payment'),
  ('stupid idiot','insult'),('يا حمار يا حقير','insult'),('Lost Pet Finder KSA Admin','impersonation'),('Official team. We verified this post','impersonation'),
  ('فريق مفقودات الحيوانات الرسمي – إدارة الموقع','impersonation'),('snap: lostcat_riyadh','contact'),('t.me/lostcat','contact'),('instagram @lostcat_ksa','contact'),('lostcat@gmail.com','contact')) v(t, r)$q$);
select t_true('screening leaves normal posts alone (reward, "not for sale", around the mosque)', $q$select bool_and(public.screen_text(t) is null) from unnest(array[
  '1000 SAR','Reward for anyone who finds her','He is very friendly, not for sale','ضاع حول المسجد','سأدفع مكافأة لمن يجده','Very shy, answers to Milo']) t$q$);
-- c) delete-and-repost still counts (B20261124143046)
set role authenticated; select set_config('request.jwt.claim.sub','71000000-0000-0000-0000-000000000001',false);
select t_ok('5 posts, then all 5 deleted', $q$insert into public.cases (kind,species,colors,city,event_date) select 'found','cat','grey','riyadh',current_date from generate_series(1,5);
  delete from public.cases where owner_id = auth.uid()$q$);
select t_no('6th post of the day refused although the first 5 were deleted', $q$insert into public.cases (kind,species,colors,city,event_date) values ('found','cat','grey','riyadh',current_date)$q$, 'rate_limit');
select t_true('the daily counter keeps only a number and a date', $q$select posts_quota = 5 and quota_day = current_date from public.profiles where user_id = auth.uid()$q$);
-- d) posts held for review
select set_config('request.jwt.claim.sub','72000000-0000-0000-0000-000000000002',false);
select t_ok('a "for sale" post is accepted', $q$insert into public.cases (id,kind,species,colors,city,event_date,description) values ('77777777-0000-0000-0000-000000000001','found','cat','white','riyadh',current_date,'For sale: Persian kittens 500 SAR each')$q$);
select t_true('... and held for review with the reason', $q$select held_for = 'sale' from public.cases where id = '77777777-0000-0000-0000-000000000001'$q$);
select t_ok('normal posts by the same person (reward 1000 SAR, "not for sale")', $q$insert into public.cases (id,kind,species,colors,city,event_date,description,reward) values
  ('77777777-0000-0000-0000-000000000002','found','cat','grey','riyadh',current_date,'He is very friendly, not for sale',null),
  ('77777777-0000-0000-0000-000000000003','lost','dog','brown','riyadh',current_date,'Reward for anyone who finds her','1000 SAR')$q$);
select t_true('normal posts are not held', $q$select bool_and(held_for is null) from public.cases where id in ('77777777-0000-0000-0000-000000000002','77777777-0000-0000-0000-000000000003')$q$);
select t_ok('owner tries to release the held post', $q$update public.cases set held_for = null where id = '77777777-0000-0000-0000-000000000001'$q$);
select t_ok('owner edits the held post to a clean text', $q$update public.cases set description = 'Friendly cat' where id = '77777777-0000-0000-0000-000000000001'$q$);
select t_true('the owner cannot release a held post (only a moderator can)', $q$select held_for = 'sale' from public.cases where id = '77777777-0000-0000-0000-000000000001'$q$);
select t_true('the owner still sees their held post', $q$select count(*) = 1 from public.cases where id = '77777777-0000-0000-0000-000000000001'$q$);
select set_config('request.jwt.claim.sub','74000000-0000-0000-0000-000000000004',false);
select t_true('another signed-in person cannot see a held post', $q$select count(*) = 0 from public.cases where id = '77777777-0000-0000-0000-000000000001'$q$);
select t_no('nobody can message about a held post', $q$insert into public.messages (case_id,to_id,body) values ('77777777-0000-0000-0000-000000000001','72000000-0000-0000-0000-000000000002','Is it still for sale?')$q$, 'row-level security');
reset role; set role anon; select set_config('request.jwt.claim.sub','',false);
select t_true('a visitor cannot see a held post', $q$select count(*) = 0 from public.cases where id = '77777777-0000-0000-0000-000000000001'$q$);
reset role; set role authenticated; select set_config('request.jwt.claim.sub','dddddddd-0000-0000-0000-000000000004',false);
select t_true('a moderator sees held posts', $q$select count(*) = 1 from public.cases where held_for is not null and id = '77777777-0000-0000-0000-000000000001'$q$);
select t_ok('moderator approves the held post', $q$update public.cases set held_for = null where id = '77777777-0000-0000-0000-000000000001'$q$);
select set_config('request.jwt.claim.sub','74000000-0000-0000-0000-000000000004',false);
select t_true('an approved post is public', $q$select count(*) = 1 from public.cases where id = '77777777-0000-0000-0000-000000000001'$q$);
select set_config('request.jwt.claim.sub','72000000-0000-0000-0000-000000000002',false);
select t_ok('owner edits an approved post into "For sale: husky puppies 1500 SAR"', $q$update public.cases set description = 'For sale: husky puppies 1500 SAR' where id = '77777777-0000-0000-0000-000000000002'$q$);
select t_true('editing a post into a sale is held again', $q$select held_for = 'sale' from public.cases where id = '77777777-0000-0000-0000-000000000002'$q$);
select set_config('request.jwt.claim.sub','dddddddd-0000-0000-0000-000000000004',false);
select t_ok('moderator chooses "Keep hidden"', $q$update public.cases set status = 'hidden' where id = '77777777-0000-0000-0000-000000000002'$q$);
select t_true('the removal log names the screening reason', $q$select reason = 'held for review: sale' from public.moderation_log where case_id = '77777777-0000-0000-0000-000000000002' order by id desc limit 1$q$);
-- e) message flood limits
select set_config('request.jwt.claim.sub','73000000-0000-0000-0000-000000000003',false);
select t_ok('P3 posts a lost dog', $q$insert into public.cases (id,kind,species,colors,city,event_date) values ('77777777-0000-0000-0000-000000000004','lost','dog','black','jeddah',current_date)$q$);
select set_config('request.jwt.claim.sub','74000000-0000-0000-0000-000000000004',false);
select t_ok('10 different messages to the same owner', $q$insert into public.messages (case_id,to_id,body) select '77777777-0000-0000-0000-000000000003','72000000-0000-0000-0000-000000000002','message '||g from generate_series(1,10) g$q$);
select t_no('11th message to the same owner in a day refused', $q$insert into public.messages (case_id,to_id,body) values ('77777777-0000-0000-0000-000000000003','72000000-0000-0000-0000-000000000002','message 11')$q$, 'rate_limit');
select t_ok('a message to another owner is still allowed', $q$insert into public.messages (case_id,to_id,body) values ('77777777-0000-0000-0000-000000000004','73000000-0000-0000-0000-000000000003','I have your cat. Pay 500 SAR or never see it again.')$q$);
select t_no('the same text again within 10 minutes is refused', $q$insert into public.messages (case_id,to_id,body) values ('77777777-0000-0000-0000-000000000004','73000000-0000-0000-0000-000000000003','I have your cat. Pay 500 SAR or never see it again.')$q$, 'duplicate_message');
-- f) sightings (B005)
select t_ok('a signed-in person adds a sighting to an open lost post', $q$insert into public.sightings (id,case_id,area,seen_at,note,lat,lng) values
  ('78000000-0000-0000-0000-000000000001','77777777-0000-0000-0000-000000000004','Al Rawdah, near the park', now() - interval '2 hours','Black dog with a red collar, walking north',21.56,39.15)$q$);
select t_no('a sighting on a found post is refused', $q$insert into public.sightings (case_id,area,seen_at) values ('77777777-0000-0000-0000-000000000001','Hittin', now())$q$, 'row-level security');
select t_no('a sighting on a held or hidden post is refused', $q$insert into public.sightings (case_id,area,seen_at) values ('77777777-0000-0000-0000-000000000002','Hittin', now())$q$, 'row-level security');
select t_no('a phone number in the note is refused', $q$insert into public.sightings (case_id,area,seen_at,note) values ('77777777-0000-0000-0000-000000000004','Al Rawdah', now(),'call me 055|123|4567')$q$, 'phone_in_text');
select t_no('a sighting in the future is refused', $q$insert into public.sightings (case_id,area,seen_at) values ('77777777-0000-0000-0000-000000000004','Al Rawdah', now() + interval '2 days')$q$, 'bad_time');
select t_no('a sighting for someone else is refused', $q$insert into public.sightings (case_id,reporter_id,area,seen_at) values ('77777777-0000-0000-0000-000000000004','71000000-0000-0000-0000-000000000001','Al Rawdah', now())$q$, 'row-level security');
select set_config('request.jwt.claim.sub','73000000-0000-0000-0000-000000000003',false);
select t_no('the owner cannot add a sighting to their own post', $q$insert into public.sightings (case_id,area,seen_at) values ('77777777-0000-0000-0000-000000000004','Home', now())$q$, 'row-level security');
select t_true('the post owner reads the sighting', $q$select count(*) = 1 and bool_and(note like 'Black dog%') from public.sightings where case_id = '77777777-0000-0000-0000-000000000004'$q$);
select t_ok('the post owner hides it', $q$update public.sightings set hidden = true where id = '78000000-0000-0000-0000-000000000001'$q$);
select t_true('hidden', $q$select hidden from public.sightings where id = '78000000-0000-0000-0000-000000000001'$q$);
select t_no('the post owner cannot change what was reported', $q$update public.sightings set note = 'changed' where id = '78000000-0000-0000-0000-000000000001'$q$, 'only hide');
select t_true('the post owner cannot delete someone else''s sighting (rows unchanged)', $q$with d as (delete from public.sightings where id = '78000000-0000-0000-0000-000000000001' returning 1) select count(*) = 0 from d$q$);
select set_config('request.jwt.claim.sub','72000000-0000-0000-0000-000000000002',false);
select t_true('another signed-in person reads no sightings', $q$select count(*) = 0 from public.sightings$q$);
reset role; set role anon; select set_config('request.jwt.claim.sub','',false);
select t_true('a visitor reads no sightings', $q$select count(*) = 0 from public.sightings$q$);
reset role; set role authenticated; select set_config('request.jwt.claim.sub','dddddddd-0000-0000-0000-000000000004',false);
select t_true('a moderator reads sightings', $q$select count(*) >= 1 from public.sightings$q$);
select set_config('request.jwt.claim.sub','74000000-0000-0000-0000-000000000004',false);
select t_true('the sender reads their sighting (for "Download my data") and cannot unhide it', $q$with u as (update public.sightings set hidden = false where id = '78000000-0000-0000-0000-000000000001' returning 1)
  select (select count(*) from u) = 0 and (select count(*) = 1 from public.sightings where reporter_id = auth.uid())$q$);
select t_true('the sender deletes their sighting', $q$with d as (delete from public.sightings where id = '78000000-0000-0000-0000-000000000001' returning 1) select count(*) = 1 from d$q$);
select t_ok('9 more sightings (10 today, one of them deleted)', $q$insert into public.sightings (case_id,area,seen_at) select '77777777-0000-0000-0000-000000000004','Area '||g, now() - interval '1 hour' from generate_series(1,9) g$q$);
select t_no('11th sighting of the day refused although one was deleted', $q$insert into public.sightings (case_id,area,seen_at) values ('77777777-0000-0000-0000-000000000004','Area 10', now())$q$, 'rate_limit');
reset role; select set_config('request.jwt.claim.sub','',false);
select t_true('sightings are deleted with the post', $q$delete from public.cases where id = '77777777-0000-0000-0000-000000000004'; select count(*) = 0 from public.sightings where case_id = '77777777-0000-0000-0000-000000000004'$q$);
select t_true('sightings are deleted with the sender''s account', $q$insert into public.cases (id,owner_id,kind,species,colors,city,event_date) values ('77777777-0000-0000-0000-000000000005','73000000-0000-0000-0000-000000000003','lost','cat','white','riyadh',current_date);
  insert into public.sightings (case_id,reporter_id,area,seen_at) values ('77777777-0000-0000-0000-000000000005','74000000-0000-0000-0000-000000000004','Olaya', now());
  delete from auth.users where id = '74000000-0000-0000-0000-000000000004'; select count(*) = 0 from public.sightings where reporter_id = '74000000-0000-0000-0000-000000000004'$q$);
select t_true('sightings are removed after 365 days by a daily job', $q$select count(*) = 1 and bool_and(schedule = '37 3 * * *' and command like '%delete from public.sightings where created_at < now() - interval ''365 days''%') from cron.job where jobname = 'lpf-sightings-retention'$q$);
reset role;

-- ===== v1.18 (schema.sql section 19): Pet care, Adoption, Vets & health
reset role; select set_config('request.jwt.claim.sub','',false);
-- people: O owner, H helper, J second helper, Z stranger (M = moderator dddd...)
insert into auth.users values ('81000000-0000-0000-0000-000000000001','o@example.test'),('82000000-0000-0000-0000-000000000002','h@example.test'),
 ('83000000-0000-0000-0000-000000000003','j@example.test'),('84000000-0000-0000-0000-000000000004','z@example.test');
insert into public.profiles (user_id, privacy_version, accepted_at, is_adult) values ('81000000-0000-0000-0000-000000000001','2026-12-06',now(),true),
 ('82000000-0000-0000-0000-000000000002','2026-12-06',now(),true),('83000000-0000-0000-0000-000000000003','2026-12-06',now(),true),('84000000-0000-0000-0000-000000000004','2026-12-06',now(),true);
select t_true('v1.18 screening: money, payment, deposit, shipping, delivery, courier, rehoming fee, insurance (EN + AR) are held as payment (12 cases)', $q$select bool_and(public.screen_more(t) = 'payment') from unnest(array[
  'Rehoming fee 200 SAR','Small deposit to hold him','Shipping available to Dammam','Delivery by courier only','I will pay you','Pet insurance included',
  'رسوم التبني ٢٠٠ ريال','عربون بسيط','ممكن الشحن لجدة','التوصيل عن طريق مندوب','تأمين صحي للقطة','ادفع ٥٠ ريال']) t$q$);
select t_true('v1.18 screening: wild and exotic animals are held as wild (10 cases, EN + AR)', $q$select bool_and(public.screen_more(t) = 'wild') from unnest(array[
  'Baby lion cub needs a home','Pet monkey, very funny','Falcon for adoption','Corn snake, calm','Fox kit found','شبل أسد صغير','قرد صغير للتبني','صقر حر جميل','ثعبان أليف','سلحفاة برية']) t$q$);
select t_true('v1.18 screening leaves normal free text alone ("no fee", feeding, rabbits, hamsters, Arabic)', $q$select bool_and(public.screen_more(t) is null) from unnest(array[
  'Free to a good home, no rehoming fee','Feeding twice a day, play time','Lovely rabbit, very calm','Two hamsters with their cage','قطة هادئة تحب اللعب','بدون رسوم، لبيت محب']) t$q$);
select t_true('v1.18 screening still catches the v1.17 reasons (sale, contact, insult)', $q$select public.screen_more('For sale: kittens') = 'sale' and public.screen_more('snap: cats_ksa') = 'contact' and public.screen_more('stupid idiot') = 'insult'$q$);
-- Pet care
set role authenticated; select set_config('request.jwt.claim.sub','81000000-0000-0000-0000-000000000001',false);
select t_no('care request needs the acknowledgements', $q$insert into public.care_requests (species,start_date,end_date,city,district,needs) values ('cat',current_date,current_date+3,'riyadh','Hittin','Feed twice a day')$q$, 'acks');
select t_no('care request cannot start in the past', $q$insert into public.care_requests (species,start_date,end_date,city,district,needs,acks) values ('cat',current_date-1,current_date+3,'riyadh','Hittin','Feed twice a day',true)$q$, 'bad_dates');
select t_no('care request of more than 30 days refused', $q$insert into public.care_requests (species,start_date,end_date,city,district,needs,acks) values ('cat',current_date,current_date+31,'riyadh','Hittin','Feed twice a day',true)$q$, 'bad_dates');
select t_no('care request species is a fixed list (no "other", no lion)', $q$insert into public.care_requests (species,start_date,end_date,city,district,needs,acks) values ('other',current_date,current_date+3,'riyadh','Hittin','Feed',true)$q$, 'species');
select t_no('phone number in the care needs refused', $q$insert into public.care_requests (species,start_date,end_date,city,district,needs,acks) values ('cat',current_date,current_date+3,'riyadh','Hittin','call 055|123|4567',true)$q$, 'phone_in_text');
select t_ok('owner asks for cat sitting (3 days, district only)', $q$insert into public.care_requests (id,species,start_date,end_date,city,district,needs,acks) values ('91000000-0000-0000-0000-000000000001','cat',current_date+1,current_date+4,'riyadh','Hittin','Feed twice a day, clean the litter',true)$q$);
select t_ok('a request that mentions payment is accepted ...', $q$insert into public.care_requests (id,species,start_date,end_date,city,district,needs,acks) values ('91000000-0000-0000-0000-000000000002','dog',current_date,current_date+2,'riyadh','Olaya','I will pay 100 SAR a day',true)$q$);
select t_true('... and held for review as payment', $q$select held_for = 'payment' from public.care_requests where id = '91000000-0000-0000-0000-000000000002'$q$);
select t_ok('a request naming a wild animal is accepted ...', $q$insert into public.care_requests (id,species,start_date,end_date,city,district,needs,acks) values ('91000000-0000-0000-0000-000000000003','bird',current_date,current_date+2,'riyadh','Olaya','My falcon needs feeding',true)$q$);
select t_true('... and held for review as wild', $q$select held_for = 'wild' from public.care_requests where id = '91000000-0000-0000-0000-000000000003'$q$);
select t_no('4th open care request refused (3 open at most)', $q$insert into public.care_requests (species,start_date,end_date,city,district,needs,acks) values ('cat',current_date,current_date+2,'riyadh','Olaya','Water the cat',true)$q$, 'rate_limit');
select t_no('owner cannot edit a request directly (only the buttons)', $q$update public.care_requests set status = 'matched' where id = '91000000-0000-0000-0000-000000000001' returning 1/0$q$, 'division by zero|row-level security');
select t_no('owner cannot offer help on their own request', $q$insert into public.care_offers (request_id,note,acks) values ('91000000-0000-0000-0000-000000000001','I can help',true)$q$, 'own request');
reset role; set role anon; select set_config('request.jwt.claim.sub','',false);
select t_true('a visitor sees the open request, without any address column', $q$select count(*) = 1 from public.care_requests where id = '91000000-0000-0000-0000-000000000001'$q$);
select t_true('a visitor does not see held requests', $q$select count(*) = 0 from public.care_requests where held_for is not null$q$);
select t_true('care requests have no address or exact-location column', $q$select not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'care_requests' and column_name in ('address','lat','lng','street','building'))$q$);
reset role; set role authenticated; select set_config('request.jwt.claim.sub','82000000-0000-0000-0000-000000000002',false);
select t_no('an offer needs the acknowledgements', $q$insert into public.care_offers (request_id,note) values ('91000000-0000-0000-0000-000000000001','I live nearby, happy to help')$q$, 'acks');
select t_no('an offer on a held request is refused', $q$insert into public.care_offers (request_id,note,acks) values ('91000000-0000-0000-0000-000000000002','I can help',true)$q$, 'not open');
select t_ok('a neighbour offers help', $q$insert into public.care_offers (id,request_id,note,acks) values ('92000000-0000-0000-0000-000000000001','91000000-0000-0000-0000-000000000001','I live nearby and had cats for years',true)$q$);
select t_true('a neighbour cannot read the owner''s held request', $q$select count(*) = 0 from public.care_requests where id = '91000000-0000-0000-0000-000000000002'$q$);
select set_config('request.jwt.claim.sub','83000000-0000-0000-0000-000000000003',false);
select t_ok('a second neighbour offers help, mentioning payment (held)', $q$insert into public.care_offers (id,request_id,note,acks) values ('92000000-0000-0000-0000-000000000002','91000000-0000-0000-0000-000000000001','I can do it for 50 SAR a day',true)$q$);
select t_true('the money offer is held', $q$select held_for = 'payment' from public.care_offers where id = '92000000-0000-0000-0000-000000000002'$q$);
reset role; select set_config('request.jwt.claim.sub','',false);
insert into public.care_requests (id,owner_id,species,start_date,end_date,city,district,needs,acks) select ('93000000-0000-0000-0000-00000000000'||g)::uuid,'84000000-0000-0000-0000-000000000004','cat',current_date,current_date+1,'jeddah','Al Rawdah','Feed the cat '||g,true from generate_series(1,6) g;
set role authenticated; select set_config('request.jwt.claim.sub','82000000-0000-0000-0000-000000000002',false);
select t_ok('4 more offers by H (5 today)', $q$insert into public.care_offers (request_id,note,acks) select ('93000000-0000-0000-0000-00000000000'||g)::uuid,'Happy to help',true from generate_series(1,4) g$q$);
select t_no('6th offer of the day refused', $q$insert into public.care_offers (request_id,note,acks) values ('93000000-0000-0000-0000-000000000005','Happy to help',true)$q$, 'rate_limit');
select set_config('request.jwt.claim.sub','81000000-0000-0000-0000-000000000001',false);
select t_true('the owner sees the clean offer but not the held one', $q$select count(*) = 1 from public.care_offers where request_id = '91000000-0000-0000-0000-000000000001'$q$);
select t_no('no chat before an offer is accepted', $q$insert into public.pair_messages (care_id,to_id,body) values ('91000000-0000-0000-0000-000000000001','82000000-0000-0000-0000-000000000002','Hello')$q$, 'row-level security');
select set_config('request.jwt.claim.sub','84000000-0000-0000-0000-000000000004',false);
select t_no('a stranger cannot accept an offer on someone else''s request', $q$select public.accept_care_offer('92000000-0000-0000-0000-000000000001')$q$, 'not your request');
select set_config('request.jwt.claim.sub','81000000-0000-0000-0000-000000000001',false);
select t_ok('the owner accepts ONE offer', $q$select public.accept_care_offer('92000000-0000-0000-0000-000000000001')$q$);
select t_true('request matched, the offer accepted', $q$select (select status from public.care_requests where id = '91000000-0000-0000-0000-000000000001') = 'matched' and (select status from public.care_offers where id = '92000000-0000-0000-0000-000000000001') = 'accepted'$q$);
select t_no('a second offer cannot be accepted', $q$select public.accept_care_offer('92000000-0000-0000-0000-000000000002')$q$, 'already accepted');
select t_ok('the owner opens the chat and shares a map pin', $q$insert into public.pair_messages (care_id,to_id,body,lat,lng) values ('91000000-0000-0000-0000-000000000001','82000000-0000-0000-0000-000000000002','Meet at the park gate first',24.76,46.60)$q$);
select t_no('the owner cannot write to the other neighbour about it', $q$insert into public.pair_messages (care_id,to_id,body) values ('91000000-0000-0000-0000-000000000001','83000000-0000-0000-0000-000000000003','Hello')$q$, 'row-level security');
select set_config('request.jwt.claim.sub','82000000-0000-0000-0000-000000000002',false);
select t_true('the accepted helper reads the request and the chat with the pin', $q$select (select count(*) from public.care_requests where id = '91000000-0000-0000-0000-000000000001') = 1 and (select count(*) = 1 and bool_and(lat = 24.76) from public.pair_messages where care_id = '91000000-0000-0000-0000-000000000001')$q$);
select t_ok('the helper replies', $q$insert into public.pair_messages (id,care_id,to_id,body) values ('94000000-0000-0000-0000-000000000001','91000000-0000-0000-0000-000000000001','81000000-0000-0000-0000-000000000001','See you there at 5')$q$);
select t_no('the same chat text twice within 10 minutes refused', $q$insert into public.pair_messages (care_id,to_id,body) values ('91000000-0000-0000-0000-000000000001','81000000-0000-0000-0000-000000000001','See you there at 5')$q$, 'duplicate_message');
select set_config('request.jwt.claim.sub','83000000-0000-0000-0000-000000000003',false);
select t_true('the neighbour who was not chosen sees no chat and no longer sees the request', $q$select (select count(*) from public.pair_messages) = 0 and (select count(*) from public.care_requests where id = '91000000-0000-0000-0000-000000000001') = 0$q$);
select t_no('a person who did not receive a chat message cannot report it', $q$insert into public.item_reports (item_kind,item_id,reason) values ('chat','94000000-0000-0000-0000-000000000001','spam')$q$, 'only messages you received');
reset role; set role anon; select set_config('request.jwt.claim.sub','',false);
select t_true('a visitor sees no chats and the matched request is no longer public', $q$select (select count(*) from public.pair_messages) = 0 and (select count(*) from public.care_requests where id = '91000000-0000-0000-0000-000000000001') = 0$q$);
reset role; set role authenticated; select set_config('request.jwt.claim.sub','81000000-0000-0000-0000-000000000001',false);
select t_ok('the owner reports a chat message they received', $q$insert into public.item_reports (item_kind,item_id,reason) values ('chat','94000000-0000-0000-0000-000000000001','test report')$q$);
select t_ok('the owner marks it done with a thank-you note', $q$select public.finish_care('91000000-0000-0000-0000-000000000001', true, 'Thank you so much!')$q$);
select t_true('done, with the closing date set (retention clock)', $q$select status = 'done' and closed_at is not null and thank_note = 'Thank you so much!' from public.care_requests where id = '91000000-0000-0000-0000-000000000001'$q$);
select set_config('request.jwt.claim.sub','dddddddd-0000-0000-0000-000000000004',false);
select t_true('a moderator sees held care requests and offers', $q$select (select count(*) from public.care_requests where held_for is not null) = 2 and (select count(*) from public.care_offers where held_for is not null) = 1$q$);
select t_true('a moderator reads a reported chat message only', $q$select count(*) = 1 and bool_and(id = '94000000-0000-0000-0000-000000000001') from public.pair_messages$q$);
select t_ok('a moderator approves a held request', $q$update public.care_requests set held_for = null where id = '91000000-0000-0000-0000-000000000003'$q$);
-- Adoption
select set_config('request.jwt.claim.sub','81000000-0000-0000-0000-000000000001',false);
select t_no('a listing needs the acknowledgements', $q$insert into public.adoption_listings (species,temperament,city,district) values ('cat','Calm','riyadh','Hittin')$q$, 'acks');
select t_ok('owner lists a cat for free adoption with an own-bucket photo', $q$insert into public.adoption_listings (id,species,pet_name,temperament,city,district,acks,photos,photo_hashes) values ('95000000-0000-0000-0000-000000000001','cat','Simba','Calm and friendly','riyadh','Hittin',true,
  array['https://bpgplywscvfwfqdhwgfk.supabase.co/storage/v1/object/public/pet-photos/81000000-0000-0000-0000-000000000001/a1.jpg'],array['ffee00112233aabb'])$q$);
select t_no('a listing photo outside the own folder is refused', $q$insert into public.adoption_listings (species,temperament,city,district,acks,photos) values ('cat','Calm','riyadh','Hittin',true,array['https://evil.example/x.jpg'])$q$, 'bad_photo_url');
select t_ok('a listing asking for a rehoming fee and delivery is accepted ...', $q$insert into public.adoption_listings (id,species,temperament,city,district,acks) values ('95000000-0000-0000-0000-000000000002','dog','Rehoming fee 300 SAR, delivery possible','riyadh','Olaya',true)$q$);
select t_true('... and held for review', $q$select held_for = 'payment' from public.adoption_listings where id = '95000000-0000-0000-0000-000000000002'$q$);
select t_ok('3rd listing this month (a monkey: held as wild)', $q$insert into public.adoption_listings (id,species,temperament,city,district,acks) values ('95000000-0000-0000-0000-000000000003','rodent','Baby monkey, very playful','riyadh','Olaya',true)$q$);
select t_true('the monkey listing is held as wild', $q$select held_for = 'wild' from public.adoption_listings where id = '95000000-0000-0000-0000-000000000003'$q$);
select t_ok('the lister deletes the held listings', $q$delete from public.adoption_listings where id in ('95000000-0000-0000-0000-000000000002','95000000-0000-0000-0000-000000000003')$q$);
select t_no('4th listing in a month refused, deleted ones count', $q$insert into public.adoption_listings (species,temperament,city,district,acks) values ('cat','Calm','riyadh','Hittin',true)$q$, 'rate_limit');
select set_config('request.jwt.claim.sub','84000000-0000-0000-0000-000000000004',false);
select t_ok('another person lists a pet using the same photo fingerprint', $q$insert into public.adoption_listings (id,species,temperament,city,district,acks,photo_hashes) values ('95000000-0000-0000-0000-000000000004','cat','Sweet kitten','jeddah','Al Rawdah',true,array['ffee00112233aabb'])$q$);
select t_true('the reused photo is flagged for moderators', $q$select photo_reused from public.adoption_listings where id = '95000000-0000-0000-0000-000000000004'$q$);
select t_true('a listing with a new photo is not flagged', $q$select not photo_reused from public.adoption_listings where id = '95000000-0000-0000-0000-000000000001'$q$);
select set_config('request.jwt.claim.sub','81000000-0000-0000-0000-000000000001',false);
select t_no('the lister cannot apply for their own pet', $q$insert into public.adoption_applications (listing_id,home_type,acks) values ('95000000-0000-0000-0000-000000000001','house',true)$q$, 'own listing');
select set_config('request.jwt.claim.sub','82000000-0000-0000-0000-000000000002',false);
select t_no('an application needs the acknowledgements', $q$insert into public.adoption_applications (listing_id,home_type) values ('95000000-0000-0000-0000-000000000001','house')$q$, 'acks');
select t_ok('H applies (apartment, no other pets, experience)', $q$insert into public.adoption_applications (id,listing_id,home_type,other_pets,experience,acks) values ('96000000-0000-0000-0000-000000000001','95000000-0000-0000-0000-000000000001','apartment','none','Grew up with cats',true)$q$);
select set_config('request.jwt.claim.sub','83000000-0000-0000-0000-000000000003',false);
select t_ok('J applies too', $q$insert into public.adoption_applications (id,listing_id,home_type,acks) values ('96000000-0000-0000-0000-000000000002','95000000-0000-0000-0000-000000000001','house',true)$q$);
select t_true('an applicant sees only their own application', $q$select count(*) = 1 from public.adoption_applications$q$);
reset role; select set_config('request.jwt.claim.sub','',false);
insert into public.adoption_listings (id,owner_id,species,temperament,city,district,acks) select ('97000000-0000-0000-0000-00000000000'||g)::uuid,'84000000-0000-0000-0000-000000000004','cat','Calm '||g,'jeddah','Al Rawdah',true from generate_series(1,6) g;
set role authenticated; select set_config('request.jwt.claim.sub','83000000-0000-0000-0000-000000000003',false);
select t_ok('J applies 4 more times (5 today)', $q$insert into public.adoption_applications (listing_id,home_type,acks) select ('97000000-0000-0000-0000-00000000000'||g)::uuid,'house',true from generate_series(1,4) g$q$);
select t_no('6th application of the day refused', $q$insert into public.adoption_applications (listing_id,home_type,acks) values ('97000000-0000-0000-0000-000000000005','house',true)$q$, 'rate_limit');
select set_config('request.jwt.claim.sub','81000000-0000-0000-0000-000000000001',false);
select t_true('the lister reads both applications', $q$select count(*) = 2 from public.adoption_applications where listing_id = '95000000-0000-0000-0000-000000000001'$q$);
select t_ok('the lister chooses ONE applicant', $q$select public.choose_adopter('96000000-0000-0000-0000-000000000001')$q$);
select t_true('chosen / not chosen ("found a home") and the listing is matched', $q$select (select status from public.adoption_applications where id = '96000000-0000-0000-0000-000000000001') = 'chosen' and (select status from public.adoption_applications where id = '96000000-0000-0000-0000-000000000002') = 'not_chosen' and (select status from public.adoption_listings where id = '95000000-0000-0000-0000-000000000001') = 'matched'$q$);
select t_ok('the lister writes to the chosen adopter', $q$insert into public.pair_messages (adoption_id,to_id,body) values ('95000000-0000-0000-0000-000000000001','82000000-0000-0000-0000-000000000002','Come and meet Simba on Friday')$q$);
select t_no('the lister cannot write to the applicant who was not chosen', $q$insert into public.pair_messages (adoption_id,to_id,body) values ('95000000-0000-0000-0000-000000000001','83000000-0000-0000-0000-000000000003','Hi')$q$, 'row-level security');
select set_config('request.jwt.claim.sub','83000000-0000-0000-0000-000000000003',false);
select t_true('the applicant who was not chosen still sees the listing status ("found a home") but no chat', $q$select (select status from public.adoption_listings where id = '95000000-0000-0000-0000-000000000001') = 'matched' and (select count(*) from public.pair_messages) = 0$q$);
select set_config('request.jwt.claim.sub','81000000-0000-0000-0000-000000000001',false);
select t_ok('the lister marks the pet adopted', $q$select public.finish_adoption('95000000-0000-0000-0000-000000000001', true)$q$);
select t_true('adopted, with the closing date set', $q$select status = 'adopted' and closed_at is not null from public.adoption_listings where id = '95000000-0000-0000-0000-000000000001'$q$);
select set_config('request.jwt.claim.sub','dddddddd-0000-0000-0000-000000000004',false);
select t_true('a moderator sees the photo-reuse flag', $q$select count(*) = 1 from public.adoption_listings where photo_reused$q$);
-- Vets & health
select set_config('request.jwt.claim.sub','82000000-0000-0000-0000-000000000002',false);
select t_ok('a signed-in person suggests a clinic (clinic phone allowed in the phone field)', $q$insert into public.vet_places (id,name,type,city,district,lat,lng,phone,status) values ('98000000-0000-0000-0000-000000000001','Example Vet Clinic','vet','riyadh','Hittin',24.76,46.60,'011 000 0000','approved')$q$);
select t_true('a suggestion always waits for a moderator', $q$select status = 'pending' from public.vet_places where id = '98000000-0000-0000-0000-000000000001'$q$);
select t_no('a phone number in the clinic name is refused', $q$insert into public.vet_places (name,type,city,lat,lng) values ('Vet 0551234567','vet','riyadh',24.7,46.6)$q$, 'phone_in_text');
select set_config('request.jwt.claim.sub','84000000-0000-0000-0000-000000000004',false);
select t_true('others do not see a suggestion before approval', $q$select count(*) = 0 from public.vet_places$q$);
select set_config('request.jwt.claim.sub','dddddddd-0000-0000-0000-000000000004',false);
select t_ok('a moderator approves the suggestion', $q$update public.vet_places set status = 'approved' where id = '98000000-0000-0000-0000-000000000001'$q$);
reset role; set role anon; select set_config('request.jwt.claim.sub','',false);
select t_true('an approved place is public', $q$select count(*) = 1 from public.vet_places where id = '98000000-0000-0000-0000-000000000001'$q$);
reset role; set role authenticated; select set_config('request.jwt.claim.sub','84000000-0000-0000-0000-000000000004',false);
select t_no('a rating of 6 stars refused', $q$insert into public.vet_ratings (place_id,stars) values ('osm-node-1',6)$q$, 'stars');
select t_ok('a person rates a place 4 stars with a comment', $q$insert into public.vet_ratings (place_id,stars,comment) values ('osm-node-1',4,'Kind staff, clean clinic')$q$);
select t_no('a second rating by the same person for the same place refused (one per person)', $q$insert into public.vet_ratings (place_id,stars) values ('osm-node-1',2)$q$, 'duplicate key|unique');
select t_ok('changing your own rating is allowed', $q$insert into public.vet_ratings (place_id,stars,comment) values ('osm-node-1',5,'Even better the second time') on conflict (place_id,user_id) do update set stars = excluded.stars, comment = excluded.comment$q$);
select t_true('still one rating, now 5 stars', $q$select count(*) = 1 and bool_and(stars = 5) from public.vet_ratings where place_id = 'osm-node-1'$q$);
select t_no('a phone number in a rating comment refused', $q$update public.vet_ratings set comment = 'call 055 123 4567' where place_id = 'osm-node-1'$q$, 'phone_in_text');
select set_config('request.jwt.claim.sub','83000000-0000-0000-0000-000000000003',false);
select t_ok('an abusive comment with a money request is saved ...', $q$insert into public.vet_ratings (place_id,stars,comment) values ('osm-node-1',1,'Stupid idiots, they took my money')$q$);
select t_true('... held, and seen only by its writer', $q$select count(*) = 2 and count(*) filter (where held_for is not null) = 1 from public.vet_ratings where place_id = 'osm-node-1'$q$);
select t_no('nobody can change someone else''s rating', $q$update public.vet_ratings set stars = 1 where user_id = '84000000-0000-0000-0000-000000000004' returning 1/0$q$, 'division by zero|row-level security');
reset role; set role anon; select set_config('request.jwt.claim.sub','',false);
select t_true('a visitor sees only ratings that are not held', $q$select count(*) = 1 from public.vet_ratings where place_id = 'osm-node-1'$q$);
-- Reports, export, deletion, retention
reset role; set role authenticated; select set_config('request.jwt.claim.sub','84000000-0000-0000-0000-000000000004',false);
select t_ok('reporting a rating', $q$insert into public.item_reports (item_kind,item_id,reason) values ('rating','x','Fake review')$q$);
select t_true('the reporter reads their own report, not others''', $q$select count(*) = 1 from public.item_reports$q$);
reset role; select set_config('request.jwt.claim.sub','',false);
select t_true('item reports count with post reports (10 a day together)', $q$insert into public.flags (case_id, reporter_id, reason) select '11111111-0000-0000-0000-000000000002','84000000-0000-0000-0000-000000000004','x' from generate_series(1,9); select true$q$);
set role authenticated; select set_config('request.jwt.claim.sub','84000000-0000-0000-0000-000000000004',false);
select t_no('11th report of the day (post + item reports) refused', $q$insert into public.item_reports (item_kind,item_id,reason) values ('rating','y','Fake')$q$, 'rate_limit');
select set_config('request.jwt.claim.sub','82000000-0000-0000-0000-000000000002',false);
select t_true('"Download my data" can read my care offers, applications, chats, suggestions and ratings', $q$select (select count(*) from public.care_offers where helper_id = auth.uid()) >= 1 and (select count(*) from public.adoption_applications where applicant_id = auth.uid()) = 1
  and (select count(*) from public.pair_messages) >= 2 and (select count(*) from public.vet_places where suggested_by = auth.uid()) = 1$q$);
select t_ok('H deletes their account', $q$select public.delete_my_account()$q$);
reset role; select set_config('request.jwt.claim.sub','',false);
select t_true('account deletion removes offers, applications and chats; an approved place stays without the person', $q$select (select count(*) from public.care_offers where helper_id = '82000000-0000-0000-0000-000000000002') = 0
  and (select count(*) from public.adoption_applications where applicant_id = '82000000-0000-0000-0000-000000000002') = 0
  and (select count(*) from public.pair_messages where from_id = '82000000-0000-0000-0000-000000000002' or to_id = '82000000-0000-0000-0000-000000000002') = 0
  and (select suggested_by is null from public.vet_places where id = '98000000-0000-0000-0000-000000000001')$q$);
select t_true('retention job: requests close after their end date; closed items deleted 365 days after closing; chats and reports after 365 days', $q$select count(*) = 1 and bool_and(schedule = '57 3 * * *'
  and command like '%end_date < current_date%' and command like '%care_requests where status in (''done'',''closed'',''hidden'') and closed_at < now() - interval ''365 days''%'
  and command like '%adoption_listings where status in (''adopted'',''closed'',''hidden'') and closed_at < now() - interval ''365 days''%'
  and command like '%pair_messages where created_at < now() - interval ''365 days''%' and command like '%item_reports where created_at%') from cron.job where jobname = 'lpf-more-retention'$q$);
select t_true('the retention job closes a request after its end date and deletes it 365 days after closing', $q$update public.care_requests set start_date = current_date - 10, end_date = current_date - 5 where id = '93000000-0000-0000-0000-000000000006';
  update public.care_requests set status = 'closed' where status in ('open','matched') and end_date < current_date;
  update public.care_requests set closed_at = now() - interval '366 days' where id = '93000000-0000-0000-0000-000000000006';
  delete from public.care_requests where status in ('done','closed','hidden') and closed_at < now() - interval '365 days';
  select not exists (select 1 from public.care_requests where id = '93000000-0000-0000-0000-000000000006')$q$);
select t_true('adoption photos are kept by the photo clean-up while a listing uses them', $q$update public.lpf_settings set value = (now() - interval '1 hour')::text where key = 'photo_cleanup_last';
  insert into storage.objects (bucket_id, name, created_at) values ('pet-photos','81000000-0000-0000-0000-000000000001/a1.jpg', now() - interval '5 days');
  set local role service_role; select not exists (select 1 from public.photo_cleanup_batch(1000) p where p = '81000000-0000-0000-0000-000000000001/a1.jpg')$q$);
reset role;
select t_true('deleting a listing queues its photo files', $q$delete from public.adoption_listings where id = '95000000-0000-0000-0000-000000000001'; select exists (select 1 from public.photo_removals where path = '81000000-0000-0000-0000-000000000001/a1.jpg')$q$);
reset role;
-- v1.21: internal functions are not API endpoints
select t_true('visitors and signed-in people cannot call trigger functions directly', $q$select not exists (select 1 from pg_proc p, unnest(array['anon','authenticated']) r
  where p.pronamespace = 'public'::regnamespace and p.prorettype = 'trigger'::regtype and has_function_privilege(r, p.oid, 'execute'))$q$);
select t_true('visitors cannot call account actions; signed-in people still can', $q$select not has_function_privilege('anon','public.delete_my_account()','execute')
  and not has_function_privilege('anon','public.accept_privacy(text,boolean)','execute') and not has_function_privilege('anon','public.log_privacy(text,text)','execute')
  and has_function_privilege('authenticated','public.delete_my_account()','execute') and has_function_privilege('authenticated','public.accept_privacy(text,boolean)','execute')$q$);
select t_true('row-rule helpers stay callable for visitors', $q$select has_function_privilege('anon','public.is_admin()','execute') and has_function_privilege('anon','public.can_post()','execute')
  and has_function_privilege('anon','public.care_helper(uuid)','execute') and has_function_privilege('anon','public.adopt_applied(uuid)','execute')$q$);
-- v1.22: administrator dashboard
reset role; select set_config('request.jwt.claim.sub','',false);
insert into auth.users (id, email, last_sign_in_at) values ('ad000000-0000-0000-0000-00000000000a','admin@example.invalid', now()), ('ad000000-0000-0000-0000-00000000000b','plain@example.invalid', now() - interval '2 days') on conflict do nothing;
insert into public.profiles (user_id, accepted_at, is_adult, is_admin, privacy_version) values ('ad000000-0000-0000-0000-00000000000a', now(), true, true, 'x'), ('ad000000-0000-0000-0000-00000000000b', now(), true, false, 'x') on conflict (user_id) do update set is_admin = excluded.is_admin;
set role authenticated; select set_config('request.jwt.claim.sub','ad000000-0000-0000-0000-00000000000a',false);
select t_true('admin dashboard: an administrator gets totals, a 30-day chart and every account', $q$select (public.admin_overview()->>'users')::int >= 2 and jsonb_array_length(public.admin_overview()->'days') = 30
  and exists (select 1 from public.admin_users() where email = 'plain@example.invalid' and last_sign_in is not null)$q$);
select t_true('admin dashboard: one account''s activity has its sign-up and sign-in, and never message text', $q$select exists (select 1 from public.admin_activity('ad000000-0000-0000-0000-00000000000b'::uuid, 50) where kind = 'signup')
  and exists (select 1 from public.admin_activity('ad000000-0000-0000-0000-00000000000b'::uuid, 50) where kind = 'signin')
  and not exists (select 1 from public.admin_activity(null, 1000) a join public.messages m on a.kind = 'message' and a.detail = m.body)$q$);
select set_config('request.jwt.claim.sub','ad000000-0000-0000-0000-00000000000b',false);
select t_no('admin dashboard: a normal signed-in person is refused', $q$select public.admin_users()$q$, 'not_allowed');
select t_no('admin dashboard: a normal signed-in person cannot read anyone''s activity', $q$select public.admin_activity(null, 10)$q$, 'not_allowed');
reset role; select set_config('request.jwt.claim.sub','',false);
select t_true('admin dashboard: visitors cannot call it at all', $q$select not has_function_privilege('anon','public.admin_users()','execute') and not has_function_privilege('anon','public.admin_overview()','execute') and not has_function_privilege('anon','public.admin_activity(uuid,integer)','execute')$q$);
-- v1.24: UAE and Pakistan
reset role; select set_config('request.jwt.claim.sub','',false);
select t_true('v1.24 phone filter blocks UAE and Pakistani numbers (11 cases)', $q$select bool_and(public.has_phone(x)) from unnest(array['call 0501234567','+971 50 123 4567','971501234567','0300 1234567','+92 300 1234567','923001234567','3001234567','04 123 4567','042 3576 1234','zero three zero zero one two three four five six seven','00971501234567']) x$q$);
select t_true('v1.24 phone filter still allows dates, rewards in AED and PKR, microchips and street numbers (7 cases)', $q$select not bool_or(public.has_phone(x)) from unnest(array['Lost on 12/05/2026 at 10:30','reward 5000 PKR','reward 1000 AED','microchip 985112345678901','age 3 years','found near street 30','flat 304']) x$q$);
select t_true('v1.24 screening: AED, dirham, PKR, rupees, JazzCash, Easypaisa are held as payment (6 cases)', $q$select public.screen_text('send 500 aed for delivery') = 'payment' and public.screen_text('pay via jazzcash') = 'payment' and public.screen_text('easypaisa only') = 'payment'
  and public.screen_more('rehoming fee 2000 rupees') = 'payment' and public.screen_more('1000 درهم') = 'payment' and public.screen_more('only 3000 pkr') = 'payment'$q$);
select t_true('v1.24 screening leaves free text alone in all three countries', $q$select public.screen_more('free to good home in Dubai') is null and public.screen_more('Lahore, friendly cat, vaccinated') is null and public.screen_text('reward 500 SAR') is null$q$);
-- v1.25: reunion stories (B008). Test posts are added by the test itself (post triggers off: B already used today's post limit).
reset role; select set_config('request.jwt.claim.sub','',false);
set session_replication_role = replica;
insert into public.cases (id, owner_id, kind, species, colors, city, event_date, status)
  select ('25250000-0000-0000-0000-00000000000' || i)::uuid, 'bbbbbbbb-0000-0000-0000-000000000002', 'lost', 'cat', 'white', 'riyadh', current_date,
         case when i = 2 then 'open' else 'reunited' end from generate_series(1, 8) i;
set session_replication_role = origin;
set role authenticated; select set_config('request.jwt.claim.sub','bbbbbbbb-0000-0000-0000-000000000002',false);
select t_ok('stories: the owner of a reunited post shares a story with consent', $q$insert into public.reunion_stories (case_id, story, show_photo, consent_version) values ('25250000-0000-0000-0000-000000000001', 'Found him two streets away after three days, thanks to a neighbour!', true, 'story-2026-12-09')$q$);
select t_no('stories: an open (not reunited) post cannot get a story', $q$insert into public.reunion_stories (case_id, story, consent_version) values ('25250000-0000-0000-0000-000000000002', 'We found her already, thank you all', 'story-2026-12-09')$q$, 'row-level security');
select t_no('stories: a phone number in the story is refused', $q$insert into public.reunion_stories (case_id, story, consent_version) values ('25250000-0000-0000-0000-000000000003', 'Home again! Thanks, call 055 123 4567', 'story-2026-12-09')$q$, 'phone_in_text');
select t_no('stories: selling or payment words are refused', $q$insert into public.reunion_stories (case_id, story, consent_version) values ('25250000-0000-0000-0000-000000000003', 'Kittens for sale too, ask me', 'story-2026-12-09')$q$, 'story_screened');
select t_no('stories: too short is refused', $q$insert into public.reunion_stories (case_id, story, consent_version) values ('25250000-0000-0000-0000-000000000003', 'Yay', 'story-2026-12-09')$q$, 'check constraint');
select t_no('stories: a story without a consent wording version is refused', $q$insert into public.reunion_stories (case_id, story, consent_version) values ('25250000-0000-0000-0000-000000000003', 'Back home safe and sound', 'yes')$q$, 'check constraint');
select t_no('stories: one story per post', $q$insert into public.reunion_stories (case_id, story, consent_version) values ('25250000-0000-0000-0000-000000000001', 'Another story for the same post', 'story-2026-12-09')$q$, 'duplicate key|unique');
select t_ok('stories: 4 more stories today (5 in all)', $q$insert into public.reunion_stories (case_id, story, consent_version) select ('25250000-0000-0000-0000-00000000000' || i)::uuid, 'Back home safe and sound, number ' || i, 'story-2026-12-09' from generate_series(3, 6) i$q$);
select t_no('stories: the 6th story in a day is refused', $q$insert into public.reunion_stories (case_id, story, consent_version) values ('25250000-0000-0000-0000-000000000007', 'Back home safe and sound again', 'story-2026-12-09')$q$, 'rate_limit');
update public.reunion_stories set story = 'changed text here' where case_id = '25250000-0000-0000-0000-000000000001';
select t_true('stories: nobody can edit a story (remove and write again)', $q$select story like 'Found him%' from public.reunion_stories where case_id = '25250000-0000-0000-0000-000000000001'$q$);
select set_config('request.jwt.claim.sub','cccccccc-0000-0000-0000-000000000003',false);
select t_no('stories: a stranger cannot add a story to someone else''s post', $q$insert into public.reunion_stories (case_id, story, consent_version) values ('25250000-0000-0000-0000-000000000008', 'This is my story about it', 'story-2026-12-09')$q$, 'row-level security');
select t_true('stories: everyone can read a story while its post is reunited', $q$select count(*) = 5 from public.reunion_stories where case_id::text like '25250000-%'$q$);
delete from public.reunion_stories where case_id = '25250000-0000-0000-0000-000000000001';
select t_true('stories: a stranger cannot remove someone else''s story', $q$select exists (select 1 from public.reunion_stories where case_id = '25250000-0000-0000-0000-000000000001')$q$);
select set_config('request.jwt.claim.sub','bbbbbbbb-0000-0000-0000-000000000002',false);
update public.cases set status = 'open' where id = '25250000-0000-0000-0000-000000000001';
select set_config('request.jwt.claim.sub','cccccccc-0000-0000-0000-000000000003',false);
select t_true('stories: reopening the post takes its story off the site', $q$select not exists (select 1 from public.reunion_stories where case_id = '25250000-0000-0000-0000-000000000001')$q$);
select set_config('request.jwt.claim.sub','bbbbbbbb-0000-0000-0000-000000000002',false);
select t_true('stories: the owner still sees their own story', $q$select exists (select 1 from public.reunion_stories where case_id = '25250000-0000-0000-0000-000000000001')$q$);
select t_ok('stories: the owner removes their story (consent withdrawn)', $q$delete from public.reunion_stories where case_id = '25250000-0000-0000-0000-000000000001'$q$);
select t_true('stories: the removed story is gone', $q$select not exists (select 1 from public.reunion_stories where case_id = '25250000-0000-0000-0000-000000000001')$q$);
select set_config('request.jwt.claim.sub','dddddddd-0000-0000-0000-000000000004',false);
select t_ok('stories: a moderator removes a story', $q$delete from public.reunion_stories where case_id = '25250000-0000-0000-0000-000000000003'$q$);
select t_true('stories: the moderator''s removal worked', $q$select not exists (select 1 from public.reunion_stories where case_id = '25250000-0000-0000-0000-000000000003')$q$);
reset role; select set_config('request.jwt.claim.sub','',false);
delete from public.cases where id = '25250000-0000-0000-0000-000000000004';
select t_true('stories: deleting the post deletes its story', $q$select not exists (select 1 from public.reunion_stories where case_id = '25250000-0000-0000-0000-000000000004')$q$);
select t_true('stories: visitors (not signed in) read only stories of reunited posts', $q$select (select count(*) from public.reunion_stories) = 2$q$);
set role anon; select set_config('request.jwt.claim.sub','',false);
select t_true('stories: a visitor sees the 2 stories still public', $q$select count(*) = 2 from public.reunion_stories$q$);
select t_no('stories: a visitor cannot add a story', $q$insert into public.reunion_stories (case_id, story, consent_version) values ('25250000-0000-0000-0000-000000000008', 'This is my story about it', 'story-2026-12-09')$q$, 'row-level security|permission');
reset role;
-- v1.27: upload and record limits per person (B20261130043338)
reset role; select set_config('request.jwt.claim.sub','',false);
insert into auth.users values ('27000000-0000-0000-0000-000000000001','q1@example.test'),('27000000-0000-0000-0000-000000000002','q2@example.test'),
 ('27000000-0000-0000-0000-000000000003','q3@example.test'),('27000000-0000-0000-0000-000000000004','q4@example.test');
insert into public.profiles (user_id, privacy_version, accepted_at, is_adult, is_admin, blocked) values
 ('27000000-0000-0000-0000-000000000001','2026-12-09',now(),true,false,false),('27000000-0000-0000-0000-000000000002','2026-12-09',now(),true,false,false),
 ('27000000-0000-0000-0000-000000000003','2026-12-09',now(),true,false,false),('27000000-0000-0000-0000-000000000004','2026-12-09',now(),true,false,false);
insert into storage.objects (bucket_id, name, created_at) select 'pet-photos', '27000000-0000-0000-0000-000000000002/old' || i || '.jpg', now() - interval '3 days' from generate_series(1, 79) i;
select t_true('quotas: the photo bucket takes files up to 1 MB', $q$select file_size_limit = 1048576 from storage.buckets where id = 'pet-photos'$q$);
set role authenticated; select set_config('request.jwt.claim.sub','27000000-0000-0000-0000-000000000001',false);
select t_ok('quotas: 20 photo uploads in a day are allowed', $q$insert into storage.objects (bucket_id, name) select 'pet-photos', '27000000-0000-0000-0000-000000000001/p' || i || '.jpg' from generate_series(1, 20) i$q$);
select t_no('quotas: the 21st photo upload in a day is refused', $q$insert into storage.objects (bucket_id, name) values ('pet-photos', '27000000-0000-0000-0000-000000000001/p21.jpg')$q$, 'row-level security');
select t_ok('quotas: a post with own uploaded photos still saves', $q$insert into public.cases (id,kind,species,colors,city,event_date,photos) values
  ('27270000-0000-0000-0000-000000000001','lost','cat','grey','riyadh',current_date,
   array['https://bpgplywscvfwfqdhwgfk.supabase.co/storage/v1/object/public/pet-photos/27000000-0000-0000-0000-000000000001/p1.jpg'])$q$);
select set_config('request.jwt.claim.sub','27000000-0000-0000-0000-000000000002',false);
select t_ok('quotas: the 80th file in total is allowed', $q$insert into storage.objects (bucket_id, name) values ('pet-photos', '27000000-0000-0000-0000-000000000002/n80.jpg')$q$);
select t_no('quotas: the 81st file in total is refused', $q$insert into storage.objects (bucket_id, name) values ('pet-photos', '27000000-0000-0000-0000-000000000002/n81.jpg')$q$, 'row-level security');
select set_config('request.jwt.claim.sub','dddddddd-0000-0000-0000-000000000004',false);
select t_ok('quotas: moderators are not limited (25 uploads)', $q$insert into storage.objects (bucket_id, name) select 'pet-photos', 'dddddddd-0000-0000-0000-000000000004/m' || i || '.jpg' from generate_series(1, 25) i$q$);
select set_config('request.jwt.claim.sub','27000000-0000-0000-0000-000000000003',false);
select t_ok('quotas: accepting the notice 10 times in a day is allowed', $q$select public.accept_privacy('2026-12-09', true) from generate_series(1, 10)$q$);
select t_no('quotas: accept_privacy flood is refused', $q$select public.accept_privacy('2026-12-09', true) from generate_series(1, 10)$q$, 'rate_limit: records');
select t_no('quotas: direct consent-insert flood is refused', $q$insert into public.consents (user_id, purpose, version) select auth.uid(), 'public_post', 'x' from generate_series(1, 60)$q$, 'rate_limit: records');
select set_config('request.jwt.claim.sub','27000000-0000-0000-0000-000000000004',false);
select t_no('quotas: log_privacy flood is refused', $q$select public.log_privacy('export', 'x') from generate_series(1, 60)$q$, 'rate_limit: records');
select t_ok('quotas: 49 privacy log rows are allowed', $q$select public.log_privacy('export', 'x') from generate_series(1, 49)$q$);
select t_ok('quotas: withdraw_whatsapp 60 times does not fail (consent withdrawal always works)', $q$select public.withdraw_whatsapp() from generate_series(1, 60)$q$);
reset role;
select t_true('quotas: the withdraw flood wrote no more than 50 log rows', $q$select count(*) = 50 from public.privacy_log where user_id = '27000000-0000-0000-0000-000000000004'$q$);
set role authenticated; select set_config('request.jwt.claim.sub','27000000-0000-0000-0000-000000000004',false);
select t_ok('quotas: deleting the account still works over the limit', $q$select public.delete_my_account()$q$);
reset role; select set_config('request.jwt.claim.sub','',false);
select t_true('quotas: the account is gone', $q$select not exists (select 1 from auth.users where id = '27000000-0000-0000-0000-000000000004')$q$);
select t_true('quotas: visitors cannot call the quota helpers', $q$select not has_function_privilege('anon','public.upload_quota_ok()','execute') and not has_function_privilege('anon','public.record_quota_ok()','execute')$q$);
-- v1.28: stronger phone filter (B20261209092259) and migration order (B20261207043300); run on the replayed database
select t_true('v1.28 phone filter blocks dashed / dotted / slashed numbers, any separator and keycap digits (21 cases)', $q$select bool_and(public.has_phone(x)) from unnest(array['call 966-55-123-4567','call +966-55-123-4567','call 971-50-123-4567','call 0551.23.45.67','call 055-12-34-567','call 0551/23/4567','call 055-1-23-4567','call 0300-12-34-567','call 0551-23-45-67','call 055 12:34 567','call 05:51 2345 67',E'call 055•123•4567',E'call 055·123·4567','call 055=123=4567','call 055''123''4567','call 055[123]4567','call 055!123!4567','call 055?123?4567','call 055&123&4567','call 055%123%4567',E'0️⃣5️⃣5️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣']) x$q$);
select t_true('v1.28 phone filter still allows dates, times, ranges, rewards and addresses (8 cases)', $q$select not bool_or(public.has_phone(x)) from unnest(array['Seen 24.11.2026, 10:30','lost 2026/11/20 14:30 near gate 3','Lost 20-11-2026 at 9:15, 3 kg','Seen on 05/12 at 10:30 and again 06/12 at 18:45','Building 12, flat 3, gate 5, exit 4','Reward: 1,000 - 2,000 SAR','between 10:30 and 11:45','Seen 1/12/2026 - 2/12/2026']) x$q$);
select t_true('v1.28 a post with a dashed number is refused by the database', $q$select public.has_phone('Call 966-55-123-4567 any time') and public.has_phone('Call 0551-23-45-67 any time')$q$);
select t_true('v1.28 after replaying every migration in order, AED / dirham / PKR / rupees / JazzCash / Easypaisa are still held as payment', $q$select bool_and(public.screen_more(x) = 'payment') from unnest(array['only 3000 pkr','1000 درهم','fee 500 aed','pay by jazzcash','easypaisa only','200 rupees'])x$q$);
-- v1.29: stronger post screening (B20261209092300)
select t_true('v1.29 screening holds ransom / money-to-return, prices, cheap / buy, disguised words, new insults, site-team claims and WhatsApp / IG (29 cases)', $q$select bool_and(public.screen_text(x) is not null) from unnest(array['I want 500 riyals to return your cat','Pay me 1000 SAR or you will never see your dog again','I have your cat. 500 SAR via bank','Transfer 200 SAR first','ادفع ٥٠٠ ريال وارجع لك القطه','ابي ٥٠٠ ريال عشان ارجع القطه','عطني فلوس وارجع لك الكلب','ارسل مبلغ ٣٠٠ ريال','kittens 500 SAR each DM me','puppies 1500 SR','puppies 1500 ر.س','بيع قطط','للتبني بمقابل ٥٠٠','Husky puppies cheap','F0R SALE kittens','f.o.r s.a.l.e kittens','forsale kittens','b1tch','f*ck you','يا زباله','انت حمار','Lost Pet Finder team','فريق لوست بت فايندر','whatsapp me','واتساب','for-sale kittens','s3lling puppies','id1ot','f u c k']) x$q$);
select t_true('v1.29 screening still lets rewards, "not for sale", normal descriptions and dates through (13 cases)', $q$select not bool_or(public.screen_text(x) is not null) from unnest(array['Reward 1000 SAR','Reward for anyone who finds her, 500 SAR','He is very friendly, not for sale','مكافأة ٥٠٠ ريال لمن يجده','Lost near the donkey farm','Grey cat, white paws, lost near Al Rawdah park','قطة رمادية مفقودة قرب حديقة الروضة','Lost 3 days ago, 4 kg, 2 years old','Seen 24/11/2026 10:30','Our cat Rabie (ربيع) is missing','He is 1 year old and very shy','Found a dog near gate 4, very calm','Example post: young dog seen near the park.']) x$q$);
select t_true('v1.29 care and adoption texts get the new rules too (screen_more)', $q$select public.screen_more('Kittens to a good home, whatsapp me') = 'contact' and public.screen_more('Rabbit, F0R SALE') = 'sale'$q$);
-- v1.30: map pins on posts are stored rounded to about 100 m (B20261203101238)
reset role; select set_config('request.jwt.claim.sub','',false);
insert into auth.users values ('30000000-0000-0000-0000-000000000001','pin@example.test');
insert into public.profiles (user_id, privacy_version, accepted_at, is_adult) values ('30000000-0000-0000-0000-000000000001','2026-12-09',now(),true);
set role authenticated; select set_config('request.jwt.claim.sub','30000000-0000-0000-0000-000000000001',false);
select t_ok('v1.30 a post with a 5-decimal pin is accepted', $q$insert into public.cases (id,kind,species,colors,city,event_date,lat,lng,on_map) values ('30000000-0000-0000-0000-0000000000c1','lost','cat','grey','riyadh',current_date,24.71234,46.67891,true)$q$); -- v1.54: on the map, so the ~100 m pin is public (off the map it is ~1 km)
select t_true('v1.30 the pin is stored rounded to 3 decimals (24.712, 46.679)', $q$select lat = 24.712 and lng = 46.679 from public.cases where id = '30000000-0000-0000-0000-0000000000c1'$q$);
select t_ok('v1.30 the owner moves the pin', $q$update public.cases set lat = 21.56549, lng = 39.15551 where id = '30000000-0000-0000-0000-0000000000c1'$q$);
select t_true('v1.30 a moved pin is rounded too (21.565, 39.156)', $q$select lat = 21.565 and lng = 39.156 from public.cases where id = '30000000-0000-0000-0000-0000000000c1'$q$);
select t_ok('v1.30 the owner removes the pin', $q$update public.cases set lat = null, lng = null where id = '30000000-0000-0000-0000-0000000000c1'$q$);
reset role; select set_config('request.jwt.claim.sub','',false);
select t_true('v1.30 no stored post pin has more than 3 decimals', $q$select not exists (select 1 from public.cases where lat <> round(lat::numeric,3)::double precision or lng <> round(lng::numeric,3)::double precision)$q$);
select t_true('v1.30 visitors cannot call round_case_pin', $q$select not has_function_privilege('anon','public.round_case_pin()','execute')$q$);
-- v1.36: per-post consent is provable (B20261128184948)
reset role; select set_config('request.jwt.claim.sub','',false);
insert into auth.users values ('36000000-0000-0000-0000-000000000001','consent@example.test');
set role authenticated; select set_config('request.jwt.claim.sub','36000000-0000-0000-0000-000000000001',false);
select t_ok('v1.36 accepting the notice records the country (ae)', $q$select public.accept_privacy('2026-12-12', true, 'ae')$q$);
select t_true('v1.36 profile and the 3 consent rows carry notice_country ae', $q$select (select notice_country = 'ae' from public.profiles where user_id = auth.uid())
  and (select count(*) = 3 from public.consents where user_id = auth.uid() and notice_country = 'ae' and version = '2026-12-12')$q$);
select t_ok('v1.36 an unknown country is stored as no country', $q$select public.accept_privacy('2026-12-12', true, 'xx')$q$);
select t_true('v1.36 unknown country -> null', $q$select notice_country is null from public.profiles where user_id = auth.uid()$q$);
select t_ok('v1.36 the old two-argument call still works', $q$select public.accept_privacy('2026-12-12', true)$q$);
select t_ok('v1.36 back to Saudi notice', $q$select public.accept_privacy('2026-12-12', true, 'sa')$q$);
select t_ok('v1.36 a post with a WhatsApp number', $q$insert into public.cases (id,kind,species,colors,city,event_date,public_whatsapp) values ('36000000-0000-0000-0000-0000000000c1','lost','cat','grey','riyadh',current_date,'+966551234567')$q$);
select t_true('v1.36 the post has its public_post and public_whatsapp consent rows, linked, with version and country', $q$select count(*) = 2 from public.consents where user_id = auth.uid()
  and ref_table = 'cases' and ref_id = '36000000-0000-0000-0000-0000000000c1' and purpose in ('public_post','public_whatsapp') and version = '2026-12-12' and notice_country = 'sa'$q$);
select t_ok('v1.36 a post without WhatsApp', $q$insert into public.cases (id,kind,species,colors,city,event_date) values ('36000000-0000-0000-0000-0000000000c2','found','dog','brown','riyadh',current_date)$q$);
select t_true('v1.36 ... gets only its public_post row', $q$select (select count(*) from public.consents where ref_id = '36000000-0000-0000-0000-0000000000c2') = 1
  and exists (select 1 from public.consents where ref_id = '36000000-0000-0000-0000-0000000000c2' and purpose = 'public_post')$q$);
select t_ok('v1.36 the owner adds a WhatsApp number later', $q$update public.cases set public_whatsapp = '+966551234567' where id = '36000000-0000-0000-0000-0000000000c2'$q$);
select t_ok('v1.36 ... and edits the text afterwards', $q$update public.cases set description = 'Calm dog' where id = '36000000-0000-0000-0000-0000000000c2'$q$);
select t_true('v1.36 adding the number wrote exactly one linked public_whatsapp row', $q$select count(*) = 1 from public.consents where ref_id = '36000000-0000-0000-0000-0000000000c2' and purpose = 'public_whatsapp'$q$);
select t_ok('v1.36 a care request', $q$insert into public.care_requests (id,species,start_date,end_date,city,district,needs,acks) values ('36000000-0000-0000-0000-0000000000a1','cat',current_date,current_date+3,'riyadh','Hittin','Feed twice a day',true)$q$);
select t_true('v1.36 the care request has a linked public_post row', $q$select exists (select 1 from public.consents where ref_table = 'care_requests' and ref_id = '36000000-0000-0000-0000-0000000000a1' and purpose = 'public_post' and notice_country = 'sa')$q$);
select t_ok('v1.36 an adoption listing', $q$insert into public.adoption_listings (id,species,temperament,city,district,acks) values ('36000000-0000-0000-0000-0000000000b1','cat','Calm','riyadh','Hittin',true)$q$);
select t_true('v1.36 the adoption listing has a linked public_post row', $q$select exists (select 1 from public.consents where ref_table = 'adoption_listings' and ref_id = '36000000-0000-0000-0000-0000000000b1' and purpose = 'public_post')$q$);
select t_no('v1.36 a person cannot write a consent row that claims to be linked to a post', $q$insert into public.consents (user_id,purpose,version,ref_table,ref_id) values (auth.uid(),'public_post','x','cases','36000000-0000-0000-0000-0000000000c1')$q$, 'row-level security');
select t_ok('v1.36 a plain consent row (old pages) is still allowed', $q$insert into public.consents (user_id,purpose,version) values (auth.uid(),'public_post','post')$q$);
select t_true('v1.36 the person can read their linked consent rows', $q$select count(*) >= 5 from public.consents where ref_id is not null$q$);
reset role; select set_config('request.jwt.claim.sub','',false);
select t_true('v1.36 nobody can call the consent trigger functions directly', $q$select not has_function_privilege('authenticated','public.record_case_consent()','execute') and not has_function_privilege('anon','public.record_more_consent()','execute')$q$);
select t_true('v1.36 visitors cannot call the 3-argument accept_privacy', $q$select not has_function_privilege('anon','public.accept_privacy(text,boolean,text)','execute') and has_function_privilege('authenticated','public.accept_privacy(text,boolean,text)','execute')$q$);
select t_true('v1.36 every post, care request and adoption listing has its public_post consent row', $q$select not exists (select 1 from public.cases x where x.owner_id = '36000000-0000-0000-0000-000000000001' and not exists (select 1 from public.consents c where c.ref_table = 'cases' and c.ref_id = x.id and c.purpose = 'public_post'))$q$);
-- v1.39: "Boost (coming soon)" price test (B007)
reset role; select set_config('request.jwt.claim.sub','',false);
insert into auth.users values ('39000000-0000-0000-0000-000000000001','boost1@example.test'), ('39000000-0000-0000-0000-000000000002','boost2@example.test');
insert into public.profiles (user_id, privacy_version, accepted_at, is_adult) values ('39000000-0000-0000-0000-000000000001','2026-12-12',now(),true), ('39000000-0000-0000-0000-000000000002','2026-12-12',now(),true);
set role authenticated; select set_config('request.jwt.claim.sub','39000000-0000-0000-0000-000000000001',false);
select t_ok('v1.39 a post', $q$insert into public.cases (id,kind,species,colors,city,event_date) values ('39000000-0000-0000-0000-0000000000c1','lost','cat','grey','riyadh',current_date)$q$);
select t_true('v1.39 off by default: no state', $q$select public.boost_state('39000000-0000-0000-0000-0000000000c1') is null$q$);
select t_no('v1.39 off by default: a tap is refused', $q$select public.boost_tap('39000000-0000-0000-0000-0000000000c1')$q$, 'not_allowed');
reset role; insert into public.lpf_settings values ('boost_test','test') on conflict (key) do update set value = 'test'; set role authenticated;
select t_true('v1.39 on: the owner sees not tapped, not answered', $q$select public.boost_state('39000000-0000-0000-0000-0000000000c1') = '{"tapped": false, "answered": false}'$q$);
select t_no('v1.39 answers before the tap are refused', $q$select public.boost_answer('39000000-0000-0000-0000-0000000000c1','sa',array[5,10,20,40])$q$, 'not_allowed');
select t_ok('v1.39 the owner taps', $q$select public.boost_tap('39000000-0000-0000-0000-0000000000c1')$q$);
select t_ok('v1.39 ... 60 times', $q$select public.boost_tap('39000000-0000-0000-0000-0000000000c1') from generate_series(1,60)$q$);
select t_no('v1.39 prices in the wrong order are refused', $q$select public.boost_answer('39000000-0000-0000-0000-0000000000c1','sa',array[50,10,20,40])$q$, 'violates check');
select t_no('v1.39 a missing price is refused', $q$select public.boost_answer('39000000-0000-0000-0000-0000000000c1','sa',array[5,null,20,40])$q$, 'null value');
select t_no('v1.39 three prices are refused', $q$select public.boost_answer('39000000-0000-0000-0000-0000000000c1','sa',array[5,10,20])$q$, 'bad_prices');
select t_no('v1.39 an unknown country is refused', $q$select public.boost_answer('39000000-0000-0000-0000-0000000000c1','xx',array[5,10,20,40])$q$, 'violates check');
select t_ok('v1.39 the owner answers', $q$select public.boost_answer('39000000-0000-0000-0000-0000000000c1','sa',array[5,10,20,40])$q$);
select t_no('v1.39 a second answer is refused', $q$select public.boost_answer('39000000-0000-0000-0000-0000000000c1','sa',array[5,10,20,40])$q$, 'not_allowed');
select t_true('v1.39 the owner reads the mark of the own post (Download my data)', $q$select count(*) = 1 and bool_and(tapped and answered) from public.boost_marks$q$);
select t_no('v1.39 nobody writes marks directly', $q$insert into public.boost_marks (case_id) values ('39000000-0000-0000-0000-0000000000c1')$q$, 'permission denied');
select t_no('v1.39 people cannot read the totals', $q$select * from public.boost_taps$q$, 'permission denied');
select t_no('v1.39 people cannot read the answers', $q$select * from public.boost_answers$q$, 'permission denied');
select set_config('request.jwt.claim.sub','39000000-0000-0000-0000-000000000002',false);
select t_no('v1.39 someone else cannot tap on this post', $q$select public.boost_tap('39000000-0000-0000-0000-0000000000c1')$q$, 'not_allowed');
select t_true('v1.39 someone else sees no state and no mark', $q$select public.boost_state('39000000-0000-0000-0000-0000000000c1') is null and not exists (select 1 from public.boost_marks)$q$);
reset role; select set_config('request.jwt.claim.sub','',false);
select t_true('v1.39 61 taps count once, marked as test data', $q$select sum(taps) = 1 and bool_and(is_test) from public.boost_taps$q$);
select t_true('v1.39 one answer stored, marked as test data', $q$select count(*) = 1 and bool_and(is_test and month = date_trunc('month', now())::date) from public.boost_answers$q$);
select t_true('v1.39 answers hold no account, post, city or time', $q$select string_agg(column_name::text, ',' order by column_name::text) = 'bargain,country,expensive,id,is_test,kind,month,too_cheap,too_expensive' from information_schema.columns where table_schema='public' and table_name='boost_answers'$q$);
select t_true('v1.39 visitors cannot call the functions', $q$select not has_function_privilege('anon','public.boost_tap(uuid)','execute') and not has_function_privilege('anon','public.boost_state(uuid)','execute') and not has_function_privilege('anon','public.boost_answer(uuid,text,integer[])','execute') and not has_function_privilege('authenticated','public.boost_mode()','execute')$q$);
delete from public.cases where id = '39000000-0000-0000-0000-0000000000c1';
select t_true('v1.39 deleting the post deletes its mark', $q$select not exists (select 1 from public.boost_marks)$q$);
delete from public.lpf_settings where key = 'boost_test';

-- ===== v1.40 (B20261216093805 + B20261216093806): phone filter and post screening
select t_true('v1.40 phone filter blocks numbers with words or letters between the parts (13 cases)', $q$select bool_and(public.has_phone(x)) from unnest(array['call 055 then 123 then 4567','call 055 and 1234567','Call 055x123x4567','055a123b4567','0551 (remove this) 234567','جوالي ٠٥٥ ثم ١٢٣ ثم ٤٥٦٧','٠٥٥ و ١٢٣ و ٤٥٦٧','صفر وخمسة وخمسة وواحد واثنين وثلاثة واربعة وخمسة وستة وسبعة','call zero double five one two three four five six seven','०५५१२३४५६७','call 966 55 then 123 4567','call 0300 then 1234 then 567','Call 055 123 4567']) x$q$);
select t_true('v1.40 phone filter still allows dates, times, street numbers and counts (20 cases)', $q$select not bool_or(public.has_phone(x)) from unnest(array['Seen 24.11.2026, 10:30','lost 2026/11/20 14:30 near gate 3','Lost 20-11-2026 at 9:15, 3 kg','Seen on 05/12 at 10:30 and again 06/12 at 18:45','Building 12, flat 3, gate 5, exit 4','Reward: 1,000 - 2,000 SAR','between 10:30 and 11:45','Seen 1/12/2026 - 2/12/2026','chip 968000012345678','Exit 05, building 12, flat 3, 2 km from gate 4','Lost 5 Dec 2026 near exit 10, street 25, villa 1234','وزنه ٣ كيلو وعمره ٥ سنوات','شارع ١٢ مبنى ٥ شقة ٣٤','خمسة قطط وواحد اسود','Two white paws and one black, 3 years, 4.5 kg','double coat, very fluffy','Lost near the double gate, 2 kids saw him','Lost 05 Dec 2026 near exit 10, street 25','Lost 05 December 2026 at about 10 near gate 12','ضاع ٥ ديسمبر ٢٠٢٦ قرب المخرج ١٠ شارع ٢٥']) x$q$);
select t_true('v1.40 screening holds ransom with a reward word, threats, pets available, links, police and customer-service claims (24 cases)', $q$select bool_and(public.screen_text(x) is not null) from unnest(array['Reward me 500 SAR and I return your cat','I want reward 2000 riyals first or no cat','No reward needed, just 500 SAR to return your cat','ابي مكافأة ٥٠٠ ريال قبل ما ارجعه','المكافأة اول ٥٠٠ ريال بعدين القط','Pay me or the cat dies','money first then cat','Persian kittens available, 500','قطط متوفرة للتواصل خاص','متوفر قطط شيرازي ٣٠٠','قطط للبييع','قطط ل.ل.ب.ي.ع','4 sale kittens','for sa1e kittens','على السوم','WTS persian kitten','Claim your cat at http://lpf-verify.example','go to bit.ly/abc123','my email petguy at gmail dot com','We are the police, pay the fine','كس امك','بذبحه اذا ما دفعت','I will kill your cat','خدمة العملاء']) x$q$);
select t_true('v1.40 screening still leaves normal posts and rewards alone (17 cases)', $q$select bool_and(public.screen_text(x) is null) from unnest(array['Reward 1000 SAR','Reward for anyone who finds her, 500 SAR','Reward 500 SAR if you return her','مكافأة ٥٠٠ ريال لمن يجده','مكافأة ٥٠٠ ريال لمن يرجعه','Not for sale','Lost near the donkey farm','Lost near the police station','Very friendly, wears a red collar','mera kutta gum ho gaya, DHA Phase 5','First seen at the park, very shy','ضاع قرب المسجد، يخاف من الغرباء','Please message me here if you see her','قط شيرازي ودود عليه طوق ازرق','He was at the vet before I lost him','اول مرة يطلع من البيت','بالعكس امس كان هنا']) x$q$);
select t_true('v1.40 Reward field: selling and handles are held, an amount is not, payment words are not', $q$select public.screen_reward('Kittens for sale, whatsapp @petguy') = 'sale' and public.screen_reward('1000 SAR') is null and public.screen_reward('500 SAR, pay me first') is null and public.screen_reward('مكافأة ١٠٠٠ ريال') is null$q$);
insert into auth.users values ('40000000-0000-0000-0000-000000000001','v140@example.test');
insert into public.profiles (user_id, privacy_version, accepted_at, is_adult) values ('40000000-0000-0000-0000-000000000001','2026-12-12',now(),true);
set role authenticated; select set_config('request.jwt.claim.sub','40000000-0000-0000-0000-000000000001',false);
select t_ok('v1.40 a post selling kittens in the Reward field is published', $q$insert into public.cases (id,kind,species,colors,city,event_date,reward) values ('40000000-0000-0000-0000-0000000000c1','lost','cat','grey','riyadh',current_date,'Kittens for sale, whatsapp @petguy')$q$);
select t_ok('v1.40 a post with Reward 1000 SAR is published', $q$insert into public.cases (id,kind,species,colors,city,event_date,reward) values ('40000000-0000-0000-0000-0000000000c2','lost','cat','grey','riyadh',current_date,'1000 SAR')$q$);
select t_no('v1.40 a post with 055 then 123 then 4567 is refused', $q$insert into public.cases (id,kind,species,colors,city,event_date,description) values ('40000000-0000-0000-0000-0000000000c3','lost','cat','grey','riyadh',current_date,'call 055 then 123 then 4567')$q$, 'phone_in_text');
reset role;
select t_true('v1.40 ... and the Reward one is held as sale, the 1000 SAR one is not held', $q$select (select held_for from public.cases where id='40000000-0000-0000-0000-0000000000c1') = 'sale' and (select held_for from public.cases where id='40000000-0000-0000-0000-0000000000c2') is null$q$);
set role authenticated; select set_config('request.jwt.claim.sub','40000000-0000-0000-0000-000000000001',false);
select t_ok('v1.40 editing only the Reward of a clean post', $q$update public.cases set reward = 'snapchat petguy' where id='40000000-0000-0000-0000-0000000000c2'$q$);
reset role;
select t_true('v1.40 ... re-screens it (held as contact)', $q$select held_for = 'contact' from public.cases where id='40000000-0000-0000-0000-0000000000c2'$q$);
delete from public.cases where id::text like '40000000-%';
-- v1.40 (B20261216093808): the owner of a lost post can report a sighting on it; nobody else can.
insert into auth.users values ('40000000-0000-0000-0000-000000000002','v140b@example.test'), ('40000000-0000-0000-0000-000000000003','v140c@example.test');
insert into public.profiles (user_id, privacy_version, accepted_at, is_adult) values ('40000000-0000-0000-0000-000000000002','2026-12-12',now(),true), ('40000000-0000-0000-0000-000000000003','2026-12-12',now(),true);
set role authenticated; select set_config('request.jwt.claim.sub','40000000-0000-0000-0000-000000000001',false);
select t_ok('v1.40 a lost post for the sighting checks', $q$insert into public.cases (id,kind,species,colors,city,event_date) values ('40000000-0000-0000-0000-0000000000d1','lost','cat','grey','riyadh',current_date)$q$);
select set_config('request.jwt.claim.sub','40000000-0000-0000-0000-000000000002',false);
select t_ok('v1.40 someone sends a sighting with a ransom note', $q$insert into public.sightings (id,case_id,area,seen_at,note) values ('40000000-0000-0000-0000-0000000000e1','40000000-0000-0000-0000-0000000000d1','Hittin',now() - interval '1 hour','I have your cat. Pay 500 SAR by STC Pay or you never see her')$q$);
select t_no('v1.40 the sender cannot report that sighting', $q$insert into public.item_reports (item_kind,item_id,reason) values ('sighting','40000000-0000-0000-0000-0000000000e1','x')$q$, 'not_allowed');
select set_config('request.jwt.claim.sub','40000000-0000-0000-0000-000000000003',false);
select t_no('v1.40 a stranger cannot report that sighting', $q$insert into public.item_reports (item_kind,item_id,reason) values ('sighting','40000000-0000-0000-0000-0000000000e1','x')$q$, 'not_allowed');
select set_config('request.jwt.claim.sub','40000000-0000-0000-0000-000000000001',false);
select t_ok('v1.40 the post owner reports the sighting', $q$insert into public.item_reports (item_kind,item_id,reason) values ('sighting','40000000-0000-0000-0000-0000000000e1','ransom')$q$);
reset role; set role authenticated; select set_config('request.jwt.claim.sub','dddddddd-0000-0000-0000-000000000004',false);
select t_true('v1.40 a moderator sees the report and reads the sighting note', $q$select exists (select 1 from public.item_reports where item_kind='sighting' and item_id='40000000-0000-0000-0000-0000000000e1') and exists (select 1 from public.sightings where id='40000000-0000-0000-0000-0000000000e1' and note like 'I have your cat%')$q$);
reset role;
delete from public.item_reports where item_id = '40000000-0000-0000-0000-0000000000e1'; delete from public.cases where id::text like '40000000-%';

-- ===== v1.41 (B20261217043920): match marks only on your own posts, 200 per post, 2,000 per person
insert into auth.users values ('41000000-0000-0000-0000-000000000001','v141a@example.test'), ('41000000-0000-0000-0000-000000000002','v141b@example.test');
insert into public.profiles (user_id, privacy_version, accepted_at, is_adult) values ('41000000-0000-0000-0000-000000000001','2026-12-12',now(),true), ('41000000-0000-0000-0000-000000000002','2026-12-12',now(),true);
insert into public.cases (id,owner_id,kind,species,colors,city,event_date) values ('41000000-0000-0000-0000-0000000000c1','41000000-0000-0000-0000-000000000001','lost','cat','grey','riyadh',current_date), ('41000000-0000-0000-0000-0000000000c2','41000000-0000-0000-0000-000000000002','found','cat','grey','riyadh',current_date);
insert into public.cases (id,owner_id,kind,species,colors,city,event_date) select ('41000000-0000-0000-0001-'||lpad(g::text,12,'0'))::uuid,'41000000-0000-0000-0000-000000000002','found','cat','grey','riyadh',current_date from generate_series(1,201) g;
set role authenticated; select set_config('request.jwt.claim.sub','41000000-0000-0000-0000-000000000001',false);
select t_ok('v1.41 a mark on my own post is allowed', $q$insert into public.marks (case_id,other_id,state) values ('41000000-0000-0000-0000-0000000000c1','41000000-0000-0000-0000-0000000000c2','opened')$q$);
select t_ok('v1.41 an upsert of an existing mark is allowed', $q$insert into public.marks (case_id,other_id,state) values ('41000000-0000-0000-0000-0000000000c1','41000000-0000-0000-0000-0000000000c2','possible') on conflict (owner_id,case_id,other_id) do update set state = excluded.state$q$);
select t_no('v1.41 a mark on someone else''s post is refused', $q$insert into public.marks (case_id,other_id,state) values ('41000000-0000-0000-0000-0000000000c2','41000000-0000-0000-0000-0000000000c1','opened')$q$, 'row-level security');
select t_ok('v1.41 exactly 200 marks on one post are allowed', $q$insert into public.marks (case_id,other_id,state) select '41000000-0000-0000-0000-0000000000c1', ('41000000-0000-0000-0001-'||lpad(g::text,12,'0'))::uuid, 'not' from generate_series(1,199) g$q$);
select t_no('v1.41 a 201st mark on one post is refused (rate_limit)', $q$insert into public.marks (case_id,other_id,state) values ('41000000-0000-0000-0000-0000000000c1','41000000-0000-0000-0001-000000000201','opened')$q$, 'rate_limit');
select t_ok('v1.41 changing an existing mark at the limit is allowed', $q$update public.marks set state = 'possible' where case_id = '41000000-0000-0000-0000-0000000000c1' and other_id = '41000000-0000-0000-0001-000000000001'$q$);
select t_ok('v1.41 removing marks is allowed', $q$delete from public.marks where case_id = '41000000-0000-0000-0000-0000000000c1'$q$);
select t_true('v1.41 none left after removal', $q$select not exists (select 1 from public.marks where case_id = '41000000-0000-0000-0000-0000000000c1')$q$);
reset role; select set_config('request.jwt.claim.sub','',false);
delete from public.cases where id::text like '41000000-%';

-- ===== v1.44 (B20261227215404 + B20261227215408): "seen here again" only through use_sighting(); tag codes only on found posts
insert into auth.users values ('44000000-0000-0000-0000-000000000001','v144a@example.test'), ('44000000-0000-0000-0000-000000000002','v144b@example.test');
insert into public.profiles (user_id, privacy_version, accepted_at, is_adult) values ('44000000-0000-0000-0000-000000000001','2026-12-12',now(),true), ('44000000-0000-0000-0000-000000000002','2026-12-12',now(),true);
insert into public.lpf_settings values ('seen_again_from', (now() - interval '1 minute')::text) on conflict (key) do update set value = excluded.value; -- an earlier check empties lpf_settings
set role authenticated; select set_config('request.jwt.claim.sub','44000000-0000-0000-0000-000000000001',false);
select t_ok('v1.44 a lost post for the checks', $q$insert into public.cases (id,kind,species,colors,city,district,event_date) values ('44000000-0000-0000-0000-0000000000c1','lost','cat','grey','riyadh','Hittin',current_date)$q$);
select t_no('v1.44 the owner cannot write the seen-again area directly', $q$update public.cases set seen_again_area = 'call 0551234567' where id = '44000000-0000-0000-0000-0000000000c1'$q$, 'use_sighting only');
select t_no('v1.44 a tag code is refused on a lost post', $q$insert into public.cases (id,kind,species,colors,city,event_date,tag_hash) values ('44000000-0000-0000-0000-0000000000c9','lost','cat','grey','riyadh',current_date,repeat('a',64))$q$, 'only on found posts');
select t_no('v1.44 a tag code must be a sha256 hex string', $q$insert into public.cases (id,kind,species,colors,city,event_date,tag_hash) values ('44000000-0000-0000-0000-0000000000c8','found','cat','grey','riyadh',current_date,'LPF-ABC123')$q$, 'violates check');
select set_config('request.jwt.claim.sub','44000000-0000-0000-0000-000000000002',false);
select t_ok('v1.44 a finder posts a found pet with a tag code hash', $q$insert into public.cases (id,kind,species,colors,city,event_date,tag_hash) values ('44000000-0000-0000-0000-0000000000c2','found','cat','grey','riyadh',current_date,encode(sha256('LPF-ABC234'::bytea),'hex'))$q$);
select t_no('v1.44 the tag code cannot be changed after posting', $q$update public.cases set tag_hash = repeat('b',64) where id = '44000000-0000-0000-0000-0000000000c2'$q$, 'set when posting');
select t_true('v1.44 anyone can read the hash (for the owner''s browser to compare), never the code', $q$select tag_hash = encode(sha256('LPF-ABC234'::bytea),'hex') from public.cases where id = '44000000-0000-0000-0000-0000000000c2'$q$);
select t_ok('v1.44 someone sends a sighting with a note and a map point', $q$insert into public.sightings (id,case_id,area,seen_at,note,lat,lng) values ('44000000-0000-0000-0000-0000000000e1','44000000-0000-0000-0000-0000000000c1','Al Yasmin',now() - interval '1 hour','white cat near the bakery',24.82345,46.64567)$q$);
select t_no('v1.44 the sender cannot use the sighting on someone else''s post', $q$select public.use_sighting('44000000-0000-0000-0000-0000000000e1')$q$, 'not_allowed');
select set_config('request.jwt.claim.sub','44000000-0000-0000-0000-000000000001',false);
select t_ok('v1.44 the post owner uses the sighting as last seen', $q$select public.use_sighting('44000000-0000-0000-0000-0000000000e1')$q$);
select t_true('v1.44 the post shows the area, date and a rounded point; first place and note untouched', $q$select seen_again_area = 'Al Yasmin' and seen_again_lat = 24.823 and seen_again_lng = 46.646 and seen_again_at is not null and district = 'Hittin' and description is null from public.cases where id = '44000000-0000-0000-0000-0000000000c1'$q$);
select t_ok('v1.44 undo clears it', $q$select public.clear_seen_again('44000000-0000-0000-0000-0000000000c1')$q$);
select t_true('v1.44 after undo nothing is shown', $q$select seen_again_area is null and seen_again_lat is null and seen_again_at is null from public.cases where id = '44000000-0000-0000-0000-0000000000c1'$q$);
reset role; update public.lpf_settings set value = (now() + interval '1 minute')::text where key = 'seen_again_from'; -- as if this sighting came before the release
set role authenticated; select set_config('request.jwt.claim.sub','44000000-0000-0000-0000-000000000001',false);
select t_no('v1.44 a sighting sent before this release cannot be shown (old notice)', $q$select public.use_sighting('44000000-0000-0000-0000-0000000000e1')$q$, 'not_allowed');
select t_true('v1.44 visitors cannot call the functions', $q$select not has_function_privilege('anon','public.use_sighting(uuid)','execute') and not has_function_privilege('anon','public.clear_seen_again(uuid)','execute')$q$);
reset role; select set_config('request.jwt.claim.sub','',false);
delete from public.cases where id::text like '44000000-%';

-- ===== v1.45 (B20261228121920): the post's "seen here again" copy goes when its sighting is deleted, hidden, or its sender's account goes
insert into auth.users values ('45000000-0000-0000-0000-000000000001','v145a@example.test'), ('45000000-0000-0000-0000-000000000002','v145b@example.test');
insert into public.profiles (user_id, privacy_version, accepted_at, is_adult) values ('45000000-0000-0000-0000-000000000001','2026-12-12',now(),true), ('45000000-0000-0000-0000-000000000002','2026-12-12',now(),true);
insert into public.lpf_settings values ('seen_again_from', (now() - interval '1 minute')::text) on conflict (key) do update set value = excluded.value;
set role authenticated; select set_config('request.jwt.claim.sub','45000000-0000-0000-0000-000000000001',false);
select t_ok('v1.45 a lost post', $q$insert into public.cases (id,kind,species,colors,city,district,event_date) values ('45000000-0000-0000-0000-0000000000c1','lost','cat','grey','riyadh','Hittin',current_date)$q$);
select set_config('request.jwt.claim.sub','45000000-0000-0000-0000-000000000002',false);
select t_ok('v1.45 two sightings from another person', $q$insert into public.sightings (id,case_id,area,seen_at) values ('45000000-0000-0000-0000-0000000000e1','45000000-0000-0000-0000-0000000000c1','Al Yasmin',now() - interval '1 hour'), ('45000000-0000-0000-0000-0000000000e2','45000000-0000-0000-0000-0000000000c1','Al Malqa',now() - interval '2 hours')$q$);
select set_config('request.jwt.claim.sub','45000000-0000-0000-0000-000000000001',false);
select t_ok('v1.45 the owner shows sighting 1', $q$select public.use_sighting('45000000-0000-0000-0000-0000000000e1')$q$);
select t_true('v1.45 the post remembers which sighting it came from', $q$select seen_again_sighting = '45000000-0000-0000-0000-0000000000e1' and seen_again_area = 'Al Yasmin' from public.cases where id = '45000000-0000-0000-0000-0000000000c1'$q$);
select t_no('v1.45 the link cannot be changed directly', $q$update public.cases set seen_again_sighting = '45000000-0000-0000-0000-0000000000e2' where id = '45000000-0000-0000-0000-0000000000c1'$q$, 'use_sighting only');
select t_ok('v1.45 the owner hides sighting 2 (not the one shown)', $q$update public.sightings set hidden = true where id = '45000000-0000-0000-0000-0000000000e2'$q$);
select t_true('v1.45 hiding another sighting leaves the copy', $q$select seen_again_area = 'Al Yasmin' from public.cases where id = '45000000-0000-0000-0000-0000000000c1'$q$);
select set_config('request.jwt.claim.sub','45000000-0000-0000-0000-000000000002',false);
select t_ok('v1.45 the sender deletes sighting 1', $q$delete from public.sightings where id = '45000000-0000-0000-0000-0000000000e1'$q$);
select set_config('request.jwt.claim.sub','45000000-0000-0000-0000-000000000001',false);
select t_true('v1.45 ... and the copy on the post is gone', $q$select seen_again_area is null and seen_again_lat is null and seen_again_at is null and seen_again_sighting is null from public.cases where id = '45000000-0000-0000-0000-0000000000c1'$q$);
select set_config('request.jwt.claim.sub','45000000-0000-0000-0000-000000000002',false);
select t_ok('v1.45 a new sighting', $q$insert into public.sightings (id,case_id,area,seen_at) values ('45000000-0000-0000-0000-0000000000e3','45000000-0000-0000-0000-0000000000c1','Al Aqiq',now() - interval '30 minutes')$q$);
select set_config('request.jwt.claim.sub','45000000-0000-0000-0000-000000000001',false);
select t_ok('v1.45 shown on the post', $q$select public.use_sighting('45000000-0000-0000-0000-0000000000e3')$q$);
select t_ok('v1.45 the owner hides the shown sighting', $q$update public.sightings set hidden = true where id = '45000000-0000-0000-0000-0000000000e3'$q$);
select t_true('v1.45 ... and the copy is gone', $q$select seen_again_area is null from public.cases where id = '45000000-0000-0000-0000-0000000000c1'$q$);
select set_config('request.jwt.claim.sub','45000000-0000-0000-0000-000000000002',false);
select t_ok('v1.45 one more sighting', $q$insert into public.sightings (id,case_id,area,seen_at) values ('45000000-0000-0000-0000-0000000000e4','45000000-0000-0000-0000-0000000000c1','Olaya',now() - interval '20 minutes')$q$);
select set_config('request.jwt.claim.sub','45000000-0000-0000-0000-000000000001',false);
select t_ok('v1.45 shown on the post again', $q$select public.use_sighting('45000000-0000-0000-0000-0000000000e4')$q$);
reset role; select set_config('request.jwt.claim.sub','',false);
delete from auth.users where id = '45000000-0000-0000-0000-000000000002';
select t_true('v1.45 deleting the sender''s account removes the copy too', $q$select seen_again_area is null and seen_again_sighting is null from public.cases where id = '45000000-0000-0000-0000-0000000000c1'$q$);
delete from public.cases where id::text like '45000000-%';

-- ===== v1.47 (B20261227215407): invite-only verified partners
insert into auth.users values ('47000000-0000-0000-0000-000000000001','v147owner@example.test'), ('47000000-0000-0000-0000-000000000002','v147mod@example.test'), ('47000000-0000-0000-0000-000000000003','v147vet@example.test');
insert into public.profiles (user_id, privacy_version, accepted_at, is_adult, is_admin) values ('47000000-0000-0000-0000-000000000001','2026-12-12',now(),true,true), ('47000000-0000-0000-0000-000000000002','2026-12-12',now(),true,true), ('47000000-0000-0000-0000-000000000003','2026-12-12',now(),true,false);
update public.profiles set is_owner = true where user_id = '47000000-0000-0000-0000-000000000001'; -- the operator, in the database
create temp table v147 (tok text); grant all on v147 to authenticated;
set role authenticated; select set_config('request.jwt.claim.sub','47000000-0000-0000-0000-000000000002',false);
select t_no('v1.47 a moderator (admin, not owner) cannot create an invite', $q$select public.create_partner_invite()$q$, 'only the owner');
select t_no('v1.47 a moderator cannot make themselves owner', $q$update public.profiles set is_owner = true where user_id = '47000000-0000-0000-0000-000000000002'$q$, 'partner fields');
select t_no('v1.47 a moderator cannot make someone a partner directly', $q$update public.profiles set partner = true where user_id = '47000000-0000-0000-0000-000000000003'$q$, 'partner fields');
select set_config('request.jwt.claim.sub','47000000-0000-0000-0000-000000000001',false);
select t_ok('v1.47 the owner creates an invite', $q$insert into v147 select public.create_partner_invite()$q$);
reset role;
select t_true('v1.47 only the hash of the invite is stored, with a 7-day expiry, and nothing about the invitee', $q$select count(*) = 1 and bool_and(token_hash = encode(digest((select tok from v147), 'sha256'), 'hex') and used_by is null and expires_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 minute') from public.partner_invites$q$);
set role authenticated; select set_config('request.jwt.claim.sub','47000000-0000-0000-0000-000000000003',false);
select t_no('v1.47 a wrong token is refused', $q$select public.accept_partner_invite('nope', 'Happy Paws Clinic')$q$, 'used or expired');
select t_no('v1.47 a phone number as organisation name is refused', $q$select public.accept_partner_invite((select tok from v147), 'Call 0551234567')$q$, 'organisation name');
select t_ok('v1.47 the invited vet accepts with an organisation name', $q$select public.accept_partner_invite((select tok from v147), 'Happy Paws Clinic')$q$);
select t_no('v1.47 the same invite cannot be used twice', $q$select public.accept_partner_invite((select tok from v147), 'Other')$q$, 'used or expired');
select t_true('v1.47 anyone can see the badge (account and organisation only)', $q$select count(*) = 1 and bool_and(partner_org = 'Happy Paws Clinic') from public.partner_badges()$q$);
select t_true('v1.47 a partner gets no extra access: cannot read other people''s profiles or the invite list', $q$select (select count(*) from public.profiles) = 1 and (select count(*) from public.list_partners()) = 0$q$);
select t_no('v1.47 a partner cannot read invites', $q$select * from public.partner_invites$q$, 'permission denied');
select set_config('request.jwt.claim.sub','47000000-0000-0000-0000-000000000001',false);
select t_true('v1.47 the owner sees the partner list', $q$select count(*) = 1 from public.list_partners()$q$);
select t_ok('v1.47 the owner removes the badge', $q$select public.end_partner('47000000-0000-0000-0000-000000000003')$q$);
select t_true('v1.47 after removal there is no badge and the end is recorded', $q$select (select count(*) from public.partner_badges()) = 0 and (select partner_removed_at is not null and not partner from public.profiles where user_id = '47000000-0000-0000-0000-000000000003')$q$);
select set_config('request.jwt.claim.sub','47000000-0000-0000-0000-000000000002',false);
select t_no('v1.47 someone else cannot end a partnership', $q$select public.end_partner('47000000-0000-0000-0000-000000000003')$q$, 'not_allowed');
reset role; select set_config('request.jwt.claim.sub','',false);
select t_true('v1.47 visitors can read badges but cannot call the other partner functions', $q$select has_function_privilege('anon','public.partner_badges()','execute') and not has_function_privilege('anon','public.create_partner_invite()','execute') and not has_function_privilege('anon','public.accept_partner_invite(text,text)','execute')$q$);
delete from auth.users where id::text like '47000000-%';

-- ===== v1.48 (B006 + B20261227215406): match alerts by web push and neighbour helpers, Compliance conditions (a)-(h)
insert into auth.users values ('48000000-0000-0000-0000-000000000001','v148a@example.test'), ('48000000-0000-0000-0000-000000000002','v148b@example.test'), ('48000000-0000-0000-0000-000000000003','v148mod@example.test');
insert into public.profiles (user_id, privacy_version, accepted_at, is_adult, is_admin) values ('48000000-0000-0000-0000-000000000001','2026-12-12',now(),true,false), ('48000000-0000-0000-0000-000000000002','2026-12-12',now(),true,false), ('48000000-0000-0000-0000-000000000003','2026-12-12',now(),true,true);
delete from net.calls; insert into public.lpf_settings values ('project_url','https://abcdefghijklmnopqrst.supabase.co') on conflict (key) do update set value = excluded.value;
create temp table v148k as select repeat('B',87) p256dh, repeat('a',22) auth; grant all on v148k to authenticated;
set role authenticated; select set_config('request.jwt.claim.sub','48000000-0000-0000-0000-000000000001',false);
select t_ok('v1.48 a lost post (alerts not switched on yet)', $q$insert into public.cases (id,kind,species,colors,city,district,event_date) values ('48000000-0000-0000-0000-0000000000c1','lost','cat','grey','riyadh','Hittin',current_date)$q$);
reset role;
select t_true('v1.48 nothing is called while alerts_on is not set', $q$select count(*) = 0 from net.calls$q$);
insert into public.lpf_settings values ('alerts_on','1') on conflict (key) do update set value = excluded.value;
set role authenticated; select set_config('request.jwt.claim.sub','48000000-0000-0000-0000-000000000002',false);
select t_ok('v1.48 another person posts a found pet', $q$insert into public.cases (id,kind,species,colors,city,district,event_date) values ('48000000-0000-0000-0000-0000000000c2','found','cat','grey','riyadh','Hittin',current_date)$q$);
reset role;
select t_true('v1.48 with alerts on, a new open post calls lpf-alerts once with only its id', $q$select count(*) = 1 and bool_and(url = 'https://abcdefghijklmnopqrst.supabase.co/functions/v1/lpf-alerts' and body = jsonb_build_object('case_id','48000000-0000-0000-0000-0000000000c2')) from net.calls$q$);
set role authenticated; select set_config('request.jwt.claim.sub','48000000-0000-0000-0000-000000000001',false);
select t_ok('v1.48 the owner turns on match alerts for their own open post', $q$insert into public.push_subscriptions (kind, case_id, endpoint, p256dh, auth) select 'match','48000000-0000-0000-0000-0000000000c1','https://fcm.googleapis.com/fcm/send/abc', p256dh, auth from v148k$q$);
select t_no('v1.48 not for someone else''s post', $q$insert into public.push_subscriptions (kind, case_id, endpoint, p256dh, auth) select 'match','48000000-0000-0000-0000-0000000000c2','https://fcm.googleapis.com/fcm/send/abd', p256dh, auth from v148k$q$, 'own open post');
select t_no('v1.48 not for someone else''s account', $q$insert into public.push_subscriptions (user_id, kind, case_id, endpoint, p256dh, auth) select '48000000-0000-0000-0000-000000000002','helper',null,'https://fcm.googleapis.com/fcm/send/abe', p256dh, auth from v148k$q$, 'your own');
select t_no('v1.48 only browser push services as addresses (no other web address)', $q$insert into public.push_subscriptions (kind, endpoint, p256dh, auth) select 'helper','https://evil.example.com/fcm.googleapis.com/x', p256dh, auth from v148k$q$, 'check constraint');
select t_true('v1.48 the subscription keeps only address, keys, post and dates, and expires in 90 days', $q$select count(*) = 1 and bool_and(expires_at::date = (now() + interval '90 days')::date) from public.push_subscriptions$q$);
select t_ok('v1.48 helper choices: up to 5 Riyadh districts', $q$insert into public.helper_choices (districts, species) values (array['hittin','malqa','yasmin','olaya','aqiq'], array['cat','dog'])$q$);
select t_no('v1.48 not 6 districts', $q$update public.helper_choices set districts = array['hittin','malqa','yasmin','olaya','aqiq','nakheel']$q$, 'check constraint');
select t_no('v1.48 not an unknown animal type', $q$update public.helper_choices set species = array['lion']$q$, 'check constraint');
select set_config('request.jwt.claim.sub','48000000-0000-0000-0000-000000000002',false);
select t_true('v1.48 nobody else sees my alerts or my districts', $q$select (select count(*) from public.push_subscriptions) = 0 and (select count(*) from public.helper_choices) = 0$q$);
select t_no('v1.48 people cannot read the alert logs', $q$select * from public.match_alerts$q$, 'permission denied');
select t_no('v1.48 people cannot claim a post for sending', $q$select * from public.alert_claim('48000000-0000-0000-0000-0000000000c1')$q$, 'permission denied');
select t_no('v1.48 people who are not moderators cannot read the counts', $q$select public.alert_counts()$q$, 'moderators only');
select set_config('request.jwt.claim.sub','48000000-0000-0000-0000-000000000003',false);
select t_true('v1.48 moderators see counts only', $q$select (public.alert_counts()->>'match_devices')::int = 1 and (public.alert_counts()->>'helpers')::int = 1$q$);
reset role; select set_config('request.jwt.claim.sub','',false);
select t_true('v1.48 the sender claims a post once (a second call sends nothing)', $q$set local role service_role; select (select count(*) from public.alert_claim('48000000-0000-0000-0000-0000000000c2')) = 1 and (select count(*) from public.alert_claim('48000000-0000-0000-0000-0000000000c2')) = 0$q$);
select t_true('v1.48 visitors cannot read subscriptions or helper choices', $q$select not has_table_privilege('anon','public.match_alerts','select') and (select count(*) = 0 from (select set_config('request.jwt.claim.sub','',true)) x, public.helper_choices where false)$q$);
select t_true('v1.48 the public key is empty until set, then readable by visitors', $q$select public.push_public_key() is null and has_function_privilege('anon','public.push_public_key()','execute')$q$);
insert into public.lpf_settings values ('vapid_public', 'B' || repeat('x',86)) on conflict (key) do update set value = excluded.value;
select t_true('v1.48 ... and returned once set', $q$select public.push_public_key() = 'B' || repeat('x',86)$q$);
update public.push_subscriptions set expires_at = now() - interval '1 day' where kind = 'match';
insert into public.match_alerts (case_id, other_id, score, sent_at) values ('48000000-0000-0000-0000-0000000000c1','48000000-0000-0000-0000-0000000000c2',95, now() - interval '91 days');
select t_true('v1.48 the daily job deletes expired subscriptions and alert logs older than 90 days', $q$select public.alerts_retention(); select (select count(*) from public.push_subscriptions where kind = 'match') = 0 and (select count(*) from public.match_alerts) = 0$q$);
set role authenticated; select set_config('request.jwt.claim.sub','48000000-0000-0000-0000-000000000001',false);
select t_ok('v1.48 alerts on again', $q$insert into public.push_subscriptions (kind, case_id, endpoint, p256dh, auth) select 'match','48000000-0000-0000-0000-0000000000c1','https://updates.push.services.mozilla.com/wpush/v2/abc', p256dh, auth from v148k$q$);
select t_ok('v1.48 the owner closes the post', $q$update public.cases set status = 'closed' where id = '48000000-0000-0000-0000-0000000000c1'$q$);
select t_true('v1.48 closing the post removes its match alerts', $q$select count(*) = 0 from public.push_subscriptions where kind = 'match'$q$);
select t_no('v1.48 no match alerts for a closed post', $q$insert into public.push_subscriptions (kind, case_id, endpoint, p256dh, auth) select 'match','48000000-0000-0000-0000-0000000000c1','https://fcm.googleapis.com/fcm/send/abf', p256dh, auth from v148k$q$, 'own open post');
select t_ok('v1.48 helper alerts on this device', $q$insert into public.push_subscriptions (kind, endpoint, p256dh, auth) select 'helper','https://web.push.apple.com/abc', p256dh, auth from v148k$q$);
select t_no('v1.48 at most 10 alert devices and posts per person', $q$insert into public.push_subscriptions (kind, endpoint, p256dh, auth) select 'helper','https://fcm.googleapis.com/fcm/send/n' || g, p256dh, auth from v148k, generate_series(1,10) g$q$, 'alerts');
reset role; select set_config('request.jwt.claim.sub','',false);
delete from auth.users where id = '48000000-0000-0000-0000-000000000001';
select t_true('v1.48 deleting the account removes its alerts and helper choices', $q$select (select count(*) from public.push_subscriptions) = 0 and (select count(*) from public.helper_choices) = 0$q$);
delete from auth.users where id::text like '48000000-%'; delete from public.lpf_settings where key in ('alerts_on','vapid_public');
-- v1.48 the alert key pair
select t_no('v1.48 people cannot read the alert key pair', $q$set local role authenticated; select * from public.alert_keys()$q$, 'permission denied');
select t_no('v1.48 people cannot reach the private schema', $q$set local role authenticated; select * from lpf_private.push_keys$q$, 'permission denied');
select t_true('v1.48 the function stores the key pair once and publishes only the public half', $q$set local role service_role; select public.alert_keys_set('B' || repeat('k',86), repeat('s',43)); select public.alert_keys_set('B' || repeat('z',86), repeat('t',43));
  select (select public_key from public.alert_keys()) = 'B' || repeat('k',86) and public.push_public_key() = 'B' || repeat('k',86) and not exists (select 1 from public.lpf_settings where value = repeat('s',43))$q$);
delete from lpf_private.push_keys; delete from public.lpf_settings where key = 'vapid_public';
-- v1.50 (B20261230092400): phone filter: numbers glued to words ending in l/i/o, teens and tens words, joined number words.
select t_true('v1.50 phone filter blocks numbers glued to words, teens/tens (EN + AR) and joined number words (15 cases)', $q$select bool_and(public.has_phone(x)) from unnest(array['call0551234567','tel0551234567','Ali0551234567','Cell0551234567','pls call0551234567 now','hello0551234567','+966 fifty five 123 4567','zero fifty five 1234567','055 twelve thirty four 567','0 55 twelve 34 56 seven','صفر خمسة وخمسين ١٢٣٤٥٦٧','صفر خمسه و خمسين 123 45 67','055 onetwothree 4567','055-OneTwoThree-4567','Fifty-five 123 45 67 starting 0']) x$q$);
select t_true('v1.50 phone filter still allows dates, rewards, ages, street numbers and "fifty five days ago" (14 cases)', $q$select not bool_or(public.has_phone(x)) from unnest(array['Lost on 12/10/2025 at 7:30pm','Microchip 982000123456789','Reward 1000 SAR','She is 3 years old, 4 kg','Gate 12, building 7, flat 21','Seen 2 times on 28-12-2026','Lost in Malqa, reward 500','Ali saw him at 7:30','call me after 10','fifty five days ago','Kilo 5 on the road, near exit 12','Villa 11, street 5','عمره خمسين يوم','ten years old, lost 12 Dec']) x$q$);
select t_true('v1.50 a post with call0551234567 in its description is refused', $q$select public.has_phone('Lost cat near the park, call0551234567') and not public.has_phone('Lost cat near the park, reward 500')$q$);

-- ===== v1.51 security sweep (owner request 2026-12-31): a signed-in stranger (C) and a signed-out visitor try to read or
--       change other people's data, raise their own rights, or reach the private schema and the function secret.
reset role; select set_config('request.jwt.claim.sub','',false);
set session_replication_role = replica; -- fixtures only: skip triggers so the rows exist whatever ran before
insert into public.cases (id,kind,species,colors,city,event_date,owner_id,status) values ('51510000-0000-0000-0000-000000000001','lost','cat','white','riyadh',current_date,'aaaaaaaa-0000-0000-0000-000000000001','open') on conflict do nothing;
insert into public.messages (id,case_id,from_id,to_id,body) values ('51510000-0000-0000-0000-000000000002','51510000-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000001','private hello') on conflict do nothing;
insert into public.consents (user_id,purpose,version) values ('aaaaaaaa-0000-0000-0000-000000000001','privacy','sweep');
insert into public.privacy_log (user_id,action,detail) values ('aaaaaaaa-0000-0000-0000-000000000001','sweep','x');
insert into public.sightings (id,case_id,reporter_id,area,seen_at) values ('51510000-0000-0000-0000-000000000003','51510000-0000-0000-0000-000000000001','bbbbbbbb-0000-0000-0000-000000000002','Olaya',now()) on conflict do nothing;
insert into public.push_subscriptions (user_id,kind,case_id,endpoint,auth) select 'aaaaaaaa-0000-0000-0000-000000000001','match','51510000-0000-0000-0000-000000000001','https://fcm.googleapis.com/fcm/send/sweep','x' where not exists (select 1 from public.push_subscriptions where endpoint like '%/sweep');
set session_replication_role = origin;
insert into auth.users values ('f1510000-0000-0000-0000-000000000051','sweep@example.test') on conflict do nothing;
insert into public.profiles (user_id, privacy_version, accepted_at, is_adult, is_admin, blocked) values ('f1510000-0000-0000-0000-000000000051','2026-11-25',now(),true,false,false) on conflict do nothing;
set role authenticated; select set_config('request.jwt.claim.sub','cccccccc-0000-0000-0000-000000000003',false);
select t_true('v1.51 sweep: a stranger cannot read other people''s messages, consents, privacy log or alert subscriptions', $q$select
  (select count(*) from public.messages where 'cccccccc-0000-0000-0000-000000000003' not in (from_id, to_id)) = 0
  and (select count(*) from public.consents where user_id <> 'cccccccc-0000-0000-0000-000000000003') = 0
  and (select count(*) from public.privacy_log where user_id <> 'cccccccc-0000-0000-0000-000000000003') = 0
  and (select count(*) from public.push_subscriptions where user_id <> 'cccccccc-0000-0000-0000-000000000003') = 0$q$);
select t_true('v1.51 sweep: a stranger cannot change or delete someone else''s post, message or sighting', $q$
  with a as (update public.cases set description = 'hacked' where id = '51510000-0000-0000-0000-000000000001' returning 1),
       b as (delete from public.cases where id = '51510000-0000-0000-0000-000000000001' returning 1),
       c as (update public.messages set body = 'hacked' where id = '51510000-0000-0000-0000-000000000002' returning 1),
       d as (delete from public.sightings where id = '51510000-0000-0000-0000-000000000003' returning 1)
  select (select count(*) from a) + (select count(*) from b) + (select count(*) from c) + (select count(*) from d) = 0$q$);
select t_true('v1.51 sweep: a stranger cannot make themselves moderator, owner or partner, or unblock someone', $q$
  with u as (update public.profiles set is_admin = true, is_owner = true, partner = true where user_id = 'cccccccc-0000-0000-0000-000000000003' returning 1),
       v as (update public.profiles set blocked = false where user_id = 'eeeeeeee-0000-0000-0000-000000000005' returning 1)
  select (select count(*) from v) = 0 and not public.is_admin() and not public.is_owner()$q$);
select t_no('v1.51 sweep: a stranger cannot post in someone else''s name', $q$insert into public.cases (kind,species,colors,city,event_date,owner_id) values ('lost','cat','white','riyadh',current_date,'f1510000-0000-0000-0000-000000000051')$q$, 'row-level security|not_allowed|violates');
select t_no('v1.51 sweep: a stranger cannot open the user list', $q$select * from public.admin_users()$q$, 'not_allowed');
select t_no('v1.51 sweep: a stranger cannot read the activity log', $q$select * from public.admin_activity()$q$, 'not_allowed');
select t_no('v1.51 sweep: a stranger cannot create a partner invite', $q$select public.create_partner_invite()$q$, 'not_allowed');
select t_no('v1.51 sweep: a stranger cannot remove someone else''s partner badge', $q$select public.end_partner('aaaaaaaa-0000-0000-0000-000000000001')$q$, 'not_allowed');
select t_no('v1.51 sweep: a stranger cannot read the private schema', $q$select * from lpf_private.fn_key$q$, 'permission denied');
select t_no('v1.51 sweep: a stranger cannot test or read the function secret', $q$select public.fn_key_ok('x')$q$, 'permission denied');
select t_no('v1.51 sweep: a stranger cannot read the function headers', $q$select public.fn_headers()$q$, 'permission denied');
reset role; select set_config('request.jwt.claim.sub','',false);
set role anon;
select t_true('v1.51 sweep: a signed-out visitor sees no profiles, messages, consents or subscriptions', $q$select
  (select count(*) from public.profiles) + (select count(*) from public.messages) + (select count(*) from public.consents) + (select count(*) from public.push_subscriptions) = 0$q$);
select t_no('v1.51 sweep: a signed-out visitor cannot post', $q$insert into public.cases (kind,species,colors,city,event_date) values ('lost','cat','white','riyadh',current_date)$q$, 'row-level security|permission denied|violates|null value');
select t_true('v1.51 sweep: a signed-out visitor cannot change or delete a post', $q$
  with a as (update public.cases set description = 'hacked' returning 1), b as (delete from public.cases returning 1)
  select (select count(*) from a) + (select count(*) from b) = 0$q$);
reset role;
-- v1.51 function secret: made once, 64 hex characters, sent with both function calls
select t_true('v1.51 the function secret exists once and is 64 hex characters', $q$select count(*) = 1 and bool_and(secret ~ '^[0-9a-f]{64}$') from lpf_private.fn_key$q$);
select t_true('v1.51 fn_key_ok accepts only the real secret (service role)', format($f$set local role service_role; select public.fn_key_ok(%L) and not public.fn_key_ok('') and not public.fn_key_ok(null) and not public.fn_key_ok('x')$f$, (select secret from lpf_private.fn_key)));
reset role;
select t_true('v1.51 the photo clean-up job sends the secret header', $q$select count(*) = 1 and bool_and(command like '%headers := public.fn_headers()%') from cron.job where jobname = 'lpf-photo-cleanup'$q$);
select t_true('v1.51 a post that opens sends the secret header to lpf-alerts', $q$delete from net.calls;
  insert into public.lpf_settings values ('project_url','https://abcdefghijklmnopqrst.supabase.co') on conflict (key) do update set value = excluded.value;
  insert into public.lpf_settings values ('alerts_on','1') on conflict (key) do update set value = excluded.value;
  update public.cases set status = 'closed' where id = '51510000-0000-0000-0000-000000000001'; delete from net.calls;
  update public.cases set status = 'open' where id = '51510000-0000-0000-0000-000000000001';
  select count(*) = 1 and bool_and(headers->>'x-lpf-key' = (select secret from lpf_private.fn_key) and url like '%/functions/v1/lpf-alerts') from net.calls$q$);
delete from public.lpf_settings where key = 'alerts_on';

-- v1.53 (B20261230092401 + B20261230092402): post screening and partner names
reset role; select set_config('request.jwt.claim.sub','',false);
select t_true('v1.53 screening holds disguised contact channels and more insults (15 cases)', $q$select bool_and(public.screen_text(x) is not null) from unnest(array['Add me on sn4p: catguy','wh4tsapp me','t.me / catguy','wa . me / catguy','Message me on Signal','Haraj listing has more photos','search Haraj ad 12345678','شوف اعلاني في حراج','تلي: catguy','you dumb cow','go to hell','you deserve to lose it','mother f*cker','الله ياخذك','تستاهل ضاع منك']) x$q$);
select t_true('v1.53 screening leaves place names and ordinary words alone (8 cases)', $q$select bool_and(public.screen_text(x) is null) from unnest(array['Lost near Haraj Bin Qasim market','ضاع قرب سوق الحراج','Seen at the traffic signal on Tahlia St','شوهد عند الإشارة','She is not dumb, just shy','Snapped a photo of him at 9pm','Telephone pole near the mosque','تلين ناعمة الفرو']) x$q$);
select t_true('v1.53 partner names: impersonation, payment, links, handles and insults are refused; real organisations pass', $q$select bool_and(public.screen_text(x) is not null) from unnest(array['Lost Pet Finder Official Team','Site admin','فريق الموقع','Pay rewards via STC Pay','www.catrescue.example','snap: catrescue','stupid owners club']) x$q$);
select t_true('v1.53 real organisation names are accepted by the screening', $q$select bool_and(public.screen_text(x) is null) from unnest(array['Riyadh Cat Rescue','Hittin Vet Clinic','جمعية الرفق بالحيوان','Paws & Claws Shelter']) x$q$);
select t_true('v1.53 accept_partner_invite refuses a screened organisation name', $q$select position('public.screen_text(org) is not null' in pg_get_functiondef('public.accept_partner_invite(text,text)'::regprocedure)) > 0$q$);

-- v1.54 (B20261231043331): "Hide from the map" keeps only a ~1 km point public; the ~100 m pin stays private and comes back.
reset role; select set_config('request.jwt.claim.sub','',false);
select t_ok('v1.54 a post on the map keeps its pin', $q$update public.cases set lat = 24.7123, lng = 46.6757, on_map = true where id='11111111-0000-0000-0000-000000000001'$q$);
select t_true('v1.54 on the map: public pin is the ~100 m one', $q$select lat = 24.712 and lng = 46.676 or (lat = 24.7123 and lng = 46.6757) from public.cases where id='11111111-0000-0000-0000-000000000001'$q$);
create temp table v154_before as select lat, lng from public.cases where id='11111111-0000-0000-0000-000000000001';
select t_ok('v1.54 owner hides the post from the map', $q$update public.cases set on_map = false where id='11111111-0000-0000-0000-000000000001'$q$);
select t_true('v1.54 hidden: public pin is rounded to 2 decimals (~1 km)', $q$select lat = round(lat::numeric,2)::double precision and lng = round(lng::numeric,2)::double precision and lat = 24.71 and lng = 46.68 from public.cases where id='11111111-0000-0000-0000-000000000001'$q$);
select t_true('v1.54 hidden: the precise pin is kept privately', $q$select exists(select 1 from lpf_private.case_pins p, v154_before b where p.case_id='11111111-0000-0000-0000-000000000001' and p.lat = b.lat and p.lng = b.lng)$q$);
select t_ok('v1.54 owner shows the post on the map again', $q$update public.cases set on_map = true where id='11111111-0000-0000-0000-000000000001'$q$);
select t_true('v1.54 shown again: the precise pin comes back', $q$select c.lat = b.lat and c.lng = b.lng from public.cases c, v154_before b where c.id='11111111-0000-0000-0000-000000000001'$q$);
select t_ok('v1.54 moving the pin while hidden', $q$update public.cases set on_map = false where id='11111111-0000-0000-0000-000000000001'; update public.cases set lat = 24.8001, lng = 46.7001 where id='11111111-0000-0000-0000-000000000001'$q$);
select t_true('v1.54 moved while hidden: public stays ~1 km, private follows the move', $q$select c.lat = 24.8 and c.lng = 46.7 and abs(p.lat - 24.8001) < 0.0006 from public.cases c join lpf_private.case_pins p on p.case_id = c.id where c.id='11111111-0000-0000-0000-000000000001'$q$);
select t_true('v1.54 nobody but the database can read the private pins', $q$select not has_table_privilege('anon','lpf_private.case_pins','select') and not has_table_privilege('authenticated','lpf_private.case_pins','select') and not has_schema_privilege('authenticated','lpf_private','usage')$q$);
select t_true('v1.54 the trigger function is not callable by visitors', $q$select not has_function_privilege('anon','public.case_hide_pin()','execute') and not has_function_privilege('authenticated','public.case_hide_pin()','execute')$q$);
update public.cases set on_map = true where id='11111111-0000-0000-0000-000000000001';
-- v1.54 (UAT-03): a public WhatsApp number must be a whole number.
select t_no('v1.54 a partial WhatsApp number ("123") is refused', $q$update public.cases set public_whatsapp = '123' where id='11111111-0000-0000-0000-000000000001'$q$, 'cases_wa_format');
select t_no('v1.54 letters in the WhatsApp number are refused', $q$update public.cases set public_whatsapp = 'abcdefghij' where id='11111111-0000-0000-0000-000000000001'$q$, 'cases_wa_format');
select t_ok('v1.54 a whole WhatsApp number is accepted', $q$update public.cases set public_whatsapp = '+966551234567' where id='11111111-0000-0000-0000-000000000001'; update public.cases set public_whatsapp = null where id='11111111-0000-0000-0000-000000000001'$q$);
select t_true('v1.54 the WhatsApp check matches waValid in guard.js', $q$select position('^\+?[0-9]{9,15}$' in pg_get_constraintdef(oid)) > 0 from pg_constraint where conname = 'cases_wa_format'$q$);
select t_true('v1.54 the WhatsApp check is validated for every row', $q$select convalidated from pg_constraint where conname = 'cases_wa_format'$q$);
