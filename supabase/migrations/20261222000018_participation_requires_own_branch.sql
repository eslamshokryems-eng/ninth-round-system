-- Challenges: a member can enter a BRANCH or MULTI_BRANCH competition only for
-- their own branch (profiles.branch_id).
--
-- Before: request_challenge_participation() checked that the branch the member
-- CHOSE belonged to the competition, but never that it was the member's own
-- branch, so a Maadi member could enter a Nasr City competition by choosing
-- Nasr City (found in the Dec 21 trial on the 9th-round-challenges test copy).
-- Approved by Eslam on 2026-12-21 for the one-branch pilot.
--
-- After: the chosen branch must equal the member's profile branch. GLOBAL
-- competitions are unchanged (no branch is chosen). A member cannot change
-- their own profiles.branch_id (protect_privileged_profile_columns), so the
-- rule cannot be sidestepped. Everything else in the function is unchanged
-- from 20261222000011. CREATE OR REPLACE keeps the existing EXECUTE grants.
--
-- Rollback: re-run the request_challenge_participation definition from
-- 20261222000011_identity_hardening_and_member_only_participation.sql.

create or replace function request_challenge_participation(p_challenge_id uuid, p_branch_id uuid default null)
returns table (
  participant_id uuid,
  challenge_id uuid,
  participant_profile_id uuid,
  branch_id uuid,
  status challenge_participant_status,
  eligibility_result boolean,
  eligibility_reason text,
  requested_at timestamptz,
  created_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_actor_role public.user_role;
  v_actor_is_active boolean;
  v_display_name text;
  v_profile_dob date;
  v_challenge public.challenges%rowtype;
  v_rule public.challenge_eligibility_rules%rowtype;
  v_eligible boolean := true;
  v_reason text := null;
  v_required_age integer;
  v_new_id uuid;
  v_actor_branch uuid;
begin
  -- (a) An explicit, first-thing identity check. Resolved once into
  -- v_actor so that every later use of the caller's id in this function
  -- is the same value this check validated.
  v_actor := auth.uid();
  if v_actor is null then
    raise exception 'Not authorized to request participation in a competition.';
  end if;

  -- (b) Competitors are members. `is distinct from` rejects a NULL role
  -- and `is distinct from true` rejects both false and NULL for
  -- is_active, so a missing profile row cannot satisfy either test.
  select role, is_active into v_actor_role, v_actor_is_active
  from public.profiles where id = v_actor;

  if v_actor_role is distinct from 'member' then
    raise exception 'Only a member account can enter a competition.';
  end if;
  if v_actor_is_active is distinct from true then
    raise exception 'Not authorized to request participation in a competition.';
  end if;

  select display_name into v_display_name from public.challenge_display_names where profile_id = v_actor;
  if v_display_name is null then
    raise exception 'Set a display name before requesting to join a competition.';
  end if;

  select * into v_challenge from public.challenges where id = p_challenge_id;
  if v_challenge.id is null then
    raise exception 'Challenge not found: %', p_challenge_id;
  end if;
  if v_challenge.status <> 'registration_open' then
    raise exception 'This competition is not currently open for registration.';
  end if;
  if now() < v_challenge.registration_start_at or now() > v_challenge.registration_end_at then
    raise exception 'This competition''s registration window is not currently open.';
  end if;

  if v_challenge.scope = 'GLOBAL' then
    if p_branch_id is not null then
      raise exception 'This competition has no branch to select — it is open globally.';
    end if;
  elsif v_challenge.scope = 'BRANCH' then
    if p_branch_id is distinct from v_challenge.branch_id then
      raise exception 'This competition is only open to its own branch.';
    end if;
  elsif v_challenge.scope = 'MULTI_BRANCH' then
    if p_branch_id is null or not exists (
      select 1 from public.challenge_branches cb where cb.challenge_id = p_challenge_id and cb.branch_id = p_branch_id
    ) then
      raise exception 'This competition is not open to the selected branch.';
    end if;
  end if;

  -- NEW (20261222000018): a member enters a BRANCH or MULTI_BRANCH competition
  -- only for their OWN branch, the one on their profile. A member cannot
  -- change profiles.branch_id themselves (protect_privileged_profile_columns),
  -- so the branch they compete for is the branch staff gave them.
  if v_challenge.scope in ('BRANCH', 'MULTI_BRANCH') then
    select p.branch_id into v_actor_branch from public.profiles p where p.id = v_actor;
    if v_actor_branch is null or p_branch_id is distinct from v_actor_branch then
      raise exception 'You can only enter a competition for your own branch.';
    end if;
  end if;

  if exists (
    select 1 from public.challenge_participants cp where cp.challenge_id = p_challenge_id and cp.participant_profile_id = v_actor
  ) then
    raise exception 'A participation request already exists for this competition.';
  end if;

  select date_of_birth into v_profile_dob from public.profiles where id = v_actor;

  for v_rule in
    select * from public.challenge_eligibility_rules cer where cer.challenge_id = p_challenge_id order by cer.created_at
  loop
    exit when not v_eligible;

    if v_rule.rule_type = 'min_age' then
      v_required_age := (v_rule.value ->> 'age')::integer;
      if v_profile_dob is null then
        v_eligible := false;
        v_reason := 'Date of birth is required to check age eligibility.';
      elsif extract(year from age(v_profile_dob)) < v_required_age then
        v_eligible := false;
        v_reason := format('Minimum age is %s.', v_required_age);
      end if;

    elsif v_rule.rule_type = 'max_age' then
      v_required_age := (v_rule.value ->> 'age')::integer;
      if v_profile_dob is null then
        v_eligible := false;
        v_reason := 'Date of birth is required to check age eligibility.';
      elsif extract(year from age(v_profile_dob)) > v_required_age then
        v_eligible := false;
        v_reason := format('Maximum age is %s.', v_required_age);
      end if;
    end if;
  end loop;

  insert into public.challenge_participants (challenge_id, participant_profile_id, branch_id, status, eligibility_result, eligibility_reason)
  values (
    p_challenge_id, v_actor, p_branch_id,
    (case when v_eligible then 'approved' else 'rejected' end)::public.challenge_participant_status,
    v_eligible, v_reason
  )
  returning id into v_new_id;

  return query
    select cp.id, cp.challenge_id, cp.participant_profile_id, cp.branch_id, cp.status, cp.eligibility_result, cp.eligibility_reason, cp.requested_at, cp.created_at
    from public.challenge_participants cp
    where cp.id = v_new_id;
end;
$$;

