-- Member privacy checks for Challenges (LOCAL ONLY — run by run.sh against a throwaway database built from the
-- real migrations by tools/local-dev-stack/apply.sh). Every check prints one line:
--   CONFIRM: <name>= <observed>
-- and run.sh compares each one with the expected value.
--
-- Accounts (from tools/local-dev-stack/10_seed_demo.sql):
--   member A  bbbb0001-… (branch 1)      member B  bbbb0007-… (branch 2)      member C  bbbb0002-… (branch 1)
--   coach 1   aaaa0002-… (branch 1)      manager   aaaa0001-… (branch 1)
\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned

\set A '''bbbb0001-0000-4000-8000-000000000001'''
\set B '''bbbb0007-0000-4000-8000-000000000007'''
\set C '''bbbb0002-0000-4000-8000-000000000002'''
\set COACH '''aaaa0002-0000-4000-8000-000000000002'''
\set MGR '''aaaa0001-0000-4000-8000-000000000001'''

-- Runs one statement as the current role and reports OK or the SQLSTATE, so refusals are data, not aborts.
create or replace function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'OK';
exception when others then
  return 'ERR ' || sqlstate;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Setup, as the database owner: one active GLOBAL competition with three participants.
--   A: approved result 100, two ledger rows       B: approved result 90, a review with a private note
--   C: a PENDING result 95 (not yet reviewed, so nobody but C and staff should see it)
-- ---------------------------------------------------------------------------------------------------------------
insert into challenge_seasons (id, name, starts_at, ends_at, status, created_by)
values ('cccc0001-0000-4000-8000-000000000001', 'Privacy season', current_date - 10, current_date + 80, 'active', :MGR);

insert into challenges (id, season_id, title, category, scope, measurement_type, measurement_unit, scoring_direction,
                        registration_start_at, registration_end_at, starts_at, ends_at, status, created_by)
values ('cccc0002-0000-4000-8000-000000000002', 'cccc0001-0000-4000-8000-000000000001', 'Privacy test', 'strength',
        'GLOBAL', 'NUMERIC', 'kg', 'HIGHER_IS_BETTER', now() - interval '9 days', now() - interval '5 days',
        now() - interval '4 days', now() + interval '20 days', 'active', :MGR);

insert into challenge_display_names (profile_id, display_name) values
  (:A, 'Privacy Ali'), (:B, 'Privacy Mona'), (:C, 'Privacy Omar')
on conflict (profile_id) do update set display_name = excluded.display_name;

insert into challenge_participants (challenge_id, participant_profile_id, status, eligibility_result, designated_coach_id, branch_id)
select 'cccc0002-0000-4000-8000-000000000002', p.id, 'approved', true, :COACH, p.branch_id
from profiles p where p.id in (:A, :B, :C);

insert into challenge_results (id, challenge_id, participant_profile_id, entered_by_profile_id, result_value, measurement_unit, performed_at, status) values
  ('cccc0003-0000-4000-8000-00000000000a', 'cccc0002-0000-4000-8000-000000000002', :A, :COACH, 100, 'kg', now() - interval '2 days', 'approved'),
  ('cccc0003-0000-4000-8000-00000000000b', 'cccc0002-0000-4000-8000-000000000002', :B, :COACH,  90, 'kg', now() - interval '2 days', 'approved'),
  ('cccc0003-0000-4000-8000-00000000000c', 'cccc0002-0000-4000-8000-000000000002', :C, :COACH,  95, 'kg', now() - interval '1 day',  'pending');

insert into challenge_result_reviews (result_id, reviewer_profile_id, decision, notes) values
  ('cccc0003-0000-4000-8000-00000000000b', :MGR, 'approved', 'PRIVATE NOTE ABOUT MONA');

insert into challenge_points_ledger (season_id, challenge_id, participant_profile_id, result_id, points_delta, reason, created_by) values
  ('cccc0001-0000-4000-8000-000000000001', 'cccc0002-0000-4000-8000-000000000002', :A, 'cccc0003-0000-4000-8000-00000000000a', 100, 'rank 1', :MGR),
  ('cccc0001-0000-4000-8000-000000000001', 'cccc0002-0000-4000-8000-000000000002', :B, 'cccc0003-0000-4000-8000-00000000000b',  90, 'rank 2', :MGR);

-- ---------------------------------------------------------------------------------------------------------------
-- 1. What member A can READ.
-- ---------------------------------------------------------------------------------------------------------------
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :A, 'role', 'authenticated')::text, false);

select 'CONFIRM: (1) participations of other members visible= ' || count(*) from challenge_participants where participant_profile_id <> :A;
select 'CONFIRM: (1b) own participation visible= ' || count(*) from challenge_participants where participant_profile_id = :A;
select 'CONFIRM: (2) another member''s PENDING result visible= ' || count(*) from challenge_results where status <> 'approved' and participant_profile_id <> :A;
select 'CONFIRM: (3) other members'' points ledger rows visible= ' || count(*) from challenge_points_ledger where participant_profile_id <> :A;
select 'CONFIRM: (4) other members'' result reviews visible= ' || count(*) from challenge_result_reviews r join challenge_results cr on cr.id = r.result_id where cr.participant_profile_id <> :A;
select 'CONFIRM: (4b) private review note readable= ' || count(*) from challenge_result_reviews where notes like '%PRIVATE NOTE%';
select 'CONFIRM: (5) other profiles visible= ' || count(*) from profiles where id <> :A;
select 'CONFIRM: (6) gym member records visible (not own)= ' || count(*) from members where linked_profile_id is distinct from :A::uuid;
select 'CONFIRM: (6b) memberships visible (not own)= ' || count(*) from memberships ms where not exists (select 1 from members m where m.id = ms.member_id and m.linked_profile_id = :A::uuid);
select 'CONFIRM: (6c) payments visible= ' || count(*) from membership_payments;

-- The leaderboard itself: who is on it and what it shows.
select 'CONFIRM: (7) leaderboard rows (approved only)= ' || count(*) || ' names=' || string_agg(display_name, ',' order by overall_rank)
from challenge_leaderboard where challenge_id = 'cccc0002-0000-4000-8000-000000000002';
-- Everybody's rank, but only my own points (20261222000022).
select 'CONFIRM: (7b) season leaderboard= ' || string_agg(display_name || ':' || rank || ':' || coalesce(total_points::int::text, 'hidden'), ',' order by rank)
from challenge_season_leaderboard_overall where season_id = 'cccc0001-0000-4000-8000-000000000001';
select 'CONFIRM: (7c) season leaderboard by branch= ' || string_agg(display_name || ':' || coalesce(total_points::int::text, 'hidden'), ',' order by display_name)
from challenge_season_leaderboard_by_branch where season_id = 'cccc0001-0000-4000-8000-000000000001';
reset role;

-- Column audit of every leaderboard view: nothing that identifies or reaches a person outside the leaderboard.
select 'CONFIRM: (8) leaderboard columns with contact/membership/payment data= ' || count(*)
from information_schema.columns
where table_schema = 'public'
  and table_name in ('challenge_leaderboard', 'challenge_season_leaderboard_overall', 'challenge_season_leaderboard_by_branch')
  and column_name ~* '(phone|mobile|email|whatsapp|address|birth|national|membership|payment|amount|price|paid|full_name|first_name|last_name|member_code)';
select 'CONFIRM: (8b) display names table columns= ' || string_agg(column_name, ',' order by ordinal_position)
from information_schema.columns where table_schema = 'public' and table_name = 'challenge_display_names';

-- ---------------------------------------------------------------------------------------------------------------
-- 2. What member A can WRITE (every write must go through a guarded RPC; direct writes are refused).
-- ---------------------------------------------------------------------------------------------------------------
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :A, 'role', 'authenticated')::text, false);

select 'CONFIRM: (9) direct insert of a result= ' || pg_temp.try(format(
  'insert into challenge_results (challenge_id, participant_profile_id, entered_by_profile_id, result_value, measurement_unit, performed_at, status) values (%L, %L, %L, 999, ''kg'', now(), ''approved'')',
  'cccc0002-0000-4000-8000-000000000002', 'bbbb0001-0000-4000-8000-000000000001', 'bbbb0001-0000-4000-8000-000000000001'));
select 'CONFIRM: (9b) direct update of another member''s result= ' || pg_temp.try(
  'update challenge_results set result_value = 1 where id = ''cccc0003-0000-4000-8000-00000000000b''');
select 'CONFIRM: (9c) direct delete of another member''s points= ' || pg_temp.try(
  'delete from challenge_points_ledger where participant_profile_id = ''bbbb0007-0000-4000-8000-000000000007''');
select 'CONFIRM: (9d) rename another member directly= ' || pg_temp.try(
  'update challenge_display_names set display_name = ''hacked'' where profile_id = ''bbbb0007-0000-4000-8000-000000000007''');
select 'CONFIRM: (9e) truncate the leaderboard results= ' || pg_temp.try('truncate challenge_results');
select 'CONFIRM: (10) member submits a result for themselves= ' || pg_temp.try(
  'select public.submit_challenge_result(''cccc0002-0000-4000-8000-000000000002'', ''bbbb0001-0000-4000-8000-000000000001'', 999, null, now())');
select 'CONFIRM: (10b) member approves the pending result of another member= ' || pg_temp.try(
  'select public.approve_challenge_result(''cccc0003-0000-4000-8000-00000000000c'', null)');
select 'CONFIRM: (10c) member designates a coach= ' || pg_temp.try(
  'select public.designate_challenge_coach(''cccc0002-0000-4000-8000-000000000002'', ''bbbb0007-0000-4000-8000-000000000007'', null)');
select 'CONFIRM: (10d) member changes the competition status= ' || pg_temp.try(
  'select public.set_challenge_status(''cccc0002-0000-4000-8000-000000000002'', ''completed'', null)');
select 'CONFIRM: (11) member sets their own display name= ' || pg_temp.try('select public.set_challenge_display_name(''Ali Renamed'')');
reset role;
select 'CONFIRM: (11b) names after that call= ' || string_agg(display_name, ',' order by display_name)
from challenge_display_names where profile_id in (:A, :B);
select 'CONFIRM: (11c) data intact after member write attempts= results=' || (select count(*) from challenge_results where challenge_id = 'cccc0002-0000-4000-8000-000000000002')
  || ' B_value=' || (select result_value::int from challenge_results where id = 'cccc0003-0000-4000-8000-00000000000b')
  || ' ledger=' || (select count(*) from challenge_points_ledger where challenge_id = 'cccc0002-0000-4000-8000-000000000002')
  || ' C_status=' || (select status from challenge_results where id = 'cccc0003-0000-4000-8000-00000000000c')
  || ' challenge=' || (select status from challenges where id = 'cccc0002-0000-4000-8000-000000000002');

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Someone holding only the public anon key.
-- ---------------------------------------------------------------------------------------------------------------
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select 'CONFIRM: (12) anon reads the leaderboard= ' || pg_temp.try('select count(*) from challenge_leaderboard');
select 'CONFIRM: (12b) anon reads results= ' || pg_temp.try('select count(*) from challenge_results');
select 'CONFIRM: (12c) anon calls submit_challenge_result= ' || pg_temp.try(
  'select public.submit_challenge_result(''cccc0002-0000-4000-8000-000000000002'', ''bbbb0001-0000-4000-8000-000000000001'', 1, null, now())');
select 'CONFIRM: (12d) anon calls set_challenge_display_name= ' || pg_temp.try('select public.set_challenge_display_name(''anon'')');
reset role;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Staff still work (the revokes must not break the real paths).
-- ---------------------------------------------------------------------------------------------------------------
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :COACH, 'role', 'authenticated')::text, false);
select 'CONFIRM: (13) coach sees all three participants= ' || count(*) from challenge_participants where challenge_id = 'cccc0002-0000-4000-8000-000000000002';
select 'CONFIRM: (13b) coach sees the pending result= ' || count(*) from challenge_results where id = 'cccc0003-0000-4000-8000-00000000000c';
select set_config('request.jwt.claims', json_build_object('sub', :MGR, 'role', 'authenticated')::text, false);
select 'CONFIRM: (13c) manager approves the pending result= ' || pg_temp.try(
  'select public.approve_challenge_result(''cccc0003-0000-4000-8000-00000000000c'', null)');
reset role;
select 'CONFIRM: (13d) pending result after manager approval= ' || status from challenge_results where id = 'cccc0003-0000-4000-8000-00000000000c';
