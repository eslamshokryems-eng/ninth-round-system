-- LOCAL ONLY. renew_membership() manual start date (20261129000001). Run on a throw-away DB built from all migrations.
\set ON_ERROR_STOP on
\pset tuples_only on
\set admin 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"aea7db27-3aaa-4701-aed2-f1b49127bdda"}'',false);'
create schema if not exists rsd;
create or replace function rsd.eq(id text, label text, got text, want text) returns text language sql as
  $$ select case when got is not distinct from want then 'PASS  ' else 'FAIL  ' end || id || ' ' || label || case when got is distinct from want then ' (got ' || coalesce(got,'NULL') || ', want ' || coalesce(want,'NULL') || ')' else '' end $$;
create or replace function rsd.member(p_name text, p_phone text, p_type text, p_start date) returns uuid language sql as $$
  select member_id from public.register_membership(p_branch_id => '11111111-1111-1111-1111-111111111111', p_full_name => p_name, p_phone => p_phone,
    p_gender => 'male', p_date_of_birth => null, p_national_id => null, p_membership_type_id => (select id from membership_types where name = p_type),
    p_receipt_number => 'RSD-' || p_phone, p_price => 1000, p_discount => 0, p_start_date => p_start, p_payment_method => 'cash', p_notes => null) $$;
create or replace function rsd.t(n text) returns uuid language sql as $$ select id from membership_types where name = n $$;
:admin
\o /dev/null
select set_config('rsd.a', rsd.member('RSD A', '01055550001', 'One Month', current_date - 5)::text, false);   -- active, ends today+25
select set_config('rsd.b', rsd.member('RSD B', '01055550002', 'One Month', current_date - 40)::text, false);  -- lapsed, ended today-10
select set_config('rsd.c', rsd.member('RSD C', '01055550003', 'One Month', current_date)::text, false);
select set_config('rsd.d', rsd.member('RSD D', '01055550004', 'One Month', current_date)::text, false);
select set_config('rsd.e', rsd.member('RSD E', '01055550005', 'One Month', current_date)::text, false);
\o
-- 20261229000003_flexible_sale_form.sql adds 8 optional arguments (12 -> 20); still exactly one function.
select rsd.eq('R01', 'exactly one renew_membership function (old 10/11/12-argument versions replaced)',
  (select string_agg(pronargs::text, ',') from pg_proc where proname = 'renew_membership' and pronamespace = 'public'::regnamespace), '20');
-- no date: unchanged rule
select rsd.eq('R02', 'no start date, active member -> start = current end date, end = start + 30',
  (select start_date || '|' || end_date from public.renew_membership(p_member_id => current_setting('rsd.a')::uuid, p_membership_type_id => rsd.t('One Month'),
     p_receipt_number => 'RSD-R2', p_price => 900, p_discount => 0, p_payment_method => 'cash', p_notes => null, p_sold_by => null)),
  ((current_date + 25) || '|' || (current_date + 55)));
select rsd.eq('R03', 'no start date, lapsed member -> start = today',
  (select start_date || '|' || end_date from public.renew_membership(p_member_id => current_setting('rsd.b')::uuid, p_membership_type_id => rsd.t('One Month'),
     p_receipt_number => 'RSD-R3', p_price => 900, p_discount => 0, p_payment_method => 'cash', p_notes => null)),
  (current_date || '|' || (current_date + 30)));
-- manual dates
select rsd.eq('R04', 'manual PAST start date accepted as given (no warning / block)',
  (select start_date || '|' || end_date from public.renew_membership(p_member_id => current_setting('rsd.c')::uuid, p_membership_type_id => rsd.t('Three Months'),
     p_receipt_number => 'RSD-R4', p_price => 2500, p_discount => 0, p_payment_method => 'cash', p_notes => null, p_sold_by => null, p_start_date => date '2026-10-01')),
  '2026-10-01|2026-12-30');
select rsd.eq('R05', 'manual FUTURE start date accepted; end = start + 60 for "2 months"',
  (select start_date || '|' || end_date from public.renew_membership(p_member_id => current_setting('rsd.d')::uuid, p_membership_type_id => rsd.t('2 months'),
     p_receipt_number => 'RSD-R5', p_price => 1800, p_discount => 0, p_payment_method => 'cash', p_notes => 'Upgraded from One Month to 2 months', p_sold_by => null, p_start_date => date '2027-01-10')),
  '2027-01-10|2027-03-11');
select rsd.eq('R06', 'previous membership closed, exactly one active, payment recorded once',
  (select string_agg(status::text, ',' order by created_at) || '/' || (select count(*) from membership_payments mp join memberships m on m.id = mp.membership_id where m.member_id = current_setting('rsd.d')::uuid)
     from memberships where member_id = current_setting('rsd.d')::uuid), 'expired,active/2');
select rsd.eq('R07', 'audit log records the dates and whether they were entered by hand',
  (select string_agg((after->>'start_date') || ':' || (after->>'manual_start_date'), ',' order by created_at) from admin_audit_log
    where action = 'renew_membership' and (after->>'member_id') in (current_setting('rsd.a'), current_setting('rsd.c'))),
  ((current_date + 25) || ':false,2026-10-01:true'));
-- older call shapes keep working (mobile app / app version currently deployed)
select rsd.eq('R08', 'call without p_sold_by and p_start_date (10 named arguments) still works',
  (select (end_date - start_date)::text from public.renew_membership(p_member_id => current_setting('rsd.e')::uuid, p_membership_type_id => rsd.t('One Month'),
     p_receipt_number => 'RSD-R8', p_price => 900, p_discount => 0, p_payment_method => 'cash', p_notes => null, p_coach_id => null, p_session_count => null, p_program_type => null)), '30');
select rsd.eq('R09', 'execute granted to authenticated, security invoker kept (RLS applies)',
  (select has_function_privilege('authenticated', p.oid, 'execute')::text || '/' || (not p.prosecdef)::text from pg_proc p where proname = 'renew_membership' and pronamespace = 'public'::regnamespace), 'true/true');
create or replace function rsd.try_bad_date() returns text language plpgsql as $f$
begin
  perform public.renew_membership(p_member_id => current_setting('rsd.e')::uuid, p_membership_type_id => rsd.t('One Month'),
    p_receipt_number => 'RSD-R10', p_price => 900, p_discount => 0, p_payment_method => 'cash', p_notes => null, p_start_date => '2026-02-30');
  return 'accepted';
exception when others then return 'rejected';
end $f$;
select rsd.eq('R10', 'impossible date (2026-02-30) rejected by the database, nothing written',
  rsd.try_bad_date() || '/' || (select count(*) from memberships where receipt_number = 'RSD-R10'), 'rejected/0');
