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
