-- ===========================================================================
-- Challenges: direct entry (additive).
--
--   1. challenge_coaches: the coaches approved to record results in ONE
--      competition. Any of them may record any athlete's result, so nobody has
--      to assign a coach to each athlete. Managed by set_challenge_coach().
--   2. submit_challenge_result() / request_challenge_result_correction() accept
--      an approved coach. Everything else is unchanged: active staff only, in
--      branch scope, and nobody approves a result they entered themselves.
--   3. request_challenge_participation() accepts entries while a competition is
--      ACTIVE, not only before it starts. The registration window still closes
--      it, so an athlete can sign up and be tested on the spot.
--   4. challenge_signups: contact details and the offers consent an athlete
--      gives on the public join page. Written only by the server.
--
-- Rollback: re-run submit_challenge_result (20261222000006),
-- request_challenge_result_correction (20261222000007) and
-- request_challenge_participation (20261222000018), then drop
-- set_challenge_coach, may_record_challenge_result, challenge_signups and
-- challenge_coaches.
-- ===========================================================================

create table challenge_coaches (
  challenge_id uuid not null references challenges (id) on delete cascade,
  coach_id uuid not null references profiles (id) on delete cascade,
  added_by uuid references profiles (id) on delete set null,
  added_at timestamptz not null default now(),
  primary key (challenge_id, coach_id)
);
create index idx_challenge_coaches_coach on challenge_coaches (coach_id);
alter table challenge_coaches enable row level security;
create policy "staff read challenge coaches" on challenge_coaches for select
  using (auth_role() in ('coach', 'reception', 'sales_employee', 'branch_manager', 'super_admin'));
revoke all on table challenge_coaches from public, anon, authenticated;
grant select on table challenge_coaches to authenticated;

create table challenge_signups (
  profile_id uuid primary key references profiles (id) on delete cascade,
  challenge_id uuid references challenges (id) on delete set null,
  branch_id uuid references branches (id) on delete set null,
  email text not null check (char_length(email) between 3 and 254),
  marketing_opt_in boolean not null default false,
  created_at timestamptz not null default now()
);
create index idx_challenge_signups_challenge on challenge_signups (challenge_id, created_at);
create index idx_challenge_signups_branch on challenge_signups (branch_id);
alter table challenge_signups enable row level security;
create policy "member reads own signup" on challenge_signups for select
  using (profile_id = (select auth.uid()));
create policy "managers read branch signups" on challenge_signups for select
  using (auth_role() in ('branch_manager', 'super_admin') and is_branch_staff(branch_id));
revoke all on table challenge_signups from public, anon, authenticated;
grant select on table challenge_signups to authenticated;
grant select, insert, update, delete on table challenge_signups to service_role;
comment on table challenge_signups is
  'Contact details given on the public join page. marketing_opt_in must be true before any offer is sent to this person.';

-- Coaches already assigned to athletes keep working and appear on the list.
insert into challenge_coaches (challenge_id, coach_id)
select distinct cp.challenge_id, cp.designated_coach_id
from challenge_participants cp
join profiles p on p.id = cp.designated_coach_id and p.role = 'coach' and p.is_active
on conflict do nothing;

create or replace function may_record_challenge_result(p_challenge_id uuid, p_designated_coach_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and (
    coalesce(p_designated_coach_id = auth.uid(), false)
    or exists (
      select 1 from public.challenge_coaches cc
      where cc.challenge_id = p_challenge_id and cc.coach_id = auth.uid()
    )
  );
$$;
-- Internal helper: only the SECURITY DEFINER functions below call it.
revoke execute on function may_record_challenge_result(uuid, uuid) from public, anon, authenticated;

create or replace function set_challenge_coach(p_challenge_id uuid, p_coach_id uuid, p_approved boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := public.auth_role();
  v_caller_branch_id uuid;
  v_challenge public.challenges%rowtype;
  v_coach public.profiles%rowtype;
begin
  -- Same authority as set_challenge_status(). coalesce: auth_role() is NULL
  -- for anon and for a deactivated account, and must be refused.
  if coalesce(v_role, '') not in ('branch_manager', 'super_admin') then
    raise exception 'Only a branch manager or super admin can choose a competition''s coaches.';
  end if;
  if p_approved is null then
    raise exception 'Say whether the coach is approved or removed.';
  end if;

  select * into v_challenge from public.challenges where id = p_challenge_id;
  if v_challenge.id is null then
    raise exception 'Challenge not found: %', p_challenge_id;
  end if;
  if v_role = 'branch_manager' then
    select branch_id into v_caller_branch_id from public.profiles where id = auth.uid();
    if v_challenge.scope is distinct from 'BRANCH'
       or v_challenge.branch_id is null
       or v_challenge.branch_id is distinct from v_caller_branch_id then
      raise exception 'A branch manager can only choose coaches for their own branch''s competition.';
    end if;
  end if;

  if p_approved then
    select * into v_coach from public.profiles where id = p_coach_id;
    if v_coach.role is distinct from 'coach' or v_coach.is_active is distinct from true then
      raise exception 'Only an active coach can be approved for a competition.';
    end if;
    if (v_challenge.scope = 'BRANCH' and v_coach.branch_id is distinct from v_challenge.branch_id)
       or (v_challenge.scope = 'MULTI_BRANCH' and not exists (
         select 1 from public.challenge_branches cb
         where cb.challenge_id = p_challenge_id and cb.branch_id = v_coach.branch_id
       )) then
      raise exception 'This coach does not belong to a branch in this competition.';
    end if;
    insert into public.challenge_coaches (challenge_id, coach_id, added_by)
    values (p_challenge_id, p_coach_id, auth.uid())
    on conflict do nothing;
  else
    delete from public.challenge_coaches where challenge_id = p_challenge_id and coach_id = p_coach_id;
    -- Removing a coach removes every way they could record a result here.
    update public.challenge_participants set designated_coach_id = null
    where challenge_id = p_challenge_id and designated_coach_id = p_coach_id;
  end if;

  perform public.log_audit_event(
    'set_challenge_coach', 'challenge', p_challenge_id,
    null,
    jsonb_build_object('coach_id', p_coach_id, 'approved', p_approved)
  );
end;
$$;
revoke execute on function set_challenge_coach(uuid, uuid, boolean) from public, anon;
grant execute on function set_challenge_coach(uuid, uuid, boolean) to authenticated;

-- CREATE OR REPLACE with unchanged signatures: existing grants are kept.
create or replace function submit_challenge_result(
  p_challenge_id uuid,
  p_participant_profile_id uuid,
  p_result_value numeric,
  p_measurement_unit text,
  p_performed_at timestamptz
)
returns table (result_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_challenge_status public.challenge_status;
  v_challenge_scope public.challenge_scope;
  v_participant public.challenge_participants%rowtype;
  v_new_id uuid;
begin
  select status, scope into v_challenge_status, v_challenge_scope
  from public.challenges where id = p_challenge_id;
  if v_challenge_status is null then
    raise exception 'Challenge not found: %', p_challenge_id;
  end if;
  if v_challenge_status not in ('active', 'completed') then
    raise exception 'Results can only be submitted while a competition is active or completed, not while it is % .', v_challenge_status;
  end if;

  select * into v_participant
  from public.challenge_participants
  where challenge_id = p_challenge_id and participant_profile_id = p_participant_profile_id;

  if v_participant.id is null or v_participant.status <> 'approved' then
    raise exception 'This participant is not an approved participant in this competition.';
  end if;

  -- NEW: any coach on the competition's approved list, or this participant's
  -- designated coach.
  if not public.may_record_challenge_result(p_challenge_id, v_participant.designated_coach_id) then
    raise exception 'Only a coach approved for this competition may record a result. Ask a branch manager or super admin to add you.';
  end if;

  -- Being on the list is necessary but no longer sufficient: the
  -- caller must ALSO still be an active staff profile in a coaching role
  -- and in scope for this participant. coalesce() keeps this fail-closed
  -- when auth_role() is NULL — anon, service_role, or a DEACTIVATED
  -- profile whose access token has not yet expired.
  if not (
    coalesce(public.auth_role() in ('coach', 'branch_manager', 'super_admin'), false)
    and (v_challenge_scope = 'GLOBAL' or public.is_branch_staff(v_participant.branch_id))
  ) then
    raise exception 'Not authorized to submit a result for this participant.';
  end if;

  if exists (
    select 1 from public.challenge_results
    where challenge_id = p_challenge_id and participant_profile_id = p_participant_profile_id
      and corrects_result_id is null and status in ('pending', 'approved')
  ) then
    raise exception 'This participant already has a result for this competition. Use the correction workflow to change it instead of submitting a new one.';
  end if;

  insert into public.challenge_results (challenge_id, participant_profile_id, entered_by_profile_id, result_value, measurement_unit, performed_at, status)
  values (p_challenge_id, p_participant_profile_id, auth.uid(), p_result_value, p_measurement_unit, p_performed_at, 'pending')
  returning id into v_new_id;

  return query select v_new_id;
end;
$$;

create or replace function request_challenge_result_correction(
  p_corrects_result_id uuid,
  p_result_value numeric,
  p_measurement_unit text,
  p_performed_at timestamptz
)
returns table (result_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_original public.challenge_results%rowtype;
  v_challenge_status public.challenge_status;
  v_challenge_scope public.challenge_scope;
  v_participant public.challenge_participants%rowtype;
  v_new_id uuid;
begin
  select * into v_original from public.challenge_results where id = p_corrects_result_id;
  if v_original.id is null then
    raise exception 'Challenge result not found: %', p_corrects_result_id;
  end if;
  if v_original.status <> 'approved' or v_original.superseded_by_result_id is not null then
    raise exception 'A correction can only be requested against the current approved result.';
  end if;

  select status, scope into v_challenge_status, v_challenge_scope
  from public.challenges where id = v_original.challenge_id;
  if v_challenge_status not in ('active', 'completed') then
    raise exception 'Corrections can only be requested while a competition is active or completed, not while it is % .', v_challenge_status;
  end if;

  select * into v_participant
  from public.challenge_participants
  where challenge_id = v_original.challenge_id and participant_profile_id = v_original.participant_profile_id;

  -- NEW: same rule as submitting a result.
  if not public.may_record_challenge_result(v_original.challenge_id, v_participant.designated_coach_id) then
    raise exception 'Only a coach approved for this competition may request a correction. Ask a branch manager or super admin to add you.';
  end if;

  -- Being on the list is necessary but not sufficient: the caller
  -- must ALSO still be an active staff profile in a coaching role and in
  -- scope for this participant. coalesce() keeps this fail-closed when
  -- auth_role() is NULL — anon, service_role, or a DEACTIVATED profile
  -- whose access token has not yet expired.
  if not (
    coalesce(public.auth_role() in ('coach', 'branch_manager', 'super_admin'), false)
    and (v_challenge_scope = 'GLOBAL' or public.is_branch_staff(v_participant.branch_id))
  ) then
    raise exception 'Not authorized to request a correction for this participant.';
  end if;

  insert into public.challenge_results (
    challenge_id, participant_profile_id, entered_by_profile_id, result_value, measurement_unit, performed_at, status, corrects_result_id
  )
  values (
    v_original.challenge_id, v_original.participant_profile_id, auth.uid(), p_result_value, p_measurement_unit, p_performed_at,
    'correction_pending', p_corrects_result_id
  )
  returning id into v_new_id;

  return query select v_new_id;
end;
$$;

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
  -- NEW: a running competition still takes entries until its closing date.
  if v_challenge.status not in ('registration_open', 'active') then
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
