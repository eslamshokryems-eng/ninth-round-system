-- Who may read season points (LOCAL ONLY, run by run.sh on a throwaway database). Every check prints
--   CONFIRM: <name>= <observed>
\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned

\set A '''bbbb0001-0000-4000-8000-000000000001'''
\set B '''bbbb0007-0000-4000-8000-000000000007'''
\set C '''bbbb0002-0000-4000-8000-000000000002'''
\set MGR '''aaaa0001-0000-4000-8000-000000000001'''
\set COACH '''aaaa0002-0000-4000-8000-000000000002'''

begin;  -- rolled back at the end, so the same database serves the run before and the run after the migration

create function pg_temp.try(p_sql text) returns text language plpgsql as $$
declare v text;
begin
  execute p_sql into v;
  return coalesce(v, 'none');
exception when others then
  return 'ERR ' || sqlstate;
end;
$$;
-- What one account gets from one view: "name:rank:points"; a hidden total reads "hidden".
create function pg_temp.board(p_view text) returns text language sql as $$
  select pg_temp.try(format(
    $q$select string_agg(display_name || ':' || rank || ':' || coalesce(total_points::int::text, 'hidden'), ' ' order by rank, display_name)
       from %I where season_id = 'dddd0001-0000-4000-8000-000000000001'$q$, p_view));
$$;
create function pg_temp.as_user(p_id text) returns text language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, false);
$$;

-- One GLOBAL competition. A and C compete for branch 1, B for branch 2. Points: B 100, A 90, C 90 (a tie).
insert into challenge_seasons (id, name, starts_at, ends_at, status, created_by)
values ('dddd0001-0000-4000-8000-000000000001', 'Points season', current_date - 10, current_date + 80, 'active', :MGR);
insert into challenges (id, season_id, title, category, scope, measurement_type, measurement_unit, scoring_direction,
                        registration_start_at, registration_end_at, starts_at, ends_at, status, created_by)
values ('dddd0002-0000-4000-8000-000000000002', 'dddd0001-0000-4000-8000-000000000001', 'Points test', 'strength',
        'GLOBAL', 'NUMERIC', 'kg', 'HIGHER_IS_BETTER', now() - interval '9 days', now() - interval '5 days',
        now() - interval '4 days', now() + interval '20 days', 'active', :MGR);
insert into challenge_display_names (profile_id, display_name) values (:A, 'PointsA'), (:B, 'PointsB'), (:C, 'PointsC')
on conflict (profile_id) do update set display_name = excluded.display_name;
insert into challenge_participants (challenge_id, participant_profile_id, status, eligibility_result, branch_id)
select 'dddd0002-0000-4000-8000-000000000002', id, 'approved', true, branch_id from profiles where id in (:A, :B, :C);
insert into challenge_results (id, challenge_id, participant_profile_id, entered_by_profile_id, result_value, measurement_unit, performed_at, status) values
  ('dddd0003-0000-4000-8000-00000000000a', 'dddd0002-0000-4000-8000-000000000002', :A, :COACH,  90, 'kg', now(), 'approved'),
  ('dddd0003-0000-4000-8000-00000000000b', 'dddd0002-0000-4000-8000-000000000002', :B, :COACH, 100, 'kg', now(), 'approved'),
  ('dddd0003-0000-4000-8000-00000000000c', 'dddd0002-0000-4000-8000-000000000002', :C, :COACH,  90, 'kg', now(), 'approved');
insert into challenge_points_ledger (season_id, challenge_id, participant_profile_id, result_id, points_delta, reason, created_by) values
  ('dddd0001-0000-4000-8000-000000000001', 'dddd0002-0000-4000-8000-000000000002', :A, 'dddd0003-0000-4000-8000-00000000000a',  90, 'test', :MGR),
  ('dddd0001-0000-4000-8000-000000000001', 'dddd0002-0000-4000-8000-000000000002', :B, 'dddd0003-0000-4000-8000-00000000000b', 100, 'test', :MGR),
  ('dddd0001-0000-4000-8000-000000000001', 'dddd0002-0000-4000-8000-000000000002', :C, 'dddd0003-0000-4000-8000-00000000000c',  90, 'test', :MGR);

\set OVERALL '''challenge_season_leaderboard_overall'''
\set BRANCH '''challenge_season_leaderboard_by_branch'''

set local role authenticated;
select pg_temp.as_user(:A) \gset ignored_
select 'CONFIRM: member A, overall= ' || pg_temp.board(:OVERALL);
select 'CONFIRM: member A, by branch= ' || pg_temp.board(:BRANCH);
-- A hidden total must not be found by filtering on it either.
select 'CONFIRM: member A, rows found by filtering on points= ' || count(*) from challenge_season_leaderboard_overall
  where season_id = 'dddd0001-0000-4000-8000-000000000001' and total_points >= 0;
select 'CONFIRM: member A, by branch, rows found by filtering on points= ' || count(*) from challenge_season_leaderboard_by_branch
  where season_id = 'dddd0001-0000-4000-8000-000000000001' and total_points >= 0;
-- Nor by adding up or sorting.
select 'CONFIRM: member A, highest total and sum of totals= ' || max(total_points)::int || ' ' || sum(total_points)::int from challenge_season_leaderboard_overall
  where season_id = 'dddd0001-0000-4000-8000-000000000001';
select 'CONFIRM: member A, by branch, highest total and sum of totals= ' || max(total_points)::int || ' ' || sum(total_points)::int from challenge_season_leaderboard_by_branch
  where season_id = 'dddd0001-0000-4000-8000-000000000001';
select 'CONFIRM: member A, points rows of others= ' || count(*) from challenge_points_ledger where participant_profile_id <> :A;
select pg_temp.as_user(:B) \gset ignored_
select 'CONFIRM: member B, overall= ' || pg_temp.board(:OVERALL);
select 'CONFIRM: member B, by branch= ' || pg_temp.board(:BRANCH);

-- Every staff role, on both views. One spare account takes each role in turn.
reset role;
create temp table seen (who text, board text);
grant all on seen to authenticated;
do $$
declare r text;
begin
  foreach r in array array['coach', 'nutritionist', 'reception', 'sales_employee', 'branch_manager', 'super_admin'] loop
    set local session_replication_role = replica;
    update profiles set role = r::user_role where id = 'bbbb0012-0000-4000-8000-000000000012';
    set local session_replication_role = origin;
    perform pg_temp.as_user('bbbb0012-0000-4000-8000-000000000012');
    set local role authenticated;
    insert into seen values (r || ', overall', pg_temp.board('challenge_season_leaderboard_overall')),
                            (r || ', by branch', pg_temp.board('challenge_season_leaderboard_by_branch'));
    reset role;
  end loop;
end $$;
select 'CONFIRM: ' || who || '= ' || board from seen;

-- A deactivated member, then nobody at all.
set local session_replication_role = replica;
update profiles set is_active = false where id = :A;
set local session_replication_role = origin;
set local role authenticated;
select pg_temp.as_user(:A) \gset ignored_
select 'CONFIRM: deactivated member, overall= ' || pg_temp.board(:OVERALL);
select 'CONFIRM: deactivated member, by branch= ' || pg_temp.board(:BRANCH);
reset role;
select set_config('request.jwt.claims', '{"role":"anon"}', false) \gset ignored_
set local role anon;
select 'CONFIRM: not signed in, overall= ' || pg_temp.board(:OVERALL);
select 'CONFIRM: not signed in, by branch= ' || pg_temp.board(:BRANCH);
select set_config('request.jwt.claims', '', false) \gset ignored_
reset role;
set local role authenticated;
select 'CONFIRM: signed-in role without an account, overall= ' || pg_temp.board(:OVERALL);
reset role;

-- The migration may change values only: same columns, types, options and grants.
select 'SHAPE: ' || c.relname || ' ' || coalesce(c.relacl::text, '') || ' ' || coalesce(c.reloptions::text, '') || ' ' ||
  (select string_agg(attname || ' ' || format_type(atttypid, atttypmod), ',' order by attnum) from pg_attribute where attrelid = c.oid and attnum > 0)
from pg_class c where c.relname in (:OVERALL, :BRANCH) order by 1;

rollback;
