-- LOCAL ONLY. Membership transfer (20261229000007_membership_transfer.sql), on the REAL schema.
-- Build the DB with tools/local-dev-stack/apply.sh (SKIP_SEED=1 is enough), then:
--   psql -d ninth_round_local -f supabase/tests/membership_transfer/transfer_tests.sql
-- Every line prints PASS/FAIL. Creates its own branches, staff and members; never touches real data.
\set ON_ERROR_STOP on
\pset tuples_only on
\set su     'reset role; select set_config(''request.jwt.claims'','''',false);'
\set rec    'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"d7a50000-0000-4000-8000-00000000000c"}'',false); set role authenticated;'
\set mgr    'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"d7a50000-0000-4000-8000-00000000000d"}'',false); set role authenticated;'
\set sadmin 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"d7a50000-0000-4000-8000-00000000000f"}'',false); set role authenticated;'
\set salesA 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"d7a50000-0000-4000-8000-00000000000a"}'',false); set role authenticated;'
\set salesB 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"d7a50000-0000-4000-8000-00000000000b"}'',false); set role authenticated;'
\set recB   'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"d7a50000-0000-4000-8000-00000000001c"}'',false); set role authenticated;'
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

insert into public.branches (id, name) values ('d7a50000-0000-4000-8000-0000000000b1', 'Transfer test branch A'),
  ('d7a50000-0000-4000-8000-0000000000b2', 'Transfer test branch B') on conflict do nothing;
insert into auth.users (id, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
select v.id::uuid, v.email, 'x', '{}'::jsonb, now(), now()
from (values ('d7a50000-0000-4000-8000-00000000000a', 'transfer-sa@test.local'), ('d7a50000-0000-4000-8000-00000000000b', 'transfer-sb@test.local'),
             ('d7a50000-0000-4000-8000-00000000000c', 'transfer-rec@test.local'), ('d7a50000-0000-4000-8000-00000000000d', 'transfer-mgr@test.local'),
             ('d7a50000-0000-4000-8000-00000000000f', 'transfer-admin@test.local'), ('d7a50000-0000-4000-8000-00000000001c', 'transfer-rec-b@test.local')) v(id, email)
on conflict do nothing;
insert into public.profiles (id, role, branch_id, full_name) values
  ('d7a50000-0000-4000-8000-00000000000a', 'sales_employee', 'd7a50000-0000-4000-8000-0000000000b1', 'Transfer Sales A'),
  ('d7a50000-0000-4000-8000-00000000000b', 'sales_employee', 'd7a50000-0000-4000-8000-0000000000b1', 'Transfer Sales B'),
  ('d7a50000-0000-4000-8000-00000000000c', 'reception',      'd7a50000-0000-4000-8000-0000000000b1', 'Transfer Reception'),
  ('d7a50000-0000-4000-8000-00000000000d', 'branch_manager', 'd7a50000-0000-4000-8000-0000000000b1', 'Transfer Manager'),
  ('d7a50000-0000-4000-8000-00000000000f', 'super_admin',    null,                                   'Transfer Super Admin'),
  ('d7a50000-0000-4000-8000-00000000001c', 'reception',      'd7a50000-0000-4000-8000-0000000000b2', 'Transfer Reception B')
  on conflict (id) do update set role = excluded.role, branch_id = excluded.branch_id, full_name = excluded.full_name, is_active = true;
insert into public.membership_types (id, name, duration_days, price) values ('d7a50000-0000-4000-8000-0000000000f1', 'Transfer test month', 30, 1600),
  ('d7a50000-0000-4000-8000-0000000000f2', 'Transfer test PT', 30, 2000) on conflict do nothing;


:su
insert into auth.users (id, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
values ('d7a50000-0000-4000-8000-00000000000e', 'transfer-coach@test.local', 'x', '{}'::jsonb, now(), now()) on conflict do nothing;
insert into public.profiles (id, role, branch_id, full_name) values
  ('d7a50000-0000-4000-8000-00000000000e', 'coach', 'd7a50000-0000-4000-8000-0000000000b1', 'Transfer Coach')
  on conflict (id) do update set role = excluded.role, branch_id = excluded.branch_id, is_active = true;
\set coach 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"d7a50000-0000-4000-8000-00000000000e"}'',false); set role authenticated;'
update public.membership_types set freeze_days_allowed = 14, freeze_times_allowed = 2, guest_passes_included = 3 where id = 'd7a50000-0000-4000-8000-0000000000f1';

insert into public.members (id, branch_id, full_name, phone) values
  ('d7a50000-0000-4000-8000-0000000000a1', 'd7a50000-0000-4000-8000-0000000000b1', 'Transfer Giver', '01070000001'),
  ('d7a50000-0000-4000-8000-0000000000a2', 'd7a50000-0000-4000-8000-0000000000b1', 'Transfer Receiver', '01070000002'),
  ('d7a50000-0000-4000-8000-0000000000a3', 'd7a50000-0000-4000-8000-0000000000b1', 'Transfer Short', '01070000003'),
  ('d7a50000-0000-4000-8000-0000000000a4', 'd7a50000-0000-4000-8000-0000000000b1', 'Transfer Bonus', '01070000004'),
  ('d7a50000-0000-4000-8000-0000000000a5', 'd7a50000-0000-4000-8000-0000000000b1', 'Transfer Busy', '01070000005'),
  ('d7a50000-0000-4000-8000-0000000000a6', 'd7a50000-0000-4000-8000-0000000000b1', 'Transfer Frozen', '01070000006');
insert into public.memberships (id, member_id, branch_id, membership_type_id, receipt_number, price, discount, start_date, end_date, payment_method, program_type, bonus_days) values
  ('d7a50000-0000-4000-8000-0000000000e1', 'd7a50000-0000-4000-8000-0000000000a1', 'd7a50000-0000-4000-8000-0000000000b1', 'd7a50000-0000-4000-8000-0000000000f1', 'TRN-1', 1600, 0, public.cairo_today() - 20, public.cairo_today() + 40, 'cash', 'boxing', 0),
  ('d7a50000-0000-4000-8000-0000000000e3', 'd7a50000-0000-4000-8000-0000000000a3', 'd7a50000-0000-4000-8000-0000000000b1', 'd7a50000-0000-4000-8000-0000000000f1', 'TRN-3', 1600, 0, public.cairo_today() - 20, public.cairo_today() + 10, 'cash', null, 0),
  ('d7a50000-0000-4000-8000-0000000000e4', 'd7a50000-0000-4000-8000-0000000000a4', 'd7a50000-0000-4000-8000-0000000000b1', 'd7a50000-0000-4000-8000-0000000000f1', 'TRN-4', 1600, 0, public.cairo_today() - 5, public.cairo_today() + 60, 'cash', 'mma', 30),
  ('d7a50000-0000-4000-8000-0000000000e5', 'd7a50000-0000-4000-8000-0000000000a5', 'd7a50000-0000-4000-8000-0000000000b1', 'd7a50000-0000-4000-8000-0000000000f1', 'TRN-5', 1600, 0, public.cairo_today() - 5, public.cairo_today() + 60, 'cash', null, 0),
  ('d7a50000-0000-4000-8000-0000000000e6', 'd7a50000-0000-4000-8000-0000000000a6', 'd7a50000-0000-4000-8000-0000000000b1', 'd7a50000-0000-4000-8000-0000000000f1', 'TRN-6', 1600, 0, public.cairo_today() - 5, public.cairo_today() + 60, 'cash', null, 0);
\set E1 '''d7a50000-0000-4000-8000-0000000000e1'''

-- P1-P3: preview and request (reception)
:rec
select st.eq('P1', 'preview: 40 days left, receiver ends in 40 days, no problem', (select days_left || ' ' || transfer_days || ' ' || (new_end_date - new_start_date) || ' ' || coalesce(problem, 'ok') from public.preview_membership_transfer(:E1)), '40 40 40 ok');
select st.eq('P2', 'reception cannot run a transfer', st.err_has(st.try($q$select * from public.transfer_membership('d7a50000-0000-4000-8000-0000000000e1','d7a50000-0000-4000-8000-0000000000a2',null,false,0,null,'Moving abroad')$q$), 'NOT_AUTHORIZED'), 'ok');
select st.eq('P3', 'reception starts a request', st.try($q$select public.request_membership_transfer('d7a50000-0000-4000-8000-0000000000e1','d7a50000-0000-4000-8000-0000000000a2',null,false,'Moving abroad')$q$), 'ok');
select st.eq('P3b', 'a second request is refused', st.err_has(st.try($q$select public.request_membership_transfer('d7a50000-0000-4000-8000-0000000000e1','d7a50000-0000-4000-8000-0000000000a2',null,false,'Again')$q$), 'REQUEST_PENDING'), 'ok');
select st.eq('P3c', 'reception cannot approve', st.err_has(st.try($q$select * from public.approve_membership_transfer((select id from public.membership_transfer_requests limit 1))$q$), 'NOT_AUTHORIZED'), 'ok');
:mgr
select st.eq('P3d', 'a direct transfer waits for the pending request', st.err_has(st.try($q$select * from public.transfer_membership('d7a50000-0000-4000-8000-0000000000e1','d7a50000-0000-4000-8000-0000000000a2',null,false,0,null,'x direct')$q$), 'REQUEST_PENDING'), 'ok');

-- P4-P6: approve with the branch fee
select st.eq('P4', 'manager sets the fee to 300', st.try($q$select public.set_membership_transfer_settings('d7a50000-0000-4000-8000-0000000000b1', true, 14, 300)$q$), 'ok');
select st.eq('P5', 'approval without the fee paid is refused', st.err_has(st.try($q$select * from public.approve_membership_transfer((select id from public.membership_transfer_requests limit 1))$q$), 'FEE_NOT_PAID'), 'ok');
select st.eq('P5b', 'approve with 200 cash + 100 Instapay', st.try($q$select * from public.approve_membership_transfer((select id from public.membership_transfer_requests limit 1), null, '[{"method":"cash","amount":200},{"method":"instapay","amount":100}]')$q$), 'ok');
:su
select st.eq('P6', 'acceptance 1: receiver gets exactly 40 days from today',
  (select (m.start_date = public.cairo_today())::text || ' ' || (m.end_date - m.start_date) || ' ' || m.program_type || ' ' || m.status from public.memberships m where m.member_id='d7a50000-0000-4000-8000-0000000000a2'), 'true 40 boxing active');
select st.eq('P6b', 'old membership: transferred, ends today, points to the receiver', (select o.status || ' ' || (o.end_date = public.cairo_today()) || ' ' || (o.transferred_to_member_id = 'd7a50000-0000-4000-8000-0000000000a2') || ' ' || (n.transferred_from_membership_id = o.id) from public.memberships o join public.memberships n on n.id = o.transferred_to_membership_id where o.id = :E1), 'transferred true true true');
select st.eq('P6c', 'the request is approved and linked', (select status || ' ' || (result_membership_id is not null) from public.membership_transfer_requests), 'approved true');
select st.eq('P6d', 'freeze and guest passes are not carried', (select freeze_days_allowed || ' ' || freeze_times_allowed || ' ' || guest_passes_total from public.memberships where member_id='d7a50000-0000-4000-8000-0000000000a2'), '0 0 0');

-- P7: check-in
:rec
select st.eq('P7', 'acceptance 2: the old member cannot check in', st.err_has(st.try($q$select public.check_in_member('d7a50000-0000-4000-8000-0000000000a1')$q$), 'ERR:'), 'ok');
select st.eq('P7b', 'the receiver can', st.try($q$select public.check_in_member('d7a50000-0000-4000-8000-0000000000a2')$q$), 'ok');

-- P8: the fee is a receipt of today
:su
select st.eq('P8', 'acceptance 3: 300 in two payments today, auto receipt, paid',
  (select sum(p.amount) || ' ' || count(*) || ' ' || bool_and(p.payment_date = current_date) || ' ' || max(m.receipt_number_auto::text) || ' ' || max(m.payment_status::text) from public.membership_payments p join public.memberships m on m.id = p.membership_id where m.member_id='d7a50000-0000-4000-8000-0000000000a2'),
  '300.00 2 true true paid');
select st.eq('P8b', 'request and transfer are audited', (select string_agg(action, ',' order by action) from public.admin_audit_log where action like 'membership_transfer%'), 'membership_transfer,membership_transfer_request,membership_transfer_settings');

-- P9-P13: other cases
:mgr
select st.eq('P9', 'too few days left (10 < 14)', st.err_has(st.try($q$select * from public.transfer_membership('d7a50000-0000-4000-8000-0000000000e3','d7a50000-0000-4000-8000-0000000000a1',null,false,0,null,'Injury')$q$), 'TOO_FEW_DAYS'), 'ok');
select st.eq('P10', 'bonus: 30 paid days, 60 with the bonus', (select (select transfer_days from public.preview_membership_transfer('d7a50000-0000-4000-8000-0000000000e4')) || ' ' || (select transfer_days from public.preview_membership_transfer('d7a50000-0000-4000-8000-0000000000e4', true))), '30 60');
select st.eq('P10b', 'transfer with bonus to a new member, fee waived', st.try($q$select * from public.transfer_membership('d7a50000-0000-4000-8000-0000000000e4',null,'{"full_name":"Transfer Newbie","phone":"010 7000 0009","gender":"female"}',true,0,null,'Gift to sister')$q$), 'ok');
:su
select st.eq('P10c', 'new member: 60 days, 30 of them bonus, referred by the giver', (select (m.end_date - m.start_date) || ' ' || m.bonus_days || ' ' || x.referral_source || ' ' || r.full_name from public.memberships m join public.members x on x.id = m.member_id join public.members r on r.id = x.referred_by_member_id where x.phone='01070000009'), '60 30 friend Transfer Bonus');
select st.eq('P10d', 'a free transfer adds no receipt', (select count(*)::text from public.membership_payments p join public.memberships m on m.id=p.membership_id join public.members x on x.id=m.member_id where x.phone='01070000009'), '0');
:mgr
select st.eq('P11', 'receiver with an active membership is refused', st.err_has(st.try($q$select * from public.transfer_membership('d7a50000-0000-4000-8000-0000000000e5','d7a50000-0000-4000-8000-0000000000a2',null,false,300,'[{"method":"cash","amount":300}]','x busy')$q$), 'RECEIVER_HAS_ACTIVE'), 'ok');
select st.eq('P11b', 'a member cannot transfer to themselves', st.err_has(st.try($q$select * from public.transfer_membership('d7a50000-0000-4000-8000-0000000000e5','d7a50000-0000-4000-8000-0000000000a5',null,false,300,'[{"method":"cash","amount":300}]','x self')$q$), 'INVALID_RECEIVER'), 'ok');
select st.eq('P11c', 'a reason is required', st.err_has(st.try($q$select * from public.transfer_membership('d7a50000-0000-4000-8000-0000000000e5','d7a50000-0000-4000-8000-0000000000a1',null,false,300,'[{"method":"cash","amount":300}]','')$q$), 'REASON_REQUIRED'), 'ok');
select st.eq('P12', 'freeze another member', st.try($q$select public.freeze_membership('d7a50000-0000-4000-8000-0000000000e6', public.cairo_today(), 7, 'Injury, approved')$q$), 'ok');
select st.eq('P12b', 'a frozen membership cannot be transferred', st.err_has(st.try($q$select * from public.transfer_membership('d7a50000-0000-4000-8000-0000000000e6','d7a50000-0000-4000-8000-0000000000a1',null,false,300,'[{"method":"cash","amount":300}]','x frozen')$q$), 'FREEZE_OPEN'), 'ok');
select st.eq('P13', 'transfers off for the branch', st.try($q$select public.set_membership_transfer_settings('d7a50000-0000-4000-8000-0000000000b1', false, 14, 300)$q$), 'ok');
select st.eq('P13b', 'then a transfer is refused', st.err_has(st.try($q$select * from public.transfer_membership('d7a50000-0000-4000-8000-0000000000e5','d7a50000-0000-4000-8000-0000000000a1',null,false,300,'[{"method":"cash","amount":300}]','x off')$q$), 'TRANSFERS_OFF'), 'ok');
select st.eq('P13c', 'turn them back on', st.try($q$select public.set_membership_transfer_settings('d7a50000-0000-4000-8000-0000000000b1', true, 14, 300)$q$), 'ok');

-- P14-P16: permissions and reject
:salesA
select st.eq('P14', 'sales cannot run a transfer', st.err_has(st.try($q$select * from public.transfer_membership('d7a50000-0000-4000-8000-0000000000e5','d7a50000-0000-4000-8000-0000000000a1',null,false,300,'[{"method":"cash","amount":300}]','x sales')$q$), 'NOT_AUTHORIZED'), 'ok');
select st.eq('P14b', 'sales can request one', st.try($q$select public.request_membership_transfer('d7a50000-0000-4000-8000-0000000000e5','d7a50000-0000-4000-8000-0000000000a1',null,false,'Travelling for work')$q$), 'ok');
select st.eq('P14c', 'sales cannot change the settings', st.err_has(st.try($q$select public.set_membership_transfer_settings('d7a50000-0000-4000-8000-0000000000b1', true, 0, 0)$q$), 'NOT_AUTHORIZED'), 'ok');
:coach
select st.eq('P15', 'coach cannot preview', st.err_has(st.try($q$select * from public.preview_membership_transfer('d7a50000-0000-4000-8000-0000000000e5')$q$), 'NOT_AUTHORIZED'), 'ok');
select st.eq('P15b', 'coach sees no requests', (select count(*)::text from public.membership_transfer_requests), '0');
:recB
select st.eq('P15c', 'reception of another branch cannot preview', st.err_has(st.try($q$select * from public.preview_membership_transfer('d7a50000-0000-4000-8000-0000000000e5')$q$), 'NOT_AUTHORIZED'), 'ok');
:mgr
select st.eq('P16', 'manager rejects the sales request', st.try($q$select public.reject_membership_transfer((select id from public.membership_transfer_requests where status='pending'), 'Not allowed in the first month')$q$), 'ok');
select st.eq('P16b', 'a rejected request cannot be approved', st.err_has(st.try($q$select * from public.approve_membership_transfer((select id from public.membership_transfer_requests where status='rejected'), 300, '[{"method":"cash","amount":300}]')$q$), 'REQUEST_CLOSED'), 'ok');
:su
select st.eq('P16c', 'the membership stays active after the reject', (select status::text from public.memberships where id='d7a50000-0000-4000-8000-0000000000e5'), 'active');
select st.eq('P17', 'the transfer core is not in the API schema', (select count(*)::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='run_membership_transfer'), '0');
