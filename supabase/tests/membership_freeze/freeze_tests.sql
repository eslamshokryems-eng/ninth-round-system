-- LOCAL ONLY. Membership freeze (20261229000001_membership_freeze.sql), on the REAL schema.
-- Build the DB with tools/local-dev-stack/apply.sh (SKIP_SEED=1 is enough), then:
--   psql -d ninth_round_local -f supabase/tests/membership_freeze/freeze_tests.sql
-- Every line prints PASS/FAIL. Creates its own branches, staff, members and membership type; never touches real data.
\set ON_ERROR_STOP on
\pset tuples_only on
\set su    'reset role; select set_config(''request.jwt.claims'','''',false);'
\set rec   'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"f2ee0000-0000-4000-8000-00000000000c"}'',false); set role authenticated;'
\set mgr   'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"f2ee0000-0000-4000-8000-00000000000d"}'',false); set role authenticated;'
\set sales 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"f2ee0000-0000-4000-8000-00000000000a"}'',false); set role authenticated;'
\set coach 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"f2ee0000-0000-4000-8000-00000000000e"}'',false); set role authenticated;'
\set recB  'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"f2ee0000-0000-4000-8000-00000000001c"}'',false); set role authenticated;'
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

insert into public.branches (id, name) values ('f2ee0000-0000-4000-8000-0000000000b1', 'Freeze test branch A'),
  ('f2ee0000-0000-4000-8000-0000000000b2', 'Freeze test branch B') on conflict do nothing;
insert into auth.users (id, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
select v.id::uuid, v.email, 'x', '{}'::jsonb, now(), now()
from (values ('f2ee0000-0000-4000-8000-00000000000a', 'frz-sales@test.local'), ('f2ee0000-0000-4000-8000-00000000000c', 'frz-rec@test.local'),
             ('f2ee0000-0000-4000-8000-00000000000d', 'frz-mgr@test.local'),   ('f2ee0000-0000-4000-8000-00000000000e', 'frz-coach@test.local'),
             ('f2ee0000-0000-4000-8000-00000000001c', 'frz-rec-b@test.local')) v(id, email)
on conflict do nothing;
insert into public.profiles (id, role, branch_id, full_name) values
  ('f2ee0000-0000-4000-8000-00000000000a', 'sales_employee', 'f2ee0000-0000-4000-8000-0000000000b1', 'Freeze Sales'),
  ('f2ee0000-0000-4000-8000-00000000000c', 'reception',      'f2ee0000-0000-4000-8000-0000000000b1', 'Freeze Reception'),
  ('f2ee0000-0000-4000-8000-00000000000d', 'branch_manager', 'f2ee0000-0000-4000-8000-0000000000b1', 'Freeze Manager'),
  ('f2ee0000-0000-4000-8000-00000000000e', 'coach',          'f2ee0000-0000-4000-8000-0000000000b1', 'Freeze Coach'),
  ('f2ee0000-0000-4000-8000-00000000001c', 'reception',      'f2ee0000-0000-4000-8000-0000000000b2', 'Freeze Reception B')
  on conflict (id) do update set role = excluded.role, branch_id = excluded.branch_id, full_name = excluded.full_name, is_active = true;
insert into public.membership_types (id, name, duration_days, price, freeze_days_allowed, freeze_times_allowed)
values ('f2ee0000-0000-4000-8000-0000000000f1', 'Freeze test 3 months', 90, 4000, 20, 2) on conflict do nothing;

-- T1: the allowance is copied from the package at sale
:rec
select st.eq('T1', 'reception registers member 1', st.try($q$select public.register_membership('f2ee0000-0000-4000-8000-0000000000b1','Freeze Member One','01200000001','male',null,null,'f2ee0000-0000-4000-8000-0000000000f1','FRZ-1',4000,0,public.cairo_today() - 10,'cash',null)$q$), 'ok');
select st.eq('T1b', 'reception registers member 2', st.try($q$select public.register_membership('f2ee0000-0000-4000-8000-0000000000b1','Freeze Member Two','01200000002','female',null,null,'f2ee0000-0000-4000-8000-0000000000f1','FRZ-2',4000,0,public.cairo_today() - 10,'cash',null)$q$), 'ok');
select st.eq('T1c', 'reception registers member 3', st.try($q$select public.register_membership('f2ee0000-0000-4000-8000-0000000000b1','Freeze Member Three','01200000003','female',null,null,'f2ee0000-0000-4000-8000-0000000000f1','FRZ-3',4000,0,public.cairo_today() - 10,'cash',null)$q$), 'ok');
:su
select st.eq('T1d', 'allowance copied (days/times/used)',
  (select freeze_days_allowed || '/' || freeze_times_allowed || '/' || freeze_days_used from public.memberships where receipt_number='FRZ-1'), '20/2/0');
create temp table e as select receipt_number, end_date from public.memberships where receipt_number like 'FRZ-%';
grant select on e to authenticated;

-- F1: reception freezes 14 days from today, within the allowance: end date moves by 14 at once
:rec
select st.eq('F1', 'reception freeze 14 days', st.try($q$select public.freeze_membership((select id from public.memberships where receipt_number='FRZ-1'), public.cairo_today(), 14, 'travel')$q$), 'ok');
:su
select st.eq('F1b', 'end date + 14', (select (m.end_date - e.end_date)::text from public.memberships m join e using (receipt_number) where receipt_number='FRZ-1'), '14');
select st.eq('F1c', 'days used 14', (select freeze_days_used::text from public.memberships where receipt_number='FRZ-1'), '14');
select st.eq('F1d', 'frozen today', (select ((public.membership_freeze_on(id)).id is not null)::text from public.memberships where receipt_number='FRZ-1'), 'true');

-- F2: a frozen member cannot be checked in; the error names the freeze end date
:rec
select st.eq('F2', 'check-in refused while frozen',
  st.err_has(st.try($q$select * from public.check_in_member((select member_id from public.memberships where receipt_number='FRZ-1'))$q$),
             'MEMBERSHIP_FROZEN: membership is frozen until ' || (public.cairo_today() + 14)::text), 'ok');
:su
create temp table mids as select receipt_number, member_id from public.memberships where receipt_number like 'FRZ-%';
grant select on mids to authenticated;
:coach
select st.eq('F2c', 'coach gets the same refusal',
  st.err_has(st.try($q$select * from public.check_in_member((select member_id from mids where receipt_number='FRZ-1'))$q$), 'MEMBERSHIP_FROZEN'), 'ok');
:su
:rec
select st.eq('F2d', 'unfrozen member checks in normally', st.try($q$select * from public.check_in_member((select member_id from public.memberships where receipt_number='FRZ-2'))$q$), 'ok');

-- F3: only one open or scheduled freeze at a time
select st.eq('F3', 'second freeze refused', st.err_has(st.try($q$select public.freeze_membership((select id from public.memberships where receipt_number='FRZ-1'), public.cairo_today() + 30, 3, null)$q$), 'FREEZE_ALREADY_OPEN'), 'ok');

-- F4: "End freeze and check in": ending today gives every unused day back, then check-in works
select st.eq('F4', 'reception ends freeze today', st.try($q$select public.unfreeze_membership((select f.id from public.membership_freezes f join public.memberships m on m.id=f.membership_id where m.receipt_number='FRZ-1'), public.cairo_today())$q$), 'ok');
select st.eq('F4b', 'then check-in works', st.try($q$select * from public.check_in_member((select member_id from public.memberships where receipt_number='FRZ-1'))$q$), 'ok');
:su
select st.eq('F4c', 'end date back to original, used 0', (select (m.end_date - e.end_date) || '/' || m.freeze_days_used from public.memberships m join e using (receipt_number) where receipt_number='FRZ-1'), '0/0');

-- F5: reception cannot go above the allowance
:rec
select st.eq('F5', 'reception 21 days refused (allowance 20)', st.err_has(st.try($q$select public.freeze_membership((select id from public.memberships where receipt_number='FRZ-2'), public.cairo_today(), 21, 'x')$q$), 'FREEZE_OVER_ALLOWANCE'), 'ok');
select st.eq('F5b', 'reception backdated start refused', st.err_has(st.try($q$select public.freeze_membership((select id from public.memberships where receipt_number='FRZ-2'), public.cairo_today() - 1, 5, 'x')$q$), 'FREEZE_OVER_ALLOWANCE'), 'ok');

-- F6: a branch manager can, but only with a reason
:mgr
select st.eq('F6', 'manager above allowance without reason refused', st.err_has(st.try($q$select public.freeze_membership((select id from public.memberships where receipt_number='FRZ-2'), public.cairo_today(), 25, '  ')$q$), 'FREEZE_REASON_REQUIRED'), 'ok');
-- Acceptance 1: freeze 14 days (started 5 days ago), end after 5 days -> original end + 5
select st.eq('F7', 'manager backdated 14-day freeze with reason', st.try($q$select public.freeze_membership((select id from public.memberships where receipt_number='FRZ-2'), public.cairo_today() - 5, 14, 'injury, doctor note')$q$), 'ok');
:su
select st.eq('F7b', 'end date + 14 immediately', (select (m.end_date - e.end_date)::text from public.memberships m join e using (receipt_number) where receipt_number='FRZ-2'), '14');
select st.eq('F7c', 'marked over allowance', (select f.over_allowance::text from public.membership_freezes f join public.memberships m on m.id=f.membership_id where m.receipt_number='FRZ-2'), 'true');
:rec
select st.eq('F7d', 'reception cannot end it on a past date', st.err_has(st.try($q$select public.unfreeze_membership((select f.id from public.membership_freezes f join public.memberships m on m.id=f.membership_id where m.receipt_number='FRZ-2'), public.cairo_today() - 1)$q$), 'FREEZE_BACKDATE_NOT_ALLOWED'), 'ok');
select st.eq('F7e', 'reception ends it today (after 5 days)', st.try($q$select public.unfreeze_membership((select f.id from public.membership_freezes f join public.memberships m on m.id=f.membership_id where m.receipt_number='FRZ-2'), null)$q$), 'ok');
:su
select st.eq('F7f', 'end date = original + 5, used 5, actual 5',
  (select (m.end_date - e.end_date) || '/' || m.freeze_days_used || '/' || f.actual_days from public.memberships m join e using (receipt_number) join public.membership_freezes f on f.membership_id = m.id where receipt_number='FRZ-2'), '5/5/5');

-- F8: another branch's staff cannot freeze
:recB
select st.eq('F8', 'branch B reception cannot freeze branch A membership', st.err_has(st.try($q$select public.freeze_membership('00000000-0000-0000-0000-000000000000'::uuid, public.cairo_today(), 3, null)$q$), 'MEMBERSHIP_NOT_FOUND'), 'ok');
:su
create temp table ids as select id, receipt_number from public.memberships where receipt_number like 'FRZ-%';
grant select on ids to authenticated;
:recB
select st.eq('F8b', 'branch B reception: other branch refused', st.err_has(st.try($q$select public.freeze_membership((select id from ids where receipt_number='FRZ-3'), public.cairo_today(), 3, null)$q$), 'NOT_AUTHORIZED'), 'ok');
select st.eq('F8c', 'branch B cannot read branch A freezes', (select count(*)::text from public.membership_freezes f where f.branch_id='f2ee0000-0000-4000-8000-0000000000b1'), '0');

-- F9: sales and coach are read only
:sales
select st.eq('F9', 'sales cannot freeze', st.err_has(st.try($q$select public.freeze_membership((select id from public.memberships where receipt_number='FRZ-3'), public.cairo_today(), 3, null)$q$), 'NOT_AUTHORIZED'), 'ok');
select st.eq('F9b', 'sales can read freezes', (select (count(*) > 0)::text from public.membership_freezes f where f.branch_id='f2ee0000-0000-4000-8000-0000000000b1'), 'true');
select st.eq('F9c', 'sales cannot insert a freeze row', st.err_has(st.try($q$insert into public.membership_freezes (membership_id, branch_id, start_date, planned_days) select id, branch_id, current_date, 3 from public.memberships where receipt_number='FRZ-3'$q$), 'permission denied'), 'ok');
:coach
select st.eq('F9d', 'coach cannot freeze', st.err_has(st.try($q$select public.freeze_membership((select id from ids where receipt_number='FRZ-3'), public.cairo_today(), 3, null)$q$), 'NOT_AUTHORIZED'), 'ok');

-- F10: counters and allowance only through the functions
:rec
select st.eq('F10', 'reception cannot write freeze_days_used directly', st.err_has(st.try($q$update public.memberships set freeze_days_used = 0 where receipt_number='FRZ-2'$q$), 'FREEZE_FIELDS_LOCKED'), 'ok');
select st.eq('F10b', 'reception cannot raise the allowance directly', st.err_has(st.try($q$update public.memberships set freeze_days_allowed = 300 where receipt_number='FRZ-3'$q$), 'FREEZE_ALLOWANCE_LOCKED'), 'ok');
select st.eq('F10c', 'reception cannot call set_membership_freeze_allowance', st.err_has(st.try($q$select public.set_membership_freeze_allowance((select id from public.memberships where receipt_number='FRZ-3'), 60, 3, null)$q$), 'NOT_AUTHORIZED'), 'ok');
:mgr
select st.eq('F10d', 'manager sets allowance', st.try($q$select public.set_membership_freeze_allowance((select id from public.memberships where receipt_number='FRZ-3'), 60, 3, 'VIP')$q$), 'ok');
:su
select st.eq('F10e', 'allowance saved', (select freeze_days_allowed || '/' || freeze_times_allowed from public.memberships where receipt_number='FRZ-3'), '60/3');

-- F11: a scheduled freeze can be cancelled before it starts
:rec
select st.eq('F11', 'schedule a freeze in 3 days', st.try($q$select public.freeze_membership((select id from public.memberships where receipt_number='FRZ-3'), public.cairo_today() + 3, 7, null)$q$), 'ok');
:su
select st.eq('F11b', 'not frozen today yet', (select ((public.membership_freeze_on(id)).id is null)::text from public.memberships where receipt_number='FRZ-3'), 'true');
:rec
select st.eq('F11c', 'cannot end a freeze that has not started', st.err_has(st.try($q$select public.unfreeze_membership((select f.id from public.membership_freezes f join public.memberships m on m.id=f.membership_id where m.receipt_number='FRZ-3' and f.cancelled_at is null), public.cairo_today())$q$), 'FREEZE_NOT_STARTED'), 'ok');
select st.eq('F11d', 'cancel it', st.try($q$select public.cancel_membership_freeze((select f.id from public.membership_freezes f join public.memberships m on m.id=f.membership_id where m.receipt_number='FRZ-3' and f.cancelled_at is null))$q$), 'ok');
:su
select st.eq('F11e', 'end date and days restored', (select (m.end_date - e.end_date) || '/' || m.freeze_days_used from public.memberships m join e using (receipt_number) where receipt_number='FRZ-3'), '0/0');

-- F12: start must be on or before the end date
:rec
select st.eq('F12', 'freeze after end refused', st.err_has(st.try($q$select public.freeze_membership((select id from public.memberships where receipt_number='FRZ-3'), public.cairo_today() + 200, 3, null)$q$), 'FREEZE_AFTER_END'), 'ok');

-- F13: alerts skip frozen memberships; freezing clears an expiring alert raised for the old end date
:su
update public.memberships set end_date = public.cairo_today() + 7 where receipt_number='FRZ-3';
select public.generate_membership_alerts();
select st.eq('F13', '7-day alert raised for the unfrozen membership', (select count(*)::text from public.membership_alerts a join public.memberships m on m.id=a.membership_id where m.receipt_number='FRZ-3' and a.alert_type='expiring_7_days'), '1');
:rec
select st.eq('F13b', 'freeze it 10 days', st.try($q$select public.freeze_membership((select id from public.memberships where receipt_number='FRZ-3'), public.cairo_today(), 10, null)$q$), 'ok');
:su
select st.eq('F13c', 'old expiring alert removed', (select count(*)::text from public.membership_alerts a join public.memberships m on m.id=a.membership_id where m.receipt_number='FRZ-3'), '0');
update public.memberships set end_date = public.cairo_today() + 7 where receipt_number='FRZ-3';
select public.generate_membership_alerts();
select st.eq('F13d', 'no alert while frozen even on the 7-day mark', (select count(*)::text from public.membership_alerts a join public.memberships m on m.id=a.membership_id where m.receipt_number='FRZ-3'), '0');

-- F14: every write is audited
select st.eq('F14', 'audit rows for freeze / unfreeze / cancel / allowance',
  (select string_agg(distinct action, ',' order by action) from public.admin_audit_log where action like 'membership_freeze%' or action = 'membership_unfreeze'),
  'membership_freeze,membership_freeze_allowance,membership_freeze_cancel,membership_unfreeze');

-- F15: renewal keeps working on a membership that was frozen before
:rec
select st.eq('F15', 'renew after a freeze', st.try($q$select public.renew_membership((select member_id from public.memberships where receipt_number='FRZ-2'),'f2ee0000-0000-4000-8000-0000000000f1','FRZ-2R',4000,0,'cash',null)$q$), 'ok');
:su
select st.eq('F15b', 'new membership has a fresh allowance', (select freeze_days_allowed || '/' || freeze_days_used from public.memberships where receipt_number='FRZ-2R'), '20/0');
