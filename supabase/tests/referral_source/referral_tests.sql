-- LOCAL ONLY. Member referral source (20261229000004_member_referral_source.sql), on the REAL schema.
-- Build the DB with tools/local-dev-stack/apply.sh (SKIP_SEED=1 is enough), then:
--   psql -d ninth_round_local -f supabase/tests/referral_source/referral_tests.sql
-- Every line prints PASS/FAIL. Creates its own branches, staff and packages; never touches real data.
\set ON_ERROR_STOP on
\pset tuples_only on
\set su     'reset role; select set_config(''request.jwt.claims'','''',false);'
\set rec    'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"7e5f4000-0000-4000-8000-00000000000c"}'',false); set role authenticated;'
\set mgr    'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"7e5f4000-0000-4000-8000-00000000000d"}'',false); set role authenticated;'
\set sadmin 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"7e5f4000-0000-4000-8000-00000000000f"}'',false); set role authenticated;'
\set salesA 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"7e5f4000-0000-4000-8000-00000000000a"}'',false); set role authenticated;'
\set salesB 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"7e5f4000-0000-4000-8000-00000000000b"}'',false); set role authenticated;'
\set recB   'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"7e5f4000-0000-4000-8000-00000000001c"}'',false); set role authenticated;'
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

insert into public.branches (id, name) values ('7e5f4000-0000-4000-8000-0000000000b1', 'Ref test branch A'),
  ('7e5f4000-0000-4000-8000-0000000000b2', 'Ref test branch B') on conflict do nothing;
insert into auth.users (id, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
select v.id::uuid, v.email, 'x', '{}'::jsonb, now(), now()
from (values ('7e5f4000-0000-4000-8000-00000000000a', 'ref-sa@test.local'), ('7e5f4000-0000-4000-8000-00000000000b', 'ref-sb@test.local'),
             ('7e5f4000-0000-4000-8000-00000000000c', 'ref-rec@test.local'), ('7e5f4000-0000-4000-8000-00000000000d', 'ref-mgr@test.local'),
             ('7e5f4000-0000-4000-8000-00000000000f', 'ref-admin@test.local'), ('7e5f4000-0000-4000-8000-00000000001c', 'ref-rec-b@test.local')) v(id, email)
on conflict do nothing;
insert into public.profiles (id, role, branch_id, full_name) values
  ('7e5f4000-0000-4000-8000-00000000000a', 'sales_employee', '7e5f4000-0000-4000-8000-0000000000b1', 'Ref Sales A'),
  ('7e5f4000-0000-4000-8000-00000000000b', 'sales_employee', '7e5f4000-0000-4000-8000-0000000000b1', 'Ref Sales B'),
  ('7e5f4000-0000-4000-8000-00000000000c', 'reception',      '7e5f4000-0000-4000-8000-0000000000b1', 'Ref Reception'),
  ('7e5f4000-0000-4000-8000-00000000000d', 'branch_manager', '7e5f4000-0000-4000-8000-0000000000b1', 'Ref Manager'),
  ('7e5f4000-0000-4000-8000-00000000000f', 'super_admin',    null,                                   'Ref Super Admin'),
  ('7e5f4000-0000-4000-8000-00000000001c', 'reception',      '7e5f4000-0000-4000-8000-0000000000b2', 'Ref Reception B')
  on conflict (id) do update set role = excluded.role, branch_id = excluded.branch_id, full_name = excluded.full_name, is_active = true;
insert into public.membership_types (id, name, duration_days, price) values ('7e5f4000-0000-4000-8000-0000000000f1', 'Ref test month', 30, 1600),
  ('7e5f4000-0000-4000-8000-0000000000f2', 'Ref test PT', 30, 2000) on conflict do nothing;

-- a coach in branch A
:su
insert into auth.users (id, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
values ('7e5f4000-0000-4000-8000-00000000000e', 'ref-coach@test.local', 'x', '{}'::jsonb, now(), now()) on conflict do nothing;
insert into public.profiles (id, role, branch_id, full_name) values
  ('7e5f4000-0000-4000-8000-00000000000e', 'coach', '7e5f4000-0000-4000-8000-0000000000b1', 'Ref Coach')
  on conflict (id) do update set role = excluded.role, branch_id = excluded.branch_id, is_active = true;
\set coach 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"7e5f4000-0000-4000-8000-00000000000e"}'',false); set role authenticated;'

-- R1-R6: Add Member
:rec
select st.eq('R1', 'new form without a source is refused', st.err_has(st.try($q$select public.register_membership('7e5f4000-0000-4000-8000-0000000000b1','Ref One','01030000001','male',null,null,'7e5f4000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_payments=>'[{"method":"cash","amount":1600}]')$q$), 'REFERRAL_SOURCE_REQUIRED'), 'ok');
select st.eq('R2', 'social media without a platform is refused', st.err_has(st.try($q$select public.register_membership('7e5f4000-0000-4000-8000-0000000000b1','Ref One','01030000001','male',null,null,'7e5f4000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_payments=>'[{"method":"cash","amount":1600}]',p_referral_source=>'social_media')$q$), 'REFERRAL_PLATFORM_REQUIRED'), 'ok');
select st.eq('R2b', 'an unknown source is refused', st.err_has(st.try($q$select public.register_membership('7e5f4000-0000-4000-8000-0000000000b1','Ref One','01030000001','male',null,null,'7e5f4000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_payments=>'[{"method":"cash","amount":1600}]',p_referral_source=>'billboard')$q$), 'INVALID_REFERRAL_SOURCE'), 'ok');
select st.eq('R3', 'social media + Instagram is saved', st.try($q$select public.register_membership('7e5f4000-0000-4000-8000-0000000000b1','Ref One','01030000001','male',null,null,'7e5f4000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_payments=>'[{"method":"cash","amount":1600}]',p_referral_source=>'social_media',p_referral_detail=>'Instagram')$q$), 'ok');
:su
select st.eq('R3b', 'stored as social_media / instagram', (select referral_source || ' ' || referral_detail from public.members where phone='01030000001'), 'social_media instagram');
:rec
select st.eq('R4', 'friend referred by Ref One', st.try($q$select public.register_membership('7e5f4000-0000-4000-8000-0000000000b1','Ref Two','01030000002','female',null,null,'7e5f4000-0000-4000-8000-0000000000f1','',1500,100,public.cairo_today(),'cash',null,p_payments=>'[{"method":"visa","amount":1000}]',p_referral_source=>'friend',p_referred_by_member_id=>(select id from public.members where phone='01030000001'))$q$), 'ok');
:su
select st.eq('R4b', 'stored with the referring member', (select m.referral_source || ' ' || r.full_name from public.members m join public.members r on r.id=m.referred_by_member_id where m.phone='01030000002'), 'friend Ref One');
insert into public.members (id, branch_id, full_name, phone) values ('7e5f4000-0000-4000-8000-000000000099', '7e5f4000-0000-4000-8000-0000000000b2', 'Ref Other Branch', '01030000099');
:rec
select st.eq('R5', 'a referrer from another branch is refused', st.err_has(st.try($q$select public.register_membership('7e5f4000-0000-4000-8000-0000000000b1','Ref Bad','01030000003','male',null,null,'7e5f4000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_payments=>'[{"method":"cash","amount":1600}]',p_referral_source=>'friend',p_referred_by_member_id=>'7e5f4000-0000-4000-8000-000000000099')$q$), 'INVALID_REFERRER'), 'ok');
:su
select st.eq('R5b', 'nothing was saved for the refused sale', (select count(*)::text from public.members where phone='01030000003'), '0');
:rec
select st.eq('R6', 'old call (typed receipt, no terms) still works without a source', st.try($q$select public.register_membership('7e5f4000-0000-4000-8000-0000000000b1','Ref Old','01030000004','male',null,null,'7e5f4000-0000-4000-8000-0000000000f1','REF-OLD-1',1600,0,public.cairo_today(),'cash',null)$q$), 'ok');
:su
select st.eq('R6b', 'old call leaves the source empty (Unknown)', (select coalesce(referral_source, 'null') from public.members where phone='01030000004'), 'null');

-- R7-R8: converted leads keep their source
insert into public.leads (id, branch_id, full_name, phone, source, assigned_to) values ('7e5f4000-0000-4000-8000-0000000000c1', '7e5f4000-0000-4000-8000-0000000000b1', 'Ref Lead FB', '01030000010', 'facebook', '7e5f4000-0000-4000-8000-00000000000a');
:salesA
select st.eq('R7', 'sales converts a Facebook lead, no source typed', st.try($q$select * from public.convert_lead_to_member('7e5f4000-0000-4000-8000-0000000000c1','7e5f4000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_duration_months=>1,p_payments=>'[{"method":"cash","amount":1600}]')$q$), 'ok');
:su
select st.eq('R7b', 'member got social_media / facebook', (select referral_source || ' ' || referral_detail from public.members where phone='01030000010'), 'social_media facebook');
insert into public.leads (id, branch_id, full_name, phone, source, referred_by_member_id) values ('7e5f4000-0000-4000-8000-0000000000c2', '7e5f4000-0000-4000-8000-0000000000b1', 'Ref Lead Guest', '01030000011', 'referral', (select id from public.members where phone='01030000002'));
:mgr
select st.eq('R8', 'convert a guest lead (host = Ref Two), old call', st.try($q$select * from public.convert_lead_to_member('7e5f4000-0000-4000-8000-0000000000c2','7e5f4000-0000-4000-8000-0000000000f1','REF-G-1',1600,0,public.cairo_today(),'cash',null)$q$), 'ok');
:su
select st.eq('R8b', 'member got guest_visit with the host', (select m.referral_source || ' ' || r.full_name from public.members m join public.members r on r.id=m.referred_by_member_id where m.phone='01030000011'), 'guest_visit Ref Two');
:rec
select st.eq('R8c', 'free-trial guest checked in (makes a lead)', st.try($q$select * from public.check_in_guest('7e5f4000-0000-4000-8000-0000000000b1','free_trial','Ref Trial','01030000012',null,null)$q$), 'ok');
:su
select id as trial_lead from public.leads where phone='01030000012' \gset
:mgr
select st.eq('R8d', 'convert the free-trial lead', st.try($q$select * from public.convert_lead_to_member('$q$ || :'trial_lead' || $q$','7e5f4000-0000-4000-8000-0000000000f1','REF-G-2',1600,0,public.cairo_today(),'cash',null)$q$), 'ok');
:su
select st.eq('R8e', 'free-trial member got guest_visit, no referrer', (select referral_source || ' ' || coalesce(referred_by_member_id::text, 'none') from public.members where phone='01030000012'), 'guest_visit none');

-- R9: set or correct later
:su
select id as old_member from public.members where phone='01030000004' \gset
:rec
select st.eq('R9', 'reception sets the source of an Unknown member', st.try($q$select public.set_member_referral_source((select id from public.members where phone='01030000004'),'walk_in')$q$), 'ok');
:su
select st.eq('R9b', 'saved', (select referral_source from public.members where phone='01030000004'), 'walk_in');
:coach
select st.eq('R9c', 'a coach cannot change it', st.err_has(st.try($q$select public.set_member_referral_source('$q$ || :'old_member' || $q$','other')$q$), 'NOT_AUTHORIZED'), 'ok');
:recB
select st.eq('R9d', 'reception of another branch cannot change it', st.err_has(st.try($q$select public.set_member_referral_source('$q$ || :'old_member' || $q$','other')$q$), 'NOT_AUTHORIZED'), 'ok');
:rec
select st.eq('R9e', 'a member cannot refer themselves', st.err_has(st.try($q$select public.set_member_referral_source((select id from public.members where phone='01030000004'),'friend',null,(select id from public.members where phone='01030000004'))$q$), 'INVALID_REFERRER'), 'ok');
:su
select st.eq('R9f', 'every source write is audited', (select count(*)::text from public.admin_audit_log where action='member_referral_source' and target_id in (select id from public.members where phone like '0103000%')), '6');
select st.eq('R9g', 'the audit keeps the old and new value', (select coalesce(before->>'referral_source','null') || ' -> ' || (after->>'referral_source') from public.admin_audit_log where action='member_referral_source' and metadata->>'via'='set_member_referral_source' order by created_at desc limit 1), 'null -> walk_in');

-- R10-R13: the report
:rec
select st.eq('R10', 'reception cannot open the report', st.err_has(st.try($q$select * from public.members_by_source_report(public.cairo_today() - 30, public.cairo_today())$q$), 'NOT_AUTHORIZED'), 'ok');
:mgr
select st.eq('R10b', 'manager cannot ask for another branch', st.err_has(st.try($q$select * from public.members_by_source_report(public.cairo_today() - 30, public.cairo_today(), '7e5f4000-0000-4000-8000-0000000000b2')$q$), 'NOT_AUTHORIZED'), 'ok');
select st.eq('R11', 'collected total equals the receipts of the branch for the period',
  (select sum(collected)::text from public.members_by_source_report(public.cairo_today() - 30, public.cairo_today())),
  (select sum(mp.amount)::text from public.membership_payments mp join public.memberships ms on ms.id=mp.membership_id where ms.branch_id='7e5f4000-0000-4000-8000-0000000000b1' and mp.payment_date between public.cairo_today() - 30 and public.cairo_today()));
select st.eq('R11b', 'sold value = sum of final prices', (select sum(sold_value)::text from public.members_by_source_report(public.cairo_today() - 30, public.cairo_today())),
  (select sum(final_price)::text from public.memberships where branch_id='7e5f4000-0000-4000-8000-0000000000b1'));
select st.eq('R11c', 'new members by source', (select string_agg(referral_source || '=' || new_members, ',' order by referral_source) from (select referral_source, sum(new_members) new_members from public.members_by_source_report(public.cairo_today() - 30, public.cairo_today()) group by 1) x), 'friend=1,guest_visit=2,social_media=2,walk_in=1');
select st.eq('R11d', 'average price of the friend sale', (select average_price::text from public.members_by_source_report(public.cairo_today() - 30, public.cairo_today()) where referral_source='friend'), '1400.00');
:rec
select st.eq('R12', 'Ref One renews', st.try($q$select * from public.renew_membership((select id from public.members where phone='01030000001'),'7e5f4000-0000-4000-8000-0000000000f1','',1600,0,'cash',null,p_payments=>'[{"method":"cash","amount":1600}]')$q$), 'ok');
:mgr
select st.eq('R12b', 'social media: 1 of 2 new members renewed (50%)', (select sum(renewed) || ' ' || max(renewal_rate) from public.members_by_source_report(public.cairo_today() - 30, public.cairo_today()) where referral_source='social_media'), '1 50.0');
select st.eq('R12c', 'the renewal is sold value but not a new member', (select sum(memberships_sold) || ' ' || sum(new_members) from public.members_by_source_report(public.cairo_today() - 30, public.cairo_today()) where referral_source='social_media'), '3 2');
:salesA
select st.eq('R13', 'sales sees only their own sales', (select string_agg(referral_source || '=' || memberships_sold, ',') from public.members_by_source_report(public.cairo_today() - 30, public.cairo_today())), 'social_media=1');
select st.eq('R13b', 'sales cannot ask for another branch', st.err_has(st.try($q$select * from public.members_by_source_report(public.cairo_today() - 30, public.cairo_today(), '7e5f4000-0000-4000-8000-0000000000b2')$q$), 'NOT_AUTHORIZED'), 'ok');
:sadmin
select st.eq('R13c', 'super admin can read one branch', (select (count(*) > 0)::text from public.members_by_source_report(public.cairo_today() - 30, public.cairo_today(), '7e5f4000-0000-4000-8000-0000000000b1')), 'true');
select st.eq('R13d', 'a range over two years is refused', st.err_has(st.try($q$select * from public.members_by_source_report(public.cairo_today() - 800, public.cairo_today())$q$), 'INVALID_RANGE'), 'ok');
:su
select st.eq('R14', 'register_membership core is not in the API schema', (select count(*)::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='register_membership_core'), '0');
