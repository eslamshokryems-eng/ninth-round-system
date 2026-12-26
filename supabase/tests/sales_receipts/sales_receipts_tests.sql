-- LOCAL ONLY. Sales employees enter receipts (20261226000001_sales_enter_receipts.sql), on the REAL schema.
-- Build the DB with tools/local-dev-stack/apply.sh (SKIP_SEED=1 is enough), then:
--   psql -d ninth_round_local -f supabase/tests/sales_receipts/sales_receipts_tests.sql
-- Every line prints PASS/FAIL. Creates its own branch, staff and membership type; never touches real data.
\set ON_ERROR_STOP on
\pset tuples_only on
\set su     'reset role; select set_config(''request.jwt.claims'','''',false);'
\set salesA 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"5a1e0000-0000-4000-8000-00000000000a"}'',false); set role authenticated;'
\set salesB 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"5a1e0000-0000-4000-8000-00000000000b"}'',false); set role authenticated;'
\set rec    'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"5a1e0000-0000-4000-8000-00000000000c"}'',false); set role authenticated;'
\set mgr    'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"5a1e0000-0000-4000-8000-00000000000d"}'',false); set role authenticated;'
:su
create schema if not exists st;
grant usage on schema st to authenticated;
create or replace function st.eq(id text, label text, got text, want text) returns text language sql as
  $$ select case when got is not distinct from want then 'PASS  ' else 'FAIL  ' end || id || ' ' || label
            || case when got is distinct from want then ' (got ' || coalesce(got,'NULL') || ', want ' || coalesce(want,'NULL') || ')' else '' end $$;
-- 'ok' if the error message contains the expected text (so a failure for another reason still reads FAIL)
create or replace function st.err_has(got text, want text) returns text language sql as
  $$ select case when got like 'ERR: %' and strpos(got, want) > 0 then 'ok' else got end $$;
create or replace function st.try(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return 'ERR: ' || sqlerrm; end $$;
grant execute on all functions in schema st to authenticated;

insert into public.branches (id, name) values ('5a1e0000-0000-4000-8000-0000000000b1', 'Receipts test branch') on conflict do nothing;
insert into auth.users (id, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
select v.id::uuid, v.email, 'x', '{}'::jsonb, now(), now()
from (values ('5a1e0000-0000-4000-8000-00000000000a', 'rcpt-sales-a@test.local'), ('5a1e0000-0000-4000-8000-00000000000b', 'rcpt-sales-b@test.local'),
             ('5a1e0000-0000-4000-8000-00000000000c', 'rcpt-rec-c@test.local'),   ('5a1e0000-0000-4000-8000-00000000000d', 'rcpt-mgr-d@test.local')) v(id, email)
on conflict do nothing;
insert into public.profiles (id, role, branch_id, full_name) values
  ('5a1e0000-0000-4000-8000-00000000000a', 'sales_employee', '5a1e0000-0000-4000-8000-0000000000b1', 'Sales A'),
  ('5a1e0000-0000-4000-8000-00000000000b', 'sales_employee', '5a1e0000-0000-4000-8000-0000000000b1', 'Sales B'),
  ('5a1e0000-0000-4000-8000-00000000000c', 'reception',      '5a1e0000-0000-4000-8000-0000000000b1', 'Reception C'),
  ('5a1e0000-0000-4000-8000-00000000000d', 'branch_manager', '5a1e0000-0000-4000-8000-0000000000b1', 'Manager D')
  on conflict (id) do update set role = excluded.role, branch_id = excluded.branch_id, full_name = excluded.full_name, is_active = true;
insert into public.membership_types (id, name, duration_days, price) values ('5a1e0000-0000-4000-8000-0000000000f1', 'Receipts test month', 30, 2000),
  ('5a1e0000-0000-4000-8000-0000000000f2', 'Receipts test PT', 30, 1000) on conflict do nothing;

-- R1: reception registers and credits Sales B (unchanged behaviour)
:rec
select st.eq('R1', 'reception register', st.try($q$select public.register_membership('5a1e0000-0000-4000-8000-0000000000b1','Rcpt Member R','01000000001','male',null,null,'5a1e0000-0000-4000-8000-0000000000f1','T-R1',2000,0,current_date,'cash',null,p_sold_by=>'5a1e0000-0000-4000-8000-00000000000b')$q$), 'ok');
:su
select st.eq('R1b', 'reception can still credit someone else', (select sold_by::text from public.memberships where receipt_number='T-R1'), '5a1e0000-0000-4000-8000-00000000000b');

-- S1: Sales A registers a new member and tries to credit Sales B: seller is forced to Sales A
:salesA
select st.eq('S1', 'sales register', st.try($q$select public.register_membership('5a1e0000-0000-4000-8000-0000000000b1','Rcpt Member S','01000000002','female',null,null,'5a1e0000-0000-4000-8000-0000000000f1','T-S1',2500,500,current_date,'instapay',null,p_sold_by=>'5a1e0000-0000-4000-8000-00000000000b')$q$), 'ok');
:su
select st.eq('S1b', 'seller forced to self', (select sold_by::text from public.memberships where receipt_number='T-S1'), '5a1e0000-0000-4000-8000-00000000000a');
select st.eq('S1c', 'creator is self', (select created_by::text from public.memberships where receipt_number='T-S1'), '5a1e0000-0000-4000-8000-00000000000a');
select st.eq('S1d', 'payment received_by self, amount = price - discount',
  (select p.received_by::text || ' ' || p.amount::int from public.membership_payments p join public.memberships m on m.id=p.membership_id where m.receipt_number='T-S1'),
  '5a1e0000-0000-4000-8000-00000000000a 2000');

-- S2: Sales A renews a member whose current membership was entered by reception
:salesA
select st.eq('S2', 'sales renew', st.try($q$select public.renew_membership((select id from public.members where phone='01000000001'),'5a1e0000-0000-4000-8000-0000000000f1','T-S2',2000,0,'cash',null)$q$), 'ok');
:su
select st.eq('S2b', 'old membership expired', (select status::text from public.memberships where receipt_number='T-R1'), 'expired');
select st.eq('S2c', 'renewal credited to self', (select sold_by::text from public.memberships where receipt_number='T-S2'), '5a1e0000-0000-4000-8000-00000000000a');

-- S3: Sales A sells an additional package
:salesA
select st.eq('S3', 'sales add package', st.try($q$select public.sell_additional_membership((select id from public.members where phone='01000000002'),'5a1e0000-0000-4000-8000-0000000000f2','T-S3',1000,0,current_date,'cash',null)$q$), 'ok');

-- Locks for a sales login
select st.eq('L1', 'sales cannot change price of own receipt', st.err_has(st.try($q$update public.memberships set price=1 where receipt_number='T-S1'$q$), 'A sales account cannot chan'), 'ok');
select st.eq('L2', 'sales cannot change receipt number', st.err_has(st.try($q$update public.memberships set receipt_number='X' where receipt_number='T-R1'$q$), 'A sales account cannot chan'), 'ok');
select st.eq('L3', 'sales cannot move the seller', st.err_has(st.try($q$update public.memberships set sold_by='5a1e0000-0000-4000-8000-00000000000a' where receipt_number='T-R1'$q$), 'A sales account cannot chan'), 'ok');
select st.eq('L4', 'sales cannot reactivate', st.err_has(st.try($q$update public.memberships set status='active' where receipt_number='T-R1'$q$), 'cannot change a membership'), 'ok');
select st.eq('L5', 'sales can set program/sessions', st.try($q$update public.memberships set program_type='boxing', session_count=8 where receipt_number='T-S1'$q$), 'ok');
select st.eq('L6', 'sales cannot add payment to someone else''s receipt', st.err_has(st.try($q$insert into public.membership_payments (membership_id, amount, payment_method) select id, 999, 'cash' from public.memberships where receipt_number='T-R1'$q$), 'A sales account can only re'), 'ok');
select st.eq('L7', 'sales cannot add a second payment to own receipt', st.err_has(st.try($q$insert into public.membership_payments (membership_id, amount, payment_method) select id, 999, 'cash' from public.memberships where receipt_number='T-S3'$q$), 'This receipt already has it'), 'ok');
select st.eq('L8', 'sales delete removes nothing', st.try($q$delete from public.memberships where receipt_number='T-S3'$q$), 'ok');
:su
select st.eq('L8b', 'receipt still there after sales delete', (select count(*)::text from public.memberships where receipt_number='T-S3'), '1');

-- Managers and reception keep full control
:mgr
select st.eq('M1', 'manager corrects a sales receipt price', st.try($q$update public.memberships set price=2400 where receipt_number='T-S1'$q$), 'ok');
:rec
select st.eq('M2', 'reception renews and credits Sales B', st.try($q$select public.renew_membership((select id from public.members where phone='01000000002'),'5a1e0000-0000-4000-8000-0000000000f1','T-R2',2000,0,'cash',null,p_sold_by=>'5a1e0000-0000-4000-8000-00000000000b')$q$), 'ok');
:su
select st.eq('M1b', 'price corrected', (select price::int::text from public.memberships where receipt_number='T-S1'), '2400');
select st.eq('M2b', 'reception credit kept', (select sold_by::text from public.memberships where receipt_number='T-R2'), '5a1e0000-0000-4000-8000-00000000000b');

-- Clean up the fixtures (children first)
:su
delete from public.membership_payments where membership_id in (select id from public.memberships where branch_id='5a1e0000-0000-4000-8000-0000000000b1');
delete from public.memberships where branch_id='5a1e0000-0000-4000-8000-0000000000b1';
delete from public.members where branch_id='5a1e0000-0000-4000-8000-0000000000b1';
delete from public.membership_types where id in ('5a1e0000-0000-4000-8000-0000000000f1','5a1e0000-0000-4000-8000-0000000000f2');
