-- LOCAL ONLY. Members list power-ups (20261229000006_members_list_power_ups.sql), on the REAL schema.
-- Build the DB with tools/local-dev-stack/apply.sh (SKIP_SEED=1 is enough), then:
--   psql -d ninth_round_local -f supabase/tests/members_list/members_list_tests.sql
-- Every line prints PASS/FAIL. Creates its own branches, staff and members; never touches real data.
\set ON_ERROR_STOP on
\pset tuples_only on
\set su     'reset role; select set_config(''request.jwt.claims'','''',false);'
\set rec    'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"b0a70000-0000-4000-8000-00000000000c"}'',false); set role authenticated;'
\set mgr    'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"b0a70000-0000-4000-8000-00000000000d"}'',false); set role authenticated;'
\set sadmin 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"b0a70000-0000-4000-8000-00000000000f"}'',false); set role authenticated;'
\set salesA 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"b0a70000-0000-4000-8000-00000000000a"}'',false); set role authenticated;'
\set salesB 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"b0a70000-0000-4000-8000-00000000000b"}'',false); set role authenticated;'
\set recB   'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"b0a70000-0000-4000-8000-00000000001c"}'',false); set role authenticated;'
:su
create schema if not exists st;
grant usage on schema st to authenticated;
create or replace function st.eq(id text, label text, got text, want text) returns text language sql as
  $$ select case when got is not distinct from want then 'PASS  ' else 'FAIL  ' end || id || ' ' || label
            || case when got is distinct from want then ' (got ' || coalesce(got,'NULL') || ', want ' || coalesce(want,'NULL') || ')' else '' end $$;
create or replace function st.err_has(got text, want text) returns text language sql as
  $$ select case when got like 'ERR: %' and strpos(got, want) > 0 then 'ok' else 'unexpected: ' || got end $$;
create or replace function st.try(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return 'ERR: ' || sqlerrm; end $$;
grant execute on all functions in schema st to authenticated;

insert into public.branches (id, name) values ('b0a70000-0000-4000-8000-0000000000b1', 'List test branch A'),
  ('b0a70000-0000-4000-8000-0000000000b2', 'List test branch B') on conflict do nothing;
insert into auth.users (id, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
select v.id::uuid, v.email, 'x', '{}'::jsonb, now(), now()
from (values ('b0a70000-0000-4000-8000-00000000000a', 'list-sa@test.local'), ('b0a70000-0000-4000-8000-00000000000b', 'list-sb@test.local'),
             ('b0a70000-0000-4000-8000-00000000000c', 'list-rec@test.local'), ('b0a70000-0000-4000-8000-00000000000d', 'list-mgr@test.local'),
             ('b0a70000-0000-4000-8000-00000000000f', 'list-admin@test.local'), ('b0a70000-0000-4000-8000-00000000001c', 'list-rec-b@test.local')) v(id, email)
on conflict do nothing;
insert into public.profiles (id, role, branch_id, full_name) values
  ('b0a70000-0000-4000-8000-00000000000a', 'sales_employee', 'b0a70000-0000-4000-8000-0000000000b1', 'List Sales A'),
  ('b0a70000-0000-4000-8000-00000000000b', 'sales_employee', 'b0a70000-0000-4000-8000-0000000000b1', 'List Sales B'),
  ('b0a70000-0000-4000-8000-00000000000c', 'reception',      'b0a70000-0000-4000-8000-0000000000b1', 'List Reception'),
  ('b0a70000-0000-4000-8000-00000000000d', 'branch_manager', 'b0a70000-0000-4000-8000-0000000000b1', 'List Manager'),
  ('b0a70000-0000-4000-8000-00000000000f', 'super_admin',    null,                                   'List Super Admin'),
  ('b0a70000-0000-4000-8000-00000000001c', 'reception',      'b0a70000-0000-4000-8000-0000000000b2', 'List Reception B')
  on conflict (id) do update set role = excluded.role, branch_id = excluded.branch_id, full_name = excluded.full_name, is_active = true;
insert into public.membership_types (id, name, duration_days, price) values ('b0a70000-0000-4000-8000-0000000000f1', 'List test month', 30, 1600),
  ('b0a70000-0000-4000-8000-0000000000f2', 'List test PT', 30, 2000) on conflict do nothing;


:su
insert into auth.users (id, email, encrypted_password, raw_user_meta_data, created_at, updated_at) values
  ('b0a70000-0000-4000-8000-00000000000e', 'list-coach@test.local', 'x', '{}'::jsonb, now(), now()),
  ('b0a70000-0000-4000-8000-0000000000a1', 'list-app1@test.local', 'x', '{}'::jsonb, now(), now()),
  ('b0a70000-0000-4000-8000-0000000000a2', 'list-app2@test.local', 'x', '{}'::jsonb, now(), now())
  on conflict do nothing;
insert into public.profiles (id, role, branch_id, full_name) values
  ('b0a70000-0000-4000-8000-00000000000e', 'coach', 'b0a70000-0000-4000-8000-0000000000b1', 'List Coach'),
  ('b0a70000-0000-4000-8000-0000000000a1', 'member', 'b0a70000-0000-4000-8000-0000000000b1', 'List App One'),
  ('b0a70000-0000-4000-8000-0000000000a2', 'member', 'b0a70000-0000-4000-8000-0000000000b1', 'List App Two')
  on conflict (id) do update set role = excluded.role, branch_id = excluded.branch_id, is_active = true;
\set coach 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"b0a70000-0000-4000-8000-00000000000e"}'',false); set role authenticated;'
insert into public.push_tokens (profile_id, expo_push_token, is_active) values
  ('b0a70000-0000-4000-8000-0000000000a1', 'ExponentPushToken[list-1]', true),
  ('b0a70000-0000-4000-8000-0000000000a2', 'ExponentPushToken[list-2]', false);
-- 35 members in branch A (two linked to the app, one with an active token), one in branch B
insert into public.members (id, branch_id, full_name, phone, linked_profile_id)
select ('b0a70000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'b0a70000-0000-4000-8000-0000000000b1', 'List Member ' || g, '0106' || lpad(g::text, 7, '0'),
       case g when 1 then 'b0a70000-0000-4000-8000-0000000000a1'::uuid when 2 then 'b0a70000-0000-4000-8000-0000000000a2'::uuid end
  from generate_series(1, 35) g;
insert into public.members (id, branch_id, full_name, phone) values ('b0a70000-0000-4000-8000-000000009999', 'b0a70000-0000-4000-8000-0000000000b2', 'List Other', '01069999999');
insert into public.leads (id, branch_id, full_name, phone, source, status, converted_member_id, converted_at) values
  ('b0a70000-0000-4000-8000-0000000000c1', 'b0a70000-0000-4000-8000-0000000000b1', 'List Member 3', '01060000003', 'facebook', 'converted', 'b0a70000-0000-4000-8000-000000000003', now());

-- L1-L6: single and queued WhatsApp
:rec
select st.eq('L1', 'reception logs a single-row WhatsApp', st.try($q$select public.log_member_contact('b0a70000-0000-4000-8000-000000000003','whatsapp','expiring_soon','Hi Member, your membership ends soon')$q$), 'ok');
select st.eq('L1b', 'reception cannot run a bulk queue', st.err_has(st.try($q$select public.log_member_contact('b0a70000-0000-4000-8000-000000000004','whatsapp','offer','Offer',gen_random_uuid())$q$), 'NOT_AUTHORIZED'), 'ok');
select st.eq('L1c', 'reception cannot message another branch', st.err_has(st.try($q$select public.log_member_contact('b0a70000-0000-4000-8000-000000009999','whatsapp',null,'Hi')$q$), 'NOT_AUTHORIZED'), 'ok');
select st.eq('L1d', 'an empty message is refused', st.err_has(st.try($q$select public.log_member_contact('b0a70000-0000-4000-8000-000000000003','whatsapp',null,'  ')$q$), 'INVALID_MESSAGE'), 'ok');
select st.eq('L1e', 'push is not logged this way', st.err_has(st.try($q$select public.log_member_contact('b0a70000-0000-4000-8000-000000000003','push',null,'Hi')$q$), 'INVALID_CHANNEL'), 'ok');
:su
select st.eq('L2', 'the converted lead got a whatsapp activity', (select kind || ' ' || (detail->>'template_key') from public.lead_activities where lead_id='b0a70000-0000-4000-8000-0000000000c1' and kind='whatsapp'), 'whatsapp expiring_soon');
select gen_random_uuid() as batch \gset
:salesA
select st.eq('L3', 'sales finishes a 30-member WhatsApp queue', (select count(*)::text from generate_series(5, 34) g, lateral (select public.log_member_contact(('b0a70000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid, 'whatsapp', 'we_miss_you', 'We miss you, member ' || g, :'batch'::uuid)) x), '30');
:su
select st.eq('L3b', '30 log rows for that queue', (select count(*)::text from public.member_contact_log where batch_id = :'batch'::uuid), '30');
select st.eq('L3c', '31 audit rows for WhatsApp sends', (select count(*)::text from public.admin_audit_log where action='member_contact'), '31');
:salesB
select st.eq('L4', 'another seller cannot add to that queue', st.err_has(st.try($q$select public.log_member_contact('b0a70000-0000-4000-8000-000000000035','whatsapp',null,'Hi','$q$ || :'batch' || $q$')$q$), 'NOT_AUTHORIZED'), 'ok');
:su
insert into public.member_contact_log (member_id, branch_id, channel, message_text, batch_id, sent_by)
select 'b0a70000-0000-4000-8000-000000000001', 'b0a70000-0000-4000-8000-0000000000b1', 'whatsapp', 'x', :'batch'::uuid, 'b0a70000-0000-4000-8000-00000000000a' from generate_series(1, 170);
:salesA
select st.eq('L5', 'the 201st send of a queue is refused', st.err_has(st.try($q$select public.log_member_contact('b0a70000-0000-4000-8000-000000000035','whatsapp',null,'Hi','$q$ || :'batch' || $q$')$q$), 'BULK_LIMIT'), 'ok');
:coach
select st.eq('L6', 'coach cannot message', st.err_has(st.try($q$select public.log_member_contact('b0a70000-0000-4000-8000-000000000003','whatsapp',null,'Hi')$q$), 'NOT_AUTHORIZED'), 'ok');
select st.eq('L6b', 'coach cannot read the contact log', (select count(*)::text from public.member_contact_log), '0');
:rec
select st.eq('L6c', 'reception reads the branch contact log', (select (count(*) > 0)::text from public.member_contact_log), 'true');
:recB
select st.eq('L6d', 'reception of another branch reads none of it', (select count(*)::text from public.member_contact_log), '0');

-- L7-L9: notifications
:mgr
select st.eq('L7', 'reach: 1 of 3 (one active token, one inactive, one without the app)', (select total || ' ' || reachable from public.member_push_reach(array['b0a70000-0000-4000-8000-000000000001','b0a70000-0000-4000-8000-000000000002','b0a70000-0000-4000-8000-000000000003']::uuid[])), '3 1');
select st.eq('L7b', 'notify the same three', (select total || ' ' || reached from public.notify_members(array['b0a70000-0000-4000-8000-000000000001','b0a70000-0000-4000-8000-000000000002','b0a70000-0000-4000-8000-000000000003']::uuid[], 'New class', 'Boxing at 7 tonight')), '3 1');
:su
select st.eq('L7c', 'one in-app notification and one push log row', (select count(*) || ' ' || (select count(*) from public.member_contact_log where channel='push') from public.notifications where profile_id='b0a70000-0000-4000-8000-0000000000a1'), '1 1');
select st.eq('L7d', 'notify is audited with the counts', (select (after->>'total') || ' ' || (after->>'reached') from public.admin_audit_log where action='notify_members'), '3 1');
:mgr
select st.eq('L8', 'notify refuses a member of another branch', st.err_has(st.try($q$select * from public.notify_members(array['b0a70000-0000-4000-8000-000000009999']::uuid[], 'T', 'B')$q$), 'NOT_AUTHORIZED'), 'ok');
select st.eq('L8b', 'notify refuses more than 200', st.err_has(st.try($q$select * from public.notify_members(array(select gen_random_uuid() from generate_series(1,201)), 'T', 'B')$q$), 'BULK_LIMIT'), 'ok');
:rec
select st.eq('L9', 'reception cannot notify', st.err_has(st.try($q$select * from public.notify_members(array['b0a70000-0000-4000-8000-000000000001']::uuid[], 'T', 'B')$q$), 'NOT_AUTHORIZED'), 'ok');
select st.eq('L9b', 'reception cannot check reach', st.err_has(st.try($q$select * from public.member_push_reach(array['b0a70000-0000-4000-8000-000000000001']::uuid[])$q$), 'NOT_AUTHORIZED'), 'ok');

-- L10-L12: saved segments
:salesA
select st.eq('L10', 'sales saves a segment', st.try($q$select public.save_member_segment('Expired 30-60 days, boxing', '{"status":"Expired","program":"boxing"}')$q$), 'ok');
select st.eq('L10b', 'saving the same name updates it', st.try($q$select public.save_member_segment('Expired 30-60 days, boxing', '{"status":"Expired"}')$q$), 'ok');
select st.eq('L10c', 'one segment, new filters', (select count(*) || ' ' || max(filters->>'status') || ' ' || coalesce(max(filters->>'program'), 'none') from public.saved_member_segments), '1 Expired none');
:salesB
select st.eq('L11', 'another seller does not see it', (select count(*)::text from public.saved_member_segments), '0');
select st.eq('L11b', 'and cannot delete it', st.err_has(st.try($q$select public.delete_member_segment((select id from public.saved_member_segments limit 1))$q$), 'SEGMENT_NOT_FOUND'), 'ok');
:mgr
select st.eq('L12', 'the branch manager sees it', (select count(*)::text from public.saved_member_segments), '1');
select st.eq('L12b', 'and can delete it', st.try($q$select public.delete_member_segment((select id from public.saved_member_segments limit 1))$q$), 'ok');
:coach
select st.eq('L12c', 'coach cannot save segments', st.err_has(st.try($q$select public.save_member_segment('x', '{}')$q$), 'NOT_AUTHORIZED'), 'ok');
:su
select st.eq('L12d', 'segment saves and the delete are audited', (select count(*)::text from public.admin_audit_log where action in ('save_member_segment','delete_member_segment')), '3');
:rec
select st.eq('L13', 'direct inserts into the contact log are refused', st.err_has(st.try($q$insert into public.member_contact_log (member_id, branch_id, channel, message_text) values ('b0a70000-0000-4000-8000-000000000003','b0a70000-0000-4000-8000-0000000000b1','whatsapp','x')$q$), 'row-level security'), 'ok');
