-- LOCAL ONLY. Flexible sale form (20261229000003_flexible_sale_form.sql), on the REAL schema.
-- Build the DB with tools/local-dev-stack/apply.sh (SKIP_SEED=1 is enough), then:
--   psql -d ninth_round_local -f supabase/tests/flexible_sale/sale_tests.sql
-- Every line prints PASS/FAIL. Creates its own branches, staff and packages; never touches real data.
\set ON_ERROR_STOP on
\pset tuples_only on
\set su     'reset role; select set_config(''request.jwt.claims'','''',false);'
\set rec    'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"5a1e3000-0000-4000-8000-00000000000c"}'',false); set role authenticated;'
\set mgr    'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"5a1e3000-0000-4000-8000-00000000000d"}'',false); set role authenticated;'
\set sadmin 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"5a1e3000-0000-4000-8000-00000000000f"}'',false); set role authenticated;'
\set salesA 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"5a1e3000-0000-4000-8000-00000000000a"}'',false); set role authenticated;'
\set salesB 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"5a1e3000-0000-4000-8000-00000000000b"}'',false); set role authenticated;'
\set recB   'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"5a1e3000-0000-4000-8000-00000000001c"}'',false); set role authenticated;'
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

insert into public.branches (id, name) values ('5a1e3000-0000-4000-8000-0000000000b1', 'Sale test branch A'),
  ('5a1e3000-0000-4000-8000-0000000000b2', 'Sale test branch B') on conflict do nothing;
insert into auth.users (id, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
select v.id::uuid, v.email, 'x', '{}'::jsonb, now(), now()
from (values ('5a1e3000-0000-4000-8000-00000000000a', 'sale-sa@test.local'), ('5a1e3000-0000-4000-8000-00000000000b', 'sale-sb@test.local'),
             ('5a1e3000-0000-4000-8000-00000000000c', 'sale-rec@test.local'), ('5a1e3000-0000-4000-8000-00000000000d', 'sale-mgr@test.local'),
             ('5a1e3000-0000-4000-8000-00000000000f', 'sale-admin@test.local'), ('5a1e3000-0000-4000-8000-00000000001c', 'sale-rec-b@test.local')) v(id, email)
on conflict do nothing;
insert into public.profiles (id, role, branch_id, full_name) values
  ('5a1e3000-0000-4000-8000-00000000000a', 'sales_employee', '5a1e3000-0000-4000-8000-0000000000b1', 'Sale Sales A'),
  ('5a1e3000-0000-4000-8000-00000000000b', 'sales_employee', '5a1e3000-0000-4000-8000-0000000000b1', 'Sale Sales B'),
  ('5a1e3000-0000-4000-8000-00000000000c', 'reception',      '5a1e3000-0000-4000-8000-0000000000b1', 'Sale Reception'),
  ('5a1e3000-0000-4000-8000-00000000000d', 'branch_manager', '5a1e3000-0000-4000-8000-0000000000b1', 'Sale Manager'),
  ('5a1e3000-0000-4000-8000-00000000000f', 'super_admin',    null,                                   'Sale Super Admin'),
  ('5a1e3000-0000-4000-8000-00000000001c', 'reception',      '5a1e3000-0000-4000-8000-0000000000b2', 'Sale Reception B')
  on conflict (id) do update set role = excluded.role, branch_id = excluded.branch_id, full_name = excluded.full_name, is_active = true;
insert into public.membership_types (id, name, duration_days, price) values ('5a1e3000-0000-4000-8000-0000000000f1', 'Sale test month', 30, 1600),
  ('5a1e3000-0000-4000-8000-0000000000f2', 'Sale test PT', 30, 2000) on conflict do nothing;
\set T1 '''5a1e3000-0000-4000-8000-0000000000f1'''
\set BA '''5a1e3000-0000-4000-8000-0000000000b1'''

-- A1: acceptance 1 — 1 month + 14 days from Jan 1 ends Feb 15; a 1-month bonus ends Mar 15
:rec
select st.eq('A1', 'register 1 month + 14 days from 2027-01-01, paid in full', st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale One','010 2000 0001','male',null,null,'5a1e3000-0000-4000-8000-0000000000f1','',1600,0,'2027-01-01','cash',null,p_duration_months=>1,p_extra_days=>14,p_payments=>'[{"method":"cash","amount":1600}]',p_referral_source=>'walk_in')$q$), 'ok');
:su
select st.eq('A1b', 'ends Feb 15, no bonus', (select end_date || ' ' || bonus_days from public.memberships m join public.members p on p.id=m.member_id where p.phone='01020000001'), '2027-02-15 0');
select st.eq('A1c', 'phone saved as 01xxxxxxxxx', (select count(*)::text from public.members where phone='01020000001'), '1');
:rec
select st.eq('A2', 'same with a 1-month bonus', st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale Two','01020000002','male',null,null,'5a1e3000-0000-4000-8000-0000000000f1','',1600,0,'2027-01-01','cash',null,p_duration_months=>1,p_extra_days=>14,p_bonus_months=>1,p_payments=>'[{"method":"cash","amount":1600}]',p_referral_source=>'walk_in')$q$), 'ok');
:su
select st.eq('A2b', 'ends Mar 15, bonus 28 days kept apart', (select end_date || ' ' || bonus_days from public.memberships m join public.members p on p.id=m.member_id where p.phone='01020000002'), '2027-03-15 28');

-- A3: acceptance 2 — 1000 cash + 600 Instapay = two payment rows, status paid
:rec
select st.eq('A3', 'split payment', st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale Three','01020000003','female',null,null,'5a1e3000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_payments=>'[{"method":"cash","amount":1000},{"method":"instapay","amount":600,"reference":"IP-77"}]',p_referral_source=>'walk_in')$q$), 'ok');
:su
select st.eq('A3b', 'two rows, status paid, main method cash', (select count(p.*) || ' ' || min(m.payment_status::text) || ' ' || min(m.payment_method::text) from public.memberships m join public.members x on x.id=m.member_id join public.membership_payments p on p.membership_id=m.id where x.phone='01020000003'), '2 paid cash');
select st.eq('A3c', 'Instapay reference kept', (select p.reference_number from public.membership_payments p join public.memberships m on m.id=p.membership_id join public.members x on x.id=m.member_id where x.phone='01020000003' and p.payment_method='instapay'), 'IP-77');

-- A4: acceptance 3 — 1600 with 1000 paid: balance 600; collecting 600 later flips it to paid with its own row
:rec
select st.eq('A4', 'partial payment', st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale Four','01020000004','female',null,null,'5a1e3000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_payments=>'[{"method":"cash","amount":1000}]',p_referral_source=>'walk_in')$q$), 'ok');
select st.eq('A4b', 'balance view: 600 due, partial', (select b.balance::int || ' ' || b.payment_status from public.membership_balances b join public.members x on x.id=b.member_id where x.phone='01020000004'), '600 partial');
select st.eq('A4c', 'cannot collect more than the balance', st.err_has(st.try($q$select * from public.collect_membership_balance((select m.id from public.memberships m join public.members x on x.id=m.member_id where x.phone='01020000004'), '[{"method":"cash","amount":700}]')$q$), 'PAYMENTS_ABOVE_PRICE'), 'ok');
select st.eq('A4d', 'collect 600', st.try($q$select * from public.collect_membership_balance((select m.id from public.memberships m join public.members x on x.id=m.member_id where x.phone='01020000004'), '[{"method":"vodafone_cash","amount":600}]')$q$), 'ok');
select st.eq('A4e', 'now paid, balance 0, two receipt rows', (select b.balance::int || ' ' || b.payment_status || ' ' || (select count(*) from public.membership_payments p where p.membership_id=b.membership_id) from public.membership_balances b join public.members x on x.id=b.member_id where x.phone='01020000004'), '0 paid 2');
select st.eq('A4f', 'nothing left to collect', st.err_has(st.try($q$select * from public.collect_membership_balance((select m.id from public.memberships m join public.members x on x.id=m.member_id where x.phone='01020000004'), '[{"method":"cash","amount":1}]')$q$), 'NOTHING_DUE'), 'ok');
select st.eq('A4g', 'more payments than the price refused at sale', st.err_has(st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale Over','01020000099','female',null,null,'5a1e3000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_payments=>'[{"method":"cash","amount":1700}]',p_referral_source=>'walk_in')$q$), 'PAYMENTS_ABOVE_PRICE'), 'ok');

-- A5: acceptance 4 — reception can't save 20% off when the limit is 10%; a manager can
select st.eq('A5', 'reception 20% refused', st.err_has(st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale Five','01020000005','male',null,null,'5a1e3000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_discount_type=>'percent',p_discount_value=>20,p_payments=>'[{"method":"cash","amount":1280}]',p_referral_source=>'walk_in')$q$), 'DISCOUNT_NEEDS_APPROVAL'), 'ok');
select st.eq('A5b', 'reception 400 EGP (25%) as an amount refused too', st.err_has(st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale Five','01020000005','male',null,null,'5a1e3000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_discount_type=>'amount',p_discount_value=>400,p_payments=>'[{"method":"cash","amount":1200}]',p_referral_source=>'walk_in')$q$), 'DISCOUNT_NEEDS_APPROVAL'), 'ok');
select st.eq('A5c', 'reception 10% allowed', st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale Five','01020000005','male',null,null,'5a1e3000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_discount_type=>'percent',p_discount_value=>10,p_payments=>'[{"method":"cash","amount":1440}]',p_referral_source=>'walk_in')$q$), 'ok');
:su
select st.eq('A5d', 'stored: 10% -> discount 160, final 1440', (select m.discount_type || ' ' || m.discount_value::int || ' ' || m.discount::int || ' ' || m.final_price::int from public.memberships m join public.members x on x.id=m.member_id where x.phone='01020000005'), 'percent 10 160 1440');
:mgr
select st.eq('A5e', 'manager 20% allowed', st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale Six','01020000006','male',null,null,'5a1e3000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_discount_type=>'percent',p_discount_value=>20,p_payments=>'[{"method":"cash","amount":1280}]',p_referral_source=>'walk_in')$q$), 'ok');
:rec
select st.eq('A5f', 'reception 2-month bonus refused (limit 31 days)', st.err_has(st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale Seven','01020000007','male',null,null,'5a1e3000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_bonus_months=>2,p_payments=>'[{"method":"cash","amount":1600}]',p_referral_source=>'walk_in')$q$), 'BONUS_NEEDS_APPROVAL'), 'ok');
:mgr
select st.eq('A5g', 'manager raises the branch limit to 25%', st.try($q$insert into public.branch_sale_settings (branch_id, max_discount_percent_without_approval) values ('5a1e3000-0000-4000-8000-0000000000b1', 25)$q$), 'ok');
:rec
select st.eq('A5h', 'reception 20% now allowed', st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale Seven','01020000007','male',null,null,'5a1e3000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_discount_type=>'percent',p_discount_value=>20,p_payments=>'[{"method":"cash","amount":1280}]',p_referral_source=>'walk_in')$q$), 'ok');
select st.eq('A5i', 'reception cannot change the limit', st.err_has(st.try($q$update public.branch_sale_settings set max_discount_percent_without_approval = 90 where branch_id='5a1e3000-0000-4000-8000-0000000000b1'$q$), 'ok'), 'ok');
:su
select st.eq('A5j', 'limit unchanged after reception update', (select max_discount_percent_without_approval::int::text from public.branch_sale_settings where branch_id='5a1e3000-0000-4000-8000-0000000000b1'), '25');

-- A6: acceptance 5 — receipt numbers automatic, unique, per branch, never typed by reception
:rec
select st.eq('A6', 'reception typed receipt is ignored on the new form', st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale Eight','01020000008','male',null,null,'5a1e3000-0000-4000-8000-0000000000f1','MY-OWN-1',1600,0,public.cairo_today(),'cash',null,p_payments=>'[{"method":"cash","amount":1600}]',p_referral_source=>'walk_in')$q$), 'ok');
:su
select st.eq('A6b', 'not the typed number, marked automatic', (select (m.receipt_number <> 'MY-OWN-1' and m.receipt_number_auto)::text from public.memberships m join public.members x on x.id=m.member_id where x.phone='01020000008'), 'true');
select st.eq('A6c', 'all branch A receipts unique and share one prefix', (select (count(distinct receipt_number) = count(*) and count(distinct split_part(receipt_number,'-',1)) = 1)::text from public.memberships where branch_id='5a1e3000-0000-4000-8000-0000000000b1' and receipt_number_auto), 'true');
-- gap-tolerant: a number already taken by hand is skipped
insert into public.memberships (member_id, branch_id, membership_type_id, receipt_number, price, start_date, end_date, payment_method)
select x.id, x.branch_id, '5a1e3000-0000-4000-8000-0000000000f2', (select prefix from public.branch_receipt_counters where branch_id='5a1e3000-0000-4000-8000-0000000000b1') || '-' || lpad((last_value + 1)::text, 6, '0'), 100, current_date, current_date + 30, 'cash'
from public.members x, public.branch_receipt_counters c where x.phone='01020000001' and c.branch_id='5a1e3000-0000-4000-8000-0000000000b1';
:rec
select st.eq('A6d', 'next automatic number skips the taken one', st.try($q$select public.sell_additional_membership((select id from public.members where phone='01020000003'),'5a1e3000-0000-4000-8000-0000000000f2','',2000,0,public.cairo_today(),'cash',null,p_payments=>'[{"method":"cash","amount":2000}]')$q$), 'ok');
:recB
select st.eq('A6e', 'branch B gets its own prefix', st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b2','Sale Branch B','01020000009','male',null,null,'5a1e3000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_payments=>'[{"method":"cash","amount":1600}]',p_referral_source=>'walk_in')$q$), 'ok');
:su
select st.eq('A6f', 'prefixes differ per branch', (select count(distinct prefix)::text from public.branch_receipt_counters where branch_id in ('5a1e3000-0000-4000-8000-0000000000b1','5a1e3000-0000-4000-8000-0000000000b2')), '2');
:sadmin
select st.eq('A6g', 'super admin typing a number needs a reason', st.err_has(st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale Admin','01020000010','male',null,null,'5a1e3000-0000-4000-8000-0000000000f1','PAPER-555',1600,0,public.cairo_today(),'cash',null,p_payments=>'[{"method":"cash","amount":1600}]',p_referral_source=>'walk_in')$q$), 'RECEIPT_REASON_REQUIRED'), 'ok');
select st.eq('A6h', 'with a reason it is kept', st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale Admin','01020000010','male',null,null,'5a1e3000-0000-4000-8000-0000000000f1','PAPER-555',1600,0,public.cairo_today(),'cash',null,p_payments=>'[{"method":"cash","amount":1600}]',p_receipt_reason=>'paper receipt book',p_referral_source=>'walk_in')$q$), 'ok');
:su
select st.eq('A6i', 'typed number saved, not automatic', (select receipt_number || ' ' || receipt_number_auto from public.memberships where receipt_number='PAPER-555'), 'PAPER-555 false');

-- A7: sales employees: split payments at sale, collect only their own balances, seller still locked to self
:salesA
select st.eq('A7', 'sales split + partial payment', st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale Eleven','01020000011','male',null,null,'5a1e3000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_sold_by=>'5a1e3000-0000-4000-8000-00000000000b',p_payments=>'[{"method":"cash","amount":500},{"method":"visa","amount":300}]',p_referral_source=>'walk_in')$q$), 'ok');
:su
select st.eq('A7b', 'two rows received by Sales A, seller Sales A, partial', (select count(p.*) || ' ' || bool_and(p.received_by = '5a1e3000-0000-4000-8000-00000000000a') || ' ' || min(m.sold_by::text) || ' ' || min(m.payment_status::text) from public.memberships m join public.members x on x.id=m.member_id join public.membership_payments p on p.membership_id=m.id where x.phone='01020000011'), '2 true 5a1e3000-0000-4000-8000-00000000000a partial');
:salesB
select st.eq('A7c', 'Sales B cannot collect Sales A''s balance', st.err_has(st.try($q$select * from public.collect_membership_balance((select m.id from public.memberships m join public.members x on x.id=m.member_id where x.phone='01020000011'), '[{"method":"cash","amount":800}]')$q$), 'NOT_AUTHORIZED'), 'ok');
:salesA
select st.eq('A7d', 'Sales A collects the rest', st.try($q$select * from public.collect_membership_balance((select m.id from public.memberships m join public.members x on x.id=m.member_id where x.phone='01020000011'), '[{"method":"cash","amount":800}]')$q$), 'ok');
select st.eq('A7e', 'old lock still holds: no direct second payment', st.err_has(st.try($q$insert into public.membership_payments (membership_id, amount, payment_method) select m.id, 5, 'cash' from public.memberships m join public.members x on x.id=m.member_id where x.phone='01020000011'$q$), 'This receipt already has it'), 'ok');
select st.eq('A7f', 'old lock still holds: sales cannot edit the price', st.err_has(st.try($q$update public.memberships m set price = 1 from public.members x where x.id=m.member_id and x.phone='01020000011'$q$), 'A sales account cannot chan'), 'ok');

-- A8: renew / add package / upgrade / lead conversion use the same terms
:rec
select st.eq('A8', 'renew: 3 months, 7 extra days, 2 payments', st.try($q$select * from public.renew_membership((select id from public.members where phone='01020000003'),'5a1e3000-0000-4000-8000-0000000000f1','',4500,0,'cash',null,p_start_date=>'2027-01-10',p_duration_months=>3,p_extra_days=>7,p_payments=>'[{"method":"cash","amount":4000},{"method":"visa","amount":500}]')$q$), 'ok');
:su
select st.eq('A8b', 'renewed to 2027-04-17, paid', (select m.end_date || ' ' || m.payment_status from public.memberships m join public.members x on x.id=m.member_id where x.phone='01020000003' and m.start_date='2027-01-10'), '2027-04-17 paid');
:salesA
insert into public.leads (branch_id, full_name, phone, source) values ('5a1e3000-0000-4000-8000-0000000000b1', 'Lead Sale', '01020000012', 'facebook');
select st.eq('A8c', 'convert a lead with the new form', st.try($q$select * from public.convert_lead_to_member((select id from public.leads where phone='01020000012'),'5a1e3000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_duration_months=>1,p_payments=>'[{"method":"instapay","amount":1000}]',p_phone_2=>'01120000012')$q$), 'ok');
:su
select st.eq('A8d', 'converted: partial, phone 2 saved, auto receipt', (select m.payment_status || ' ' || x.phone_2 || ' ' || m.receipt_number_auto from public.memberships m join public.members x on x.id=m.member_id where x.phone='01020000012'), 'partial 01120000012 true');
:rec
select st.eq('A8e', 'bad phone refused on the new form', st.err_has(st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale Bad Phone','12345','male',null,null,'5a1e3000-0000-4000-8000-0000000000f1','',1600,0,public.cairo_today(),'cash',null,p_payments=>'[{"method":"cash","amount":1600}]',p_referral_source=>'walk_in')$q$), 'INVALID_PHONE'), 'ok');

-- A9: the old call (no terms) behaves exactly as before
select st.eq('A9', 'old call with a typed receipt', st.try($q$select public.register_membership('5a1e3000-0000-4000-8000-0000000000b1','Sale Old','01020000013','male',null,null,'5a1e3000-0000-4000-8000-0000000000f1','OLD-1',1600,100,public.cairo_today(),'visa',null)$q$), 'ok');
:su
select st.eq('A9b', 'typed receipt kept, end = start + 30, one payment of 1500, not tracked', (select m.receipt_number || ' ' || (m.end_date - m.start_date) || ' ' || (select sum(amount)::int from public.membership_payments p where p.membership_id=m.id) || ' ' || m.tracks_balance from public.memberships m where m.receipt_number='OLD-1'), 'OLD-1 30 1500 false');
select st.eq('A9c', 'old rows never show in balances', (select count(*)::text from public.membership_balances where receipt_number='OLD-1'), '0');

-- A10: other branches can't see balances
:recB
select st.eq('A10', 'branch B sees none of branch A''s balances', (select count(*)::text from public.membership_balances where branch_id='5a1e3000-0000-4000-8000-0000000000b1'), '0');
select st.eq('A10b', 'branch B cannot collect branch A', st.err_has(st.try($q$select * from public.collect_membership_balance((select m.id from public.memberships m where m.branch_id='5a1e3000-0000-4000-8000-0000000000b1' limit 1), '[{"method":"cash","amount":1}]')$q$), 'MEMBERSHIP_NOT_FOUND'), 'ok');
:su
select st.eq('A11', 'collect is audited', (select count(*)::text from public.admin_audit_log where action='collect_balance'), '2');
