-- LOCAL ONLY. Check-in analytics (20261229000005_check_in_analytics.sql), on the REAL schema.
-- Build the DB with tools/local-dev-stack/apply.sh (SKIP_SEED=1 is enough), then:
--   psql -d ninth_round_local -f supabase/tests/check_in_analytics/analytics_tests.sql
-- Every line prints PASS/FAIL. Creates its own branches, staff and members; never touches real data.
\set ON_ERROR_STOP on
\pset tuples_only on
\set su     'reset role; select set_config(''request.jwt.claims'','''',false);'
\set rec    'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"c4a10000-0000-4000-8000-00000000000c"}'',false); set role authenticated;'
\set mgr    'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"c4a10000-0000-4000-8000-00000000000d"}'',false); set role authenticated;'
\set sadmin 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"c4a10000-0000-4000-8000-00000000000f"}'',false); set role authenticated;'
\set salesA 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"c4a10000-0000-4000-8000-00000000000a"}'',false); set role authenticated;'
\set salesB 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"c4a10000-0000-4000-8000-00000000000b"}'',false); set role authenticated;'
\set recB   'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"c4a10000-0000-4000-8000-00000000001c"}'',false); set role authenticated;'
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

insert into public.branches (id, name) values ('c4a10000-0000-4000-8000-0000000000b1', 'Traffic test branch A'),
  ('c4a10000-0000-4000-8000-0000000000b2', 'Traffic test branch B') on conflict do nothing;
insert into auth.users (id, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
select v.id::uuid, v.email, 'x', '{}'::jsonb, now(), now()
from (values ('c4a10000-0000-4000-8000-00000000000a', 'traffic-sa@test.local'), ('c4a10000-0000-4000-8000-00000000000b', 'traffic-sb@test.local'),
             ('c4a10000-0000-4000-8000-00000000000c', 'traffic-rec@test.local'), ('c4a10000-0000-4000-8000-00000000000d', 'traffic-mgr@test.local'),
             ('c4a10000-0000-4000-8000-00000000000f', 'traffic-admin@test.local'), ('c4a10000-0000-4000-8000-00000000001c', 'traffic-rec-b@test.local')) v(id, email)
on conflict do nothing;
insert into public.profiles (id, role, branch_id, full_name) values
  ('c4a10000-0000-4000-8000-00000000000a', 'sales_employee', 'c4a10000-0000-4000-8000-0000000000b1', 'Traffic Sales A'),
  ('c4a10000-0000-4000-8000-00000000000b', 'sales_employee', 'c4a10000-0000-4000-8000-0000000000b1', 'Traffic Sales B'),
  ('c4a10000-0000-4000-8000-00000000000c', 'reception',      'c4a10000-0000-4000-8000-0000000000b1', 'Traffic Reception'),
  ('c4a10000-0000-4000-8000-00000000000d', 'branch_manager', 'c4a10000-0000-4000-8000-0000000000b1', 'Traffic Manager'),
  ('c4a10000-0000-4000-8000-00000000000f', 'super_admin',    null,                                   'Traffic Super Admin'),
  ('c4a10000-0000-4000-8000-00000000001c', 'reception',      'c4a10000-0000-4000-8000-0000000000b2', 'Traffic Reception B')
  on conflict (id) do update set role = excluded.role, branch_id = excluded.branch_id, full_name = excluded.full_name, is_active = true;
insert into public.membership_types (id, name, duration_days, price) values ('c4a10000-0000-4000-8000-0000000000f1', 'Traffic test month', 30, 1600),
  ('c4a10000-0000-4000-8000-0000000000f2', 'Traffic test PT', 30, 2000) on conflict do nothing;


:su
insert into auth.users (id, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
values ('c4a10000-0000-4000-8000-00000000000e', 'traffic-coach@test.local', 'x', '{}'::jsonb, now(), now()) on conflict do nothing;
insert into public.profiles (id, role, branch_id, full_name) values
  ('c4a10000-0000-4000-8000-00000000000e', 'coach', 'c4a10000-0000-4000-8000-0000000000b1', 'Traffic Coach')
  on conflict (id) do update set role = excluded.role, branch_id = excluded.branch_id, is_active = true;
\set coach 'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"c4a10000-0000-4000-8000-00000000000e"}'',false); set role authenticated;'

-- Members: M1, M2 boxing, M3 MMA; one member in branch B.
insert into public.members (id, branch_id, full_name, phone) values
  ('c4a10000-0000-4000-8000-000000000101', 'c4a10000-0000-4000-8000-0000000000b1', 'Traffic M1', '01040000001'),
  ('c4a10000-0000-4000-8000-000000000102', 'c4a10000-0000-4000-8000-0000000000b1', 'Traffic M2', '01040000002'),
  ('c4a10000-0000-4000-8000-000000000103', 'c4a10000-0000-4000-8000-0000000000b1', 'Traffic M3', '01040000003'),
  ('c4a10000-0000-4000-8000-000000000201', 'c4a10000-0000-4000-8000-0000000000b2', 'Traffic B1', '01040000004');
insert into public.memberships (member_id, branch_id, membership_type_id, receipt_number, price, discount, start_date, end_date, payment_method, program_type) values
  ('c4a10000-0000-4000-8000-000000000101', 'c4a10000-0000-4000-8000-0000000000b1', 'c4a10000-0000-4000-8000-0000000000f1', 'TRF-1', 1600, 0, '2026-11-15', '2027-03-01', 'cash', 'boxing'),
  ('c4a10000-0000-4000-8000-000000000102', 'c4a10000-0000-4000-8000-0000000000b1', 'c4a10000-0000-4000-8000-0000000000f1', 'TRF-2', 1600, 0, '2026-11-15', '2027-03-01', 'cash', 'boxing'),
  ('c4a10000-0000-4000-8000-000000000103', 'c4a10000-0000-4000-8000-0000000000b1', 'c4a10000-0000-4000-8000-0000000000f1', 'TRF-3', 1600, 0, '2026-11-15', '2027-03-01', 'cash', 'mma');
-- Week Sat 2026-12-05 .. Fri 2026-12-11 (Cairo = UTC+2 in December).
insert into public.check_ins (member_id, branch_id, checked_in_at, checked_in_by) values
  ('c4a10000-0000-4000-8000-000000000101', 'c4a10000-0000-4000-8000-0000000000b1', '2026-12-05 08:10:00+02', 'c4a10000-0000-4000-8000-00000000000c'),
  ('c4a10000-0000-4000-8000-000000000102', 'c4a10000-0000-4000-8000-0000000000b1', '2026-12-05 08:40:00+02', 'c4a10000-0000-4000-8000-00000000000c'),
  ('c4a10000-0000-4000-8000-000000000103', 'c4a10000-0000-4000-8000-0000000000b1', '2026-12-05 19:00:00+02', 'c4a10000-0000-4000-8000-00000000000d'),
  ('c4a10000-0000-4000-8000-000000000101', 'c4a10000-0000-4000-8000-0000000000b1', '2026-12-06 23:30:00+02', 'c4a10000-0000-4000-8000-00000000000c'),
  ('c4a10000-0000-4000-8000-000000000102', 'c4a10000-0000-4000-8000-0000000000b1', '2026-12-08 00:30:00+02', 'c4a10000-0000-4000-8000-00000000000c'),
  ('c4a10000-0000-4000-8000-000000000101', 'c4a10000-0000-4000-8000-0000000000b1', '2026-12-11 19:15:00+02', 'c4a10000-0000-4000-8000-00000000000c'),
  ('c4a10000-0000-4000-8000-000000000101', 'c4a10000-0000-4000-8000-0000000000b1', '2026-12-12 00:10:00+02', 'c4a10000-0000-4000-8000-00000000000c'),
  ('c4a10000-0000-4000-8000-000000000201', 'c4a10000-0000-4000-8000-0000000000b2', '2026-12-05 08:00:00+02', null);
insert into public.guest_visits (branch_id, visit_type, guest_name, guest_phone, visited_at, visit_day, checked_in_by) values
  ('c4a10000-0000-4000-8000-0000000000b1', 'free_trial', 'Traffic Guest', '+201040000009', '2026-12-05 19:30:00+02', '2026-12-05', 'c4a10000-0000-4000-8000-00000000000c');

-- T1-T6: the numbers
:mgr
select st.eq('T1', 'week: 6 member check-ins + 1 guest', (select (s->>'members') || '+' || (s->>'guests') from public.check_in_stats(null, '2026-12-05', '2026-12-11') s), '6+1');
select st.eq('T1b', 'matches a manual count on Cairo days', (select (public.check_in_stats(null, '2026-12-05', '2026-12-11')->>'members')),
  (select count(*)::text from public.check_ins where branch_id='c4a10000-0000-4000-8000-0000000000b1' and (checked_in_at at time zone 'Africa/Cairo')::date between '2026-12-05' and '2026-12-11'));
select st.eq('T2', '23:30 Cairo lands on Sunday Dec 6', (select (d->>'members') from jsonb_array_elements(public.check_in_stats(null, '2026-12-05', '2026-12-11')->'days') d where d->>'day' = '2026-12-06'), '1');
select st.eq('T2b', '00:30 Cairo lands on Tuesday Dec 8, not Monday', (select string_agg(d->>'day' || '=' || (d->>'members'), ',' order by d->>'day') from jsonb_array_elements(public.check_in_stats(null, '2026-12-05', '2026-12-11')->'days') d where d->>'day' in ('2026-12-07','2026-12-08')), '2026-12-07=0,2026-12-08=1');
select st.eq('T2c', 'heatmap: Sat 08 = 2, Sun 23 = 1, Tue 00 = 1',
  (select string_agg(c->>'weekday' || '/' || (c->>'hour') || '=' || (c->>'count'), ',' order by (c->>'weekday')::int, (c->>'hour')::int) from jsonb_array_elements(public.check_in_stats(null, '2026-12-05', '2026-12-11')->'heatmap') c where (c->>'weekday', c->>'hour') in (('0','8'),('1','23'),('3','0'))),
  '0/8=2,1/23=1,3/0=1');
select st.eq('T2d', 'the Saturday 00:10 after the week is outside it', (select count(*)::text from public.check_in_timeline(null, '2026-12-05', '2026-12-11') where cairo_day > '2026-12-11'), '0');
select st.eq('T3', 'busiest Saturday (4 with the guest), quietest Monday (0)', (select (s->'busiest_day'->>'day') || ' ' || (s->'busiest_day'->>'count') || ' / ' || (s->'quietest_day'->>'day') || ' ' || (s->'quietest_day'->>'count') from public.check_in_stats(null, '2026-12-05', '2026-12-11') s), '2026-12-05 4 / 2026-12-07 0');
select st.eq('T4', 'daily average = 7 / 7 days', (select s->>'daily_average' from public.check_in_stats(null, '2026-12-05', '2026-12-11') s), '1.0');
select st.eq('T5', 'unique members = 3', (select s->>'unique_members' from public.check_in_stats(null, '2026-12-05', '2026-12-11') s), '3');
select st.eq('T6', 'boxing only: 5, guests drop out', (select (s->>'members') || '+' || (s->>'guests') from public.check_in_stats(null, '2026-12-05', '2026-12-11', 'boxing') s), '5+0');
select st.eq('T6b', 'MMA only: 1', (select s->>'members' from public.check_in_stats(null, '2026-12-05', '2026-12-11', 'mma') s), '1');

-- T7: timeline
select st.eq('T7', 'timeline lists 7 rows', (select count(*)::text from public.check_in_timeline(null, '2026-12-05', '2026-12-11')), '7');
select st.eq('T7b', 'first row: M1 boxing 08:10 by Traffic Reception', (select person_name || ' ' || program_type || ' ' || cairo_time || ' ' || checked_in_by_name from public.check_in_timeline(null, '2026-12-05', '2026-12-11') limit 1), 'Traffic M1 boxing 08:10 Traffic Reception');
select st.eq('T7c', 'one heatmap cell (Saturday 08:00)', (select string_agg(person_name, ',' order by checked_in_at) from public.check_in_timeline(null, '2026-12-05', '2026-12-11', null, null, 0, 8)), 'Traffic M1,Traffic M2');
select st.eq('T7d', 'guests tab', (select string_agg(kind || ':' || person_name, ',') from public.check_in_timeline(null, '2026-12-05', '2026-12-11', null, 'guest')), 'guest:Traffic Guest');
select st.eq('T7e', 'a bad kind is refused', st.err_has(st.try($q$select * from public.check_in_timeline(null, '2026-12-05', '2026-12-11', null, 'staff')$q$), 'INVALID_KIND'), 'ok');

-- T8-T11: who may read
select st.eq('T8', 'manager cannot read another branch', st.err_has(st.try($q$select public.check_in_stats('c4a10000-0000-4000-8000-0000000000b2', '2026-12-05', '2026-12-11')$q$), 'NOT_AUTHORIZED'), 'ok');
select st.eq('T8b', 'a range over a year is refused', st.err_has(st.try($q$select public.check_in_stats(null, '2025-01-01', '2026-12-11')$q$), 'INVALID_RANGE'), 'ok');
:coach
select st.eq('T9', 'coach has no access', st.err_has(st.try($q$select public.check_in_stats(null, public.cairo_today(), public.cairo_today())$q$), 'NOT_AUTHORIZED'), 'ok');
:salesA
select st.eq('T9b', 'sales has no access', st.err_has(st.try($q$select public.check_in_stats(null, public.cairo_today(), public.cairo_today())$q$), 'NOT_AUTHORIZED'), 'ok');
:rec
select st.eq('T10', 'reception reads this week', st.try($q$select public.check_in_stats(null, public.cairo_today() - public.gym_weekday(public.cairo_today()), public.cairo_today() - public.gym_weekday(public.cairo_today()) + 6)$q$), 'ok');
select st.eq('T10b', 'reception cannot read an older week', st.err_has(st.try($q$select public.check_in_stats(null, '2026-12-05', '2026-12-11')$q$), 'RANGE_NOT_ALLOWED'), 'ok');
select st.eq('T10c', 'nor its timeline', st.err_has(st.try($q$select * from public.check_in_timeline(null, '2026-12-05', '2026-12-11')$q$), 'RANGE_NOT_ALLOWED'), 'ok');
:sadmin
select st.eq('T11', 'super admin must choose a branch', st.err_has(st.try($q$select public.check_in_stats(null, '2026-12-05', '2026-12-11')$q$), 'BRANCH_REQUIRED'), 'ok');
select st.eq('T11b', 'super admin reads branch B', (select s->>'members' from public.check_in_stats('c4a10000-0000-4000-8000-0000000000b2', '2026-12-05', '2026-12-11') s), '1');
:su
select st.eq('T12', 'weekday: Saturday 0, Friday 6', public.gym_weekday('2026-12-05') || ',' || public.gym_weekday('2026-12-11'), '0,6');
select st.eq('T13', 'functions run as the caller (security invoker)', (select string_agg(proname || '=' || prosecdef, ',' order by proname) from pg_proc where proname in ('check_in_stats','check_in_timeline','check_in_analytics_branch')), 'check_in_analytics_branch=false,check_in_stats=false,check_in_timeline=false');

-- T14: 90 days on one branch stays fast (about 9,000 check-ins)
insert into public.members (branch_id, full_name, phone)
select 'c4a10000-0000-4000-8000-0000000000b1', 'Traffic Load ' || g, '0105' || lpad(g::text, 7, '0') from generate_series(1, 100) g;
insert into public.check_ins (member_id, branch_id, checked_in_at)
select m.id, 'c4a10000-0000-4000-8000-0000000000b1', ('2026-08-01'::date + d)::timestamp at time zone 'Africa/Cairo' + make_interval(hours => 6 + (abs(hashtext(m.id::text || d)) % 16))
  from public.members m, generate_series(0, 89) d where m.full_name like 'Traffic Load %';
:mgr
select clock_timestamp() as t0 \gset
select (public.check_in_stats(null, '2026-08-01', '2026-10-29')->>'members')::int > 8000 as big \gset
select st.eq('T14', '90 days with 9,000 check-ins in under 2 seconds', (extract(epoch from clock_timestamp() - :'t0'::timestamptz) < 2)::text, 'true');
