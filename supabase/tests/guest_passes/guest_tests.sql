-- LOCAL ONLY. Guest passes and guest check-in (20261229000002_guest_passes.sql), on the REAL schema.
-- Build the DB with tools/local-dev-stack/apply.sh (SKIP_SEED=1 is enough), then:
--   psql -d ninth_round_local -f supabase/tests/guest_passes/guest_tests.sql
-- Every line prints PASS/FAIL. Creates its own branches, staff, members and packages; never touches real data.
\set ON_ERROR_STOP on
\pset tuples_only on
\set su    'reset role; select set_config(''request.jwt.claims'','''',false);'
\set rec   'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"9e570000-0000-4000-8000-00000000000c"}'',false); set role authenticated;'
\set mgr   'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"9e570000-0000-4000-8000-00000000000d"}'',false); set role authenticated;'
\set salesA 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"9e570000-0000-4000-8000-00000000000a"}'',false); set role authenticated;'
\set salesB 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"9e570000-0000-4000-8000-00000000000b"}'',false); set role authenticated;'
\set coach 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"9e570000-0000-4000-8000-00000000000e"}'',false); set role authenticated;'
\set recB  'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"9e570000-0000-4000-8000-00000000001c"}'',false); set role authenticated;'
:su
create schema if not exists st;
grant usage on schema st to authenticated;
create or replace function st.eq(id text, label text, got text, want text) returns text language sql as
  $$ select case when got is not distinct from want then 'PASS  ' else 'FAIL  ' end || id || ' ' || label
            || case when got is distinct from want then ' (got ' || coalesce(got,'NULL') || ', want ' || coalesce(want,'NULL') || ')' else '' end $$;
create or replace function st.err_has(got text, want text) returns text language sql as
  $$ select case when got like 'ERR: %' and strpos(got, want) > 0 then 'ok' else got end $$;
create or replace function st.try(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return 'ERR: ' || sqlerrm; end $$;
grant execute on all functions in schema st to authenticated;

insert into public.branches (id, name) values ('9e570000-0000-4000-8000-0000000000b1', 'Guest test branch A'),
  ('9e570000-0000-4000-8000-0000000000b2', 'Guest test branch B') on conflict do nothing;
insert into auth.users (id, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
select v.id::uuid, v.email, 'x', '{}'::jsonb, now(), now()
from (values ('9e570000-0000-4000-8000-00000000000a', 'gst-sales-a@test.local'), ('9e570000-0000-4000-8000-00000000000b', 'gst-sales-b@test.local'),
             ('9e570000-0000-4000-8000-00000000000c', 'gst-rec@test.local'), ('9e570000-0000-4000-8000-00000000000d', 'gst-mgr@test.local'),
             ('9e570000-0000-4000-8000-00000000000e', 'gst-coach@test.local'), ('9e570000-0000-4000-8000-00000000001c', 'gst-rec-b@test.local')) v(id, email)
on conflict do nothing;
insert into public.profiles (id, role, branch_id, full_name) values
  ('9e570000-0000-4000-8000-00000000000a', 'sales_employee', '9e570000-0000-4000-8000-0000000000b1', 'Guest Sales A'),
  ('9e570000-0000-4000-8000-00000000000b', 'sales_employee', '9e570000-0000-4000-8000-0000000000b1', 'Guest Sales B'),
  ('9e570000-0000-4000-8000-00000000000c', 'reception',      '9e570000-0000-4000-8000-0000000000b1', 'Guest Reception'),
  ('9e570000-0000-4000-8000-00000000000d', 'branch_manager', '9e570000-0000-4000-8000-0000000000b1', 'Guest Manager'),
  ('9e570000-0000-4000-8000-00000000000e', 'coach',          '9e570000-0000-4000-8000-0000000000b1', 'Guest Coach'),
  ('9e570000-0000-4000-8000-00000000001c', 'reception',      '9e570000-0000-4000-8000-0000000000b2', 'Guest Reception B')
  on conflict (id) do update set role = excluded.role, branch_id = excluded.branch_id, full_name = excluded.full_name, is_active = true;
insert into public.membership_types (id, name, duration_days, price, guest_passes_included, freeze_days_allowed, freeze_times_allowed)
values ('9e570000-0000-4000-8000-0000000000f1', 'Guest test 3 months', 90, 4000, 2, 30, 2),
       ('9e570000-0000-4000-8000-0000000000f2', 'Guest test 1 month', 30, 1600, 0, 0, 0) on conflict do nothing;

-- Hosts: H1 sold by Sales B (2 passes), H2 (0 passes), H3 frozen, H4 expired
:rec
select st.eq('T1', 'register host 1 sold by Sales B', st.try($q$select public.register_membership('9e570000-0000-4000-8000-0000000000b1','Host One','01500000001','male',null,null,'9e570000-0000-4000-8000-0000000000f1','GST-1',4000,0,public.cairo_today(),'cash',null,p_sold_by=>'9e570000-0000-4000-8000-00000000000b')$q$), 'ok');
select st.eq('T1b', 'register host 2 (no passes)', st.try($q$select public.register_membership('9e570000-0000-4000-8000-0000000000b1','Host Two','01500000002','male',null,null,'9e570000-0000-4000-8000-0000000000f2','GST-2',1600,0,public.cairo_today(),'cash',null)$q$), 'ok');
select st.eq('T1c', 'register host 3', st.try($q$select public.register_membership('9e570000-0000-4000-8000-0000000000b1','Host Three','01500000003','male',null,null,'9e570000-0000-4000-8000-0000000000f1','GST-3',4000,0,public.cairo_today(),'cash',null)$q$), 'ok');
select st.eq('T1d', 'register host 4', st.try($q$select public.register_membership('9e570000-0000-4000-8000-0000000000b1','Host Four','01500000004','male',null,null,'9e570000-0000-4000-8000-0000000000f1','GST-4',4000,0,public.cairo_today() - 100,'cash',null)$q$), 'ok');
select st.eq('T1e', 'freeze host 3', st.try($q$select public.freeze_membership((select id from public.memberships where receipt_number='GST-3'), public.cairo_today(), 7, null)$q$), 'ok');
:su
select st.eq('T1f', 'passes copied from the package', (select guest_passes_total || '/' || guest_passes_used from public.memberships where receipt_number='GST-1'), '2/0');
create temp table h as select m.full_name, m.id from public.members m where m.phone like '015000000%';
grant select on h to authenticated;

-- G1: invite uses exactly one pass and creates exactly one lead, in one transaction
:rec
select st.eq('G1', 'reception checks in a guest of host 1', st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','member_invite','Guest Ahmed','010 1111 0001',(select id from h where full_name='Host One'),null)$q$), 'ok');
:su
select st.eq('G1b', 'one pass used', (select guest_passes_used::text from public.memberships where receipt_number='GST-1'), '1');
select st.eq('G1c', 'one lead, referral, referred by host, phone normalised',
  (select count(*) || ' ' || min(source::text) || ' ' || (min(referred_by_member_id::text) = (select id::text from h where full_name='Host One')) || ' ' || min(phone)
   from public.leads where phone = '01011110001'), '1 referral true 01011110001');
select st.eq('G1d', 'lead goes to the host''s seller (Sales B)', (select assigned_to::text from public.leads where phone='01011110001'), '9e570000-0000-4000-8000-00000000000b');
select st.eq('G1e', 'visit stored with E.164 phone and the lead', (select guest_phone || ' ' || (lead_id is not null) from public.guest_visits where guest_name='Guest Ahmed'), '+201011110001 true');
select st.eq('G1f', 'visit activity on the lead', (select count(*)::text from public.lead_activities a join public.leads l on l.id=a.lead_id where l.phone='01011110001' and a.kind='visit' and a.outcome='attended_visit'), '1');

-- G2: acceptance 4 — the guest is in the salesperson's follow-up list the same day
:salesB
select st.eq('G2', 'in Sales B worklist as due today', (select bucket from public.get_my_worklist() where phone='01011110001'), 'due_today');
select st.eq('G2b', 'Sales B sees the visit history of their lead', (select count(*)::text from public.guest_visits where guest_name='Guest Ahmed'), '1');
:salesA
select st.eq('G2c', 'Sales A does not see someone else''s guest visit', (select count(*)::text from public.guest_visits where guest_name='Guest Ahmed'), '0');

-- G3: the same guest again updates the same lead (no duplicate), second pass used
:rec
select st.eq('G3', 'same guest again', st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','member_invite','Guest Ahmed','+201011110001',(select id from h where full_name='Host One'),null)$q$), 'ok');
:su
select st.eq('G3b', 'still one lead, two visits, two passes used',
  (select (select count(*) from public.leads where phone='01011110001') || '/' || (select count(*) from public.guest_visits where guest_phone='+201011110001') || '/' || (select guest_passes_used from public.memberships where receipt_number='GST-1')), '1/2/2');

-- G4: acceptance 2 — 0 passes / frozen / expired hosts are refused with a clear reason
:rec
select st.eq('G4', 'host with passes used up', st.err_has(st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','member_invite','Guest Bassem','01011110002',(select id from h where full_name='Host One'),null)$q$), 'NO_GUEST_PASSES_LEFT'), 'ok');
select st.eq('G4b', 'host with 0 passes', st.err_has(st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','member_invite','Guest Bassem','01011110002',(select id from h where full_name='Host Two'),null)$q$), 'NO_GUEST_PASSES_LEFT'), 'ok');
select st.eq('G4c', 'frozen host', st.err_has(st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','member_invite','Guest Bassem','01011110002',(select id from h where full_name='Host Three'),null)$q$), 'HOST_FROZEN'), 'ok');
select st.eq('G4d', 'expired host', st.err_has(st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','member_invite','Guest Bassem','01011110002',(select id from h where full_name='Host Four'),null)$q$), 'HOST_NO_ACTIVE_MEMBERSHIP'), 'ok');
:su
select st.eq('G4e', 'refusals left nothing behind', (select count(*)::text from public.leads where phone='01011110002'), '0');

-- G5: acceptance 3 — one free trial per phone per 90 days
:rec
select st.eq('G5', 'free trial', st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','free_trial','Trial Mona','01211110003',null,null)$q$), 'ok');
select st.eq('G5b', 'second free trial refused', st.err_has(st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','free_trial','Trial Mona','01211110003',null,null)$q$), 'FREE_TRIAL_USED'), 'ok');
:recB
select st.eq('G5c', 'refused at another branch too', st.err_has(st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b2','free_trial','Trial Mona','01211110003',null,null)$q$), 'FREE_TRIAL_USED'), 'ok');
:su
update public.guest_visits set visit_day = public.cairo_today() - 91 where guest_phone = '+201211110003';
:rec
select st.eq('G5d', 'allowed again after 90 days', st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','free_trial','Trial Mona','01211110003',null,null)$q$), 'ok');
:su
select st.eq('G5e', 'trial lead is walk_in, assigned to the least-loaded salesperson (Sales A)', (select source::text || ' ' || assigned_to::text from public.leads where phone='01211110003'), 'walk_in 9e570000-0000-4000-8000-00000000000a');

-- G6: guards
:rec
select st.eq('G6', 'an active member cannot come as a guest', st.err_has(st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','free_trial','Host Two','01500000002',null,null)$q$), 'GUEST_IS_ACTIVE_MEMBER'), 'ok');
select st.eq('G6b', 'invalid phone', st.err_has(st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','free_trial','Guest X','12345',null,null)$q$), 'INVALID_PHONE'), 'ok');
select st.eq('G6c', 'invite needs a host', st.err_has(st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','member_invite','Guest X','01011110009',null,null)$q$), 'HOST_REQUIRED'), 'ok');
select st.eq('G6d', 'paid day pass, no host', st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','paid_day_pass','Day Pass Karim','01111110004',null,'paid 150 cash')$q$), 'ok');

-- G7: acceptance 5 — other branches can't read or write
:recB
select st.eq('G7', 'branch B cannot check in at branch A', st.err_has(st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','free_trial','Guest Y','01011110010',null,null)$q$), 'NOT_AUTHORIZED'), 'ok');
select st.eq('G7b', 'branch B cannot use a branch A host', st.err_has(st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b2','member_invite','Guest Y','01011110010',(select id from h where full_name='Host One'),null)$q$), 'NOT_AUTHORIZED'), 'ok');
select st.eq('G7c', 'branch B reads none of branch A''s visits', (select count(*)::text from public.guest_visits where branch_id='9e570000-0000-4000-8000-0000000000b1'), '0');
select st.eq('G7d', 'no direct insert', st.err_has(st.try($q$insert into public.guest_visits (branch_id, visit_type, guest_name, guest_phone) values ('9e570000-0000-4000-8000-0000000000b2','free_trial','Hack','+201011110011')$q$), 'permission denied'), 'ok');

-- G8: coach sees today's guests (read only); sales can't check guests in
:coach
select st.eq('G8', 'coach sees today''s guests', (select (count(*) >= 3)::text from public.guest_visits where branch_id='9e570000-0000-4000-8000-0000000000b1'), 'true');
select st.eq('G8b', 'coach cannot check a guest in', st.err_has(st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','free_trial','Guest Z','01011110012',null,null)$q$), 'NOT_AUTHORIZED'), 'ok');
:salesA
select st.eq('G8c', 'sales cannot check a guest in', st.err_has(st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','free_trial','Guest Z','01011110012',null,null)$q$), 'NOT_AUTHORIZED'), 'ok');

-- G9: pass counters locked; manager changes the total
:rec
select st.eq('G9', 'reception cannot reset passes used', st.err_has(st.try($q$update public.memberships set guest_passes_used = 0 where receipt_number='GST-1'$q$), 'GUEST_FIELDS_LOCKED'), 'ok');
select st.eq('G9b', 'reception cannot add passes', st.err_has(st.try($q$update public.memberships set guest_passes_total = 50 where receipt_number='GST-1'$q$), 'GUEST_PASSES_LOCKED'), 'ok');
:mgr
select st.eq('G9c', 'manager below used refused', st.err_has(st.try($q$select public.set_membership_guest_passes((select id from public.memberships where receipt_number='GST-1'), 1, null)$q$), 'INVALID_GUEST_PASSES'), 'ok');
select st.eq('G9d', 'manager gives 4 passes', st.try($q$select public.set_membership_guest_passes((select id from public.memberships where receipt_number='GST-1'), 4, 'loyal member')$q$), 'ok');

-- G10: conversion keeps guest_visit -> lead -> member; the report counts it per host
:salesB
select st.eq('G10', 'Sales B converts the guest', st.try($q$select * from public.convert_lead_to_member((select id from public.leads where phone='01011110001'),'9e570000-0000-4000-8000-0000000000f2','GST-C1',1600,0,public.cairo_today(),'cash',null)$q$), 'ok');
:mgr
select st.eq('G10b', 'report: visits / unique / converted this month',
  (select visits || '/' || unique_guests || '/' || converted from public.guest_visit_report('9e570000-0000-4000-8000-0000000000b1', public.cairo_today() - 30, public.cairo_today()) where month = date_trunc('month', public.cairo_today())::date),
  '4/3/1');
select st.eq('G10c', 'top host: Host One, 1 guest, 1 converted', (select host_name || ' ' || guests || ' ' || converted from public.guest_top_hosts('9e570000-0000-4000-8000-0000000000b1', public.cairo_today() - 30, public.cairo_today()) limit 1), 'Host One 1 1');
:rec
select st.eq('G10d', 'reception cannot read the report', st.err_has(st.try($q$select * from public.guest_visit_report('9e570000-0000-4000-8000-0000000000b1', public.cairo_today() - 30, public.cairo_today())$q$), 'NOT_AUTHORIZED'), 'ok');
:su
select st.eq('G11', 'audit rows for guest check-ins', (select (count(*) >= 5)::text from public.admin_audit_log where action = 'guest_check_in'), 'true');

-- G12: an existing UNASSIGNED lead. Production's trg_enforce_lead_assignment_rules lets only a manager or
-- super admin assign a lead to someone else, so reception's visit leaves it in the branch pool.
insert into public.leads (id, branch_id, full_name, phone, source, status) values
  ('9e570000-0000-4000-8000-0000000009a1', '9e570000-0000-4000-8000-0000000000b1', 'Pool Lead One', '01099990001', 'walk_in', 'new'),
  ('9e570000-0000-4000-8000-0000000009a2', '9e570000-0000-4000-8000-0000000000b1', 'Pool Lead Two', '01099990002', 'walk_in', 'new')
  on conflict do nothing;
:rec
select st.eq('G12', 'reception: visit for an existing unassigned lead works', st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','free_trial','Pool Lead One','01099990001',null,null)$q$), 'ok');
:mgr
select st.eq('G12b', 'manager: visit for an existing unassigned lead works', st.try($q$select * from public.check_in_guest('9e570000-0000-4000-8000-0000000000b1','free_trial','Pool Lead Two','01099990002',null,null)$q$), 'ok');
:su
select st.eq('G12c', 'reception left it unassigned; manager gave it to a salesperson',
  (select (select coalesce(assigned_to::text, 'none') from public.leads where id = '9e570000-0000-4000-8000-0000000009a1') || ' ' ||
          (select (assigned_to is not null)::text from public.leads where id = '9e570000-0000-4000-8000-0000000009a2')), 'none true');
