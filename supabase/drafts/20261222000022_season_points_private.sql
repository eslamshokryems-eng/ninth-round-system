-- DRAFT. Not applied to any remote project. It lives outside supabase/migrations/ on purpose, so that
-- `supabase db push` cannot pick it up. Once approved: move it into supabase/migrations/, and change check (7b)
-- of supabase/tests/member_privacy/run.sh, which expects the old behaviour.
--
-- Season points are private to the member who earned them. Until now both season views gave every signed-in
-- member everybody's total_points, and only the app hid them.
--
-- After this, total_points is NULL on other people's rows when the reader is a member. Everything else stays:
-- the rows, fight names and ranks; the columns, their order and types; the grants (create or replace keeps
-- them); and the gate that shows nothing to anonymous or deactivated accounts. Staff still see every total.
-- The staff roles are listed, so a role added later sees nothing extra until somebody decides it should.

create or replace view challenge_season_leaderboard_overall with (security_invoker = false) as
select
  l.season_id,
  l.participant_profile_id,
  d.display_name,
  case
    when l.participant_profile_id = auth.uid()
      or auth_role() in ('coach', 'nutritionist', 'reception', 'sales_employee', 'branch_manager', 'super_admin')
    then sum(l.points_delta)
  end as total_points,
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
  case
    when l.participant_profile_id = auth.uid()
      or auth_role() in ('coach', 'nutritionist', 'reception', 'sales_employee', 'branch_manager', 'super_admin')
    then sum(l.points_delta)
  end as total_points,
  rank() over (partition by l.season_id, cp.branch_id order by sum(l.points_delta) desc) as rank
from challenge_points_ledger l
join challenge_participants cp on cp.challenge_id = l.challenge_id and cp.participant_profile_id = l.participant_profile_id
join challenge_display_names d on d.profile_id = l.participant_profile_id
where auth_role() is not null
group by l.season_id, cp.branch_id, l.participant_profile_id, d.display_name;
