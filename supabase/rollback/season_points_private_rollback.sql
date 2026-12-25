-- Rollback for 20261222000022_season_points_private.sql. NOT a migration: it is never applied automatically.
-- Puts back both season views exactly as 20261222000004 created them. No data is touched by the migration or by this
-- file; columns and grants stay as they are. It REOPENS the leak: every signed-in member can read everybody's
-- total_points again. The app works either way.
begin;
create or replace view challenge_season_leaderboard_overall with (security_invoker = false) as
select
  l.season_id,
  l.participant_profile_id,
  d.display_name,
  sum(l.points_delta) as total_points,
  rank() over (partition by l.season_id order by sum(l.points_delta) desc) as rank
from challenge_points_ledger l
join challenge_display_names d on d.profile_id = l.participant_profile_id
where auth_role() is not null
group by l.season_id, l.participant_profile_id, d.display_name;

create or replace view challenge_season_leaderboard_by_branch with (security_invoker = false) as
select
  l.season_id,
  cp.branch_id,
  l.participant_profile_id,
  d.display_name,
  sum(l.points_delta) as total_points,
  rank() over (partition by l.season_id, cp.branch_id order by sum(l.points_delta) desc) as rank
from challenge_points_ledger l
join challenge_participants cp on cp.challenge_id = l.challenge_id and cp.participant_profile_id = l.participant_profile_id
join challenge_display_names d on d.profile_id = l.participant_profile_id
where auth_role() is not null
group by l.season_id, cp.branch_id, l.participant_profile_id, d.display_name;
commit;
