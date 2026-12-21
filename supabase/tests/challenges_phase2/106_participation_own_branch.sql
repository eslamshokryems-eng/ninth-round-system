-- Regression: a member enters a BRANCH or MULTI_BRANCH competition only for
-- their OWN branch (profiles.branch_id). Fixed in
-- 20261222000018_participation_requires_own_branch.sql.
--
-- Before the fix request_challenge_participation() only checked that the
-- branch the member CHOSE belonged to the competition, so a member of another
-- branch could enter a branch competition by choosing that branch (found in
-- the Dec 21 trial on the test copy: a Maadi member entered a Nasr City
-- competition).
--
-- Fixture: its own BRANCH competition for Main Branch (B), its own
-- MULTI_BRANCH competition for B and C, and three new members: one in B, one
-- in C, one with no branch. Every denial is checked twice: the refusal, and
-- that no participant row was written. All rows this file adds are removed at
-- the end.
\set ON_ERROR_STOP off

select id as ob_season from challenge_seasons order by created_at limit 1 \gset

insert into profiles (id, full_name, role, branch_id, date_of_birth, is_active) values
  ('00000000-0000-0000-0000-0000000000c1', 'Own Branch B Member', 'member', '00000000-0000-0000-0000-00000000000b', '1995-05-05', true),
  ('00000000-0000-0000-0000-0000000000c2', 'Own Branch C Member', 'member', '00000000-0000-0000-0000-00000000000c', '1995-05-05', true),
  ('00000000-0000-0000-0000-0000000000c3', 'No Branch Member',    'member', null,                                   '1995-05-05', true);
insert into challenge_display_names (profile_id, display_name) values
  ('00000000-0000-0000-0000-0000000000c1', 'Own Branch One'),
  ('00000000-0000-0000-0000-0000000000c2', 'Own Branch Two'),
  ('00000000-0000-0000-0000-0000000000c3', 'Own Branch Three');

set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001'; -- super admin creates both fixtures
select challenge_id as ob_branch from create_challenge(
  :'ob_season', 'Own Branch Fixture (B)', null, 'strength', 'boxing', 'BRANCH', '00000000-0000-0000-0000-00000000000b',
  'COUNT', 'reps', 'HIGHER_IS_BETTER', 5, now() - interval '1 day', now() + interval '7 days',
  now() + interval '8 days', now() + interval '14 days', '[]'::jsonb, null) \gset
select challenge_id as ob_multi from create_challenge(
  :'ob_season', 'Own Branch Fixture (B+C)', null, 'strength', 'boxing', 'MULTI_BRANCH', null,
  'COUNT', 'reps', 'HIGHER_IS_BETTER', 5, now() - interval '1 day', now() + interval '7 days',
  now() + interval '8 days', now() + interval '14 days', '[]'::jsonb,
  array['00000000-0000-0000-0000-00000000000b', '00000000-0000-0000-0000-00000000000c']::uuid[]) \gset
reset role;
update challenges set status = 'registration_open' where id in (:'ob_branch', :'ob_multi');

\echo '=== (1) a branch C member choosing branch B for a branch-B competition is refused ==='
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
select * from request_challenge_participation(:'ob_branch', '00000000-0000-0000-0000-00000000000b');
reset role;
select case when count(*) = 0 then 'NO_ROW' else 'ROW_WRITTEN' end as ob1
  from challenge_participants where challenge_id = :'ob_branch' and participant_profile_id = '00000000-0000-0000-0000-0000000000c2' \gset
\echo 'CONFIRM: (1) other-branch member row on the branch competition=' :ob1

\echo '=== (2) a branch C member choosing branch B for a B+C competition is refused ==='
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
select * from request_challenge_participation(:'ob_multi', '00000000-0000-0000-0000-00000000000b');
reset role;
select case when count(*) = 0 then 'NO_ROW' else 'ROW_WRITTEN' end as ob2
  from challenge_participants where challenge_id = :'ob_multi' and participant_profile_id = '00000000-0000-0000-0000-0000000000c2' \gset
\echo 'CONFIRM: (2) branch C member entering as branch B=' :ob2

\echo '=== (3) a member with no branch cannot enter a branch competition ==='
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c3';
select * from request_challenge_participation(:'ob_branch', '00000000-0000-0000-0000-00000000000b');
reset role;
select case when count(*) = 0 then 'NO_ROW' else 'ROW_WRITTEN' end as ob3
  from challenge_participants where challenge_id = :'ob_branch' and participant_profile_id = '00000000-0000-0000-0000-0000000000c3' \gset
\echo 'CONFIRM: (3) member with no branch=' :ob3

\echo '=== (4) POSITIVE: a branch B member enters the branch-B competition ==='
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c1';
select status as ob4_status, branch_id as ob4_branch from request_challenge_participation(:'ob_branch', '00000000-0000-0000-0000-00000000000b') \gset
reset role;
\echo 'CONFIRM: (4) own-branch entry status/branch=' :ob4_status '/' :ob4_branch

\echo '=== (5) POSITIVE: a branch C member enters the B+C competition for branch C ==='
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c2';
select status as ob5_status, branch_id as ob5_branch from request_challenge_participation(:'ob_multi', '00000000-0000-0000-0000-00000000000c') \gset
reset role;
\echo 'CONFIRM: (5) own-branch multi entry status/branch=' :ob5_status '/' :ob5_branch

\echo '=== (6) a member cannot move themselves to another branch to get around it ==='
set role authenticated;
set request.jwt.claim.sub = '00000000-0000-0000-0000-0000000000c3';
update profiles set branch_id = '00000000-0000-0000-0000-00000000000b' where id = '00000000-0000-0000-0000-0000000000c3';
reset role;
select case when branch_id is null then 'STILL_NO_BRANCH' else 'MOVED' end as ob6
  from profiles where id = '00000000-0000-0000-0000-0000000000c3' \gset
\echo 'CONFIRM: (6) member self-move=' :ob6

-- cleanup
delete from challenge_participants where challenge_id in (:'ob_branch', :'ob_multi');
delete from challenge_eligibility_rules where challenge_id in (:'ob_branch', :'ob_multi');
delete from challenge_branches where challenge_id in (:'ob_branch', :'ob_multi');
delete from challenges where id in (:'ob_branch', :'ob_multi');
delete from challenge_display_names where profile_id in ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c3');
delete from profiles where id in ('00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000c3');
select case when count(*) = 0 then 'CLEAN' else 'LEFTOVERS' end as ob_clean
  from profiles where id::text like '00000000-0000-0000-0000-0000000000c%' \gset
\echo 'CONFIRM: (final) own-branch fixture cleaned up=' :ob_clean
