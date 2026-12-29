-- Membership freeze (pause a membership and push its end date). Prompt 1 of the Dec 29 build list.
--
-- What it adds
--   * membership_types.freeze_days_allowed / freeze_times_allowed: the allowance a package carries (0 = no freeze
--     within the allowance; a branch manager or super admin can still freeze above it, with a reason).
--   * memberships.freeze_days_allowed / freeze_times_allowed (copied from the type when the membership is sold,
--     editable by branch_manager / super_admin through set_membership_freeze_allowance()) and freeze_days_used.
--   * membership_freezes: one row per freeze. While a freeze is open, end_date is null and the member is frozen from
--     start_date for planned_days. Ending it early sets end_date (the first day back) and actual_days.
--   * RPCs: freeze_membership, unfreeze_membership, cancel_membership_freeze, set_membership_freeze_allowance.
--     The membership end date moves forward by the planned days at once; ending early gives the unused days back
--     (end date = original end + actual days).
--   * check_in_member() refuses a member whose only active memberships are frozen today (MEMBERSHIP_FROZEN, with the
--     freeze end date). Everything else in check_in_member() is unchanged.
--   * generate_membership_alerts() skips memberships frozen today; freezing removes unacknowledged "expiring" alerts
--     so they are raised again for the new end date.
--
-- Rules
--   * reception, branch_manager, super_admin of the membership's branch may freeze / unfreeze / cancel.
--   * Above the days allowance, above the times allowance, or a start date in the past: branch_manager or super_admin
--     only, and a reason is required.
--   * sales_employee and coach: read only (they can read membership_freezes; every write path refuses them).
--   * One open or scheduled freeze per membership at a time. Freeze start must be on or before the membership end date.
--   * The freeze counters and allowance on memberships can only change through these functions (or by a branch
--     manager / super admin for the allowance); a direct API update of freeze_days_used is refused.
--   * Every write is logged with log_audit_event().
--
-- "Today" is the Cairo calendar day everywhere in this file.
-- Apply on its own (never `supabase db push`). Rollback: supabase/rollback/membership_freeze_rollback.sql.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
alter table public.membership_types
  add column freeze_days_allowed integer not null default 0 check (freeze_days_allowed between 0 and 365),
  add column freeze_times_allowed integer not null default 0 check (freeze_times_allowed between 0 and 20);

comment on column public.membership_types.freeze_days_allowed is
  'Freeze days a membership of this package may use without a manager (copied to memberships at sale).';
comment on column public.membership_types.freeze_times_allowed is
  'How many separate freezes a membership of this package may have without a manager (copied at sale).';

alter table public.memberships
  add column freeze_days_allowed integer not null default 0 check (freeze_days_allowed between 0 and 365),
  add column freeze_times_allowed integer not null default 0 check (freeze_times_allowed between 0 and 20),
  add column freeze_days_used integer not null default 0 check (freeze_days_used >= 0);

comment on column public.memberships.freeze_days_used is
  'Planned days of every open / finished freeze (early ends give the unused days back). Written only by the freeze functions.';

-- ---------------------------------------------------------------------------
-- membership_freezes
-- ---------------------------------------------------------------------------
create table public.membership_freezes (
  id uuid primary key default gen_random_uuid(),
  membership_id uuid not null references public.memberships(id) on delete cascade,
  branch_id uuid not null references public.branches(id),
  start_date date not null,
  planned_days integer not null check (planned_days between 1 and 365),
  end_date date,
  actual_days integer check (actual_days is null or actual_days >= 0),
  reason text,
  over_allowance boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  ended_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid references public.profiles(id) on delete set null,
  check (end_date is null or end_date >= start_date)
);

comment on table public.membership_freezes is
  'One row per membership freeze. Frozen on day D when not cancelled and start_date <= D < coalesce(end_date, start_date + planned_days). Written only through freeze_membership / unfreeze_membership / cancel_membership_freeze.';

create index idx_membership_freezes_membership on public.membership_freezes (membership_id, start_date desc);
create index idx_membership_freezes_branch on public.membership_freezes (branch_id, start_date desc);

alter table public.membership_freezes enable row level security;

create policy "branch staff read membership freezes" on public.membership_freezes
  for select using (public.is_branch_staff(branch_id));

create policy "member reads own membership freezes" on public.membership_freezes
  for select using (exists (
    select 1 from public.memberships ms join public.members m on m.id = ms.member_id
    where ms.id = membership_freezes.membership_id and m.linked_profile_id = auth.uid()));

revoke insert, update, delete, truncate on public.membership_freezes from anon, authenticated;
grant select on public.membership_freezes to authenticated;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.cairo_today()
returns date
language sql
stable
set search_path = ''
as $$ select (pg_catalog.now() at time zone 'Africa/Cairo')::date $$;

grant execute on function public.cairo_today() to authenticated, service_role;

-- The freeze (if any) that makes a membership frozen on p_day.
create or replace function public.membership_freeze_on(p_membership_id uuid, p_day date default null)
returns public.membership_freezes
language sql
stable
security definer
set search_path = ''
as $$
  select f.*
  from public.membership_freezes f
  where f.membership_id = p_membership_id
    and f.cancelled_at is null
    and f.start_date <= coalesce(p_day, public.cairo_today())
    and coalesce(p_day, public.cairo_today()) < coalesce(f.end_date, f.start_date + f.planned_days)
  order by f.start_date desc
  limit 1;
$$;

revoke execute on function public.membership_freeze_on(uuid, date) from public, anon;
grant execute on function public.membership_freeze_on(uuid, date) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Guard: allowance copied at sale; counters only through the freeze functions
-- ---------------------------------------------------------------------------
create or replace function public.guard_membership_freeze_fields()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_role text := (select public.auth_role());
  v_rpc boolean := coalesce(pg_catalog.current_setting('ninth.freeze_rpc', true), '') = 'on';
  v_is_manager boolean := v_role in ('branch_manager', 'super_admin');
begin
  -- Migrations, service role and pg_cron (no signed-in user) are not restricted.
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if not v_is_manager or (new.freeze_days_allowed = 0 and new.freeze_times_allowed = 0) then
      select t.freeze_days_allowed, t.freeze_times_allowed
        into new.freeze_days_allowed, new.freeze_times_allowed
      from public.membership_types t where t.id = new.membership_type_id;
      new.freeze_days_allowed := coalesce(new.freeze_days_allowed, 0);
      new.freeze_times_allowed := coalesce(new.freeze_times_allowed, 0);
    end if;
    if not v_rpc then
      new.freeze_days_used := 0;
    end if;
    return new;
  end if;

  if new.freeze_days_used is distinct from old.freeze_days_used and not v_rpc then
    raise exception 'FREEZE_FIELDS_LOCKED: freeze days can only change through Freeze / End freeze.'
      using errcode = '42501';
  end if;

  if (new.freeze_days_allowed, new.freeze_times_allowed) is distinct from (old.freeze_days_allowed, old.freeze_times_allowed)
     and not v_is_manager then
    raise exception 'FREEZE_ALLOWANCE_LOCKED: only a branch manager or super admin can change the freeze allowance.'
      using errcode = '42501';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_membership_freeze_fields() from public, anon;

create trigger trg_guard_membership_freeze_fields
  before insert or update on public.memberships
  for each row execute function public.guard_membership_freeze_fields();

-- ---------------------------------------------------------------------------
-- freeze_membership
-- ---------------------------------------------------------------------------
create or replace function public.freeze_membership(
  p_membership_id uuid,
  p_start_date date,
  p_days integer,
  p_reason text default null
) returns public.membership_freezes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := public.auth_role();
  v_today date := public.cairo_today();
  v_ms public.memberships;
  v_freeze public.membership_freezes;
  v_times_used integer;
  v_over boolean := false;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if auth.uid() is null or v_role is null or v_role not in ('reception', 'branch_manager', 'super_admin') then
    raise exception 'NOT_AUTHORIZED: this account cannot freeze memberships' using errcode = '42501';
  end if;
  if p_days is null or p_days < 1 or p_days > 365 then
    raise exception 'INVALID_FREEZE_DAYS: choose between 1 and 365 days' using errcode = '22023';
  end if;
  if p_start_date is null then
    raise exception 'INVALID_FREEZE_START' using errcode = '22023';
  end if;

  select * into v_ms from public.memberships where id = p_membership_id for update;
  if v_ms.id is null then
    raise exception 'MEMBERSHIP_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not public.is_branch_staff(v_ms.branch_id) then
    raise exception 'NOT_AUTHORIZED: membership belongs to another branch' using errcode = '42501';
  end if;
  if v_ms.status <> 'active' or v_ms.end_date < v_today then
    raise exception 'MEMBERSHIP_NOT_ACTIVE: only an active membership can be frozen' using errcode = '22023';
  end if;
  if p_start_date > v_ms.end_date then
    raise exception 'FREEZE_AFTER_END: the freeze must start on or before the membership end date (%)', v_ms.end_date
      using errcode = '22023';
  end if;
  if p_start_date < v_ms.start_date then
    raise exception 'FREEZE_BEFORE_START: the freeze cannot start before the membership starts' using errcode = '22023';
  end if;

  if exists (
    select 1 from public.membership_freezes f
    where f.membership_id = p_membership_id and f.cancelled_at is null
      and coalesce(f.end_date, f.start_date + f.planned_days) > v_today
  ) then
    raise exception 'FREEZE_ALREADY_OPEN: this membership already has an open or scheduled freeze' using errcode = '22023';
  end if;

  select count(*) into v_times_used
  from public.membership_freezes f
  where f.membership_id = p_membership_id and f.cancelled_at is null;

  v_over := (v_ms.freeze_days_used + p_days > v_ms.freeze_days_allowed)
         or (v_times_used + 1 > v_ms.freeze_times_allowed)
         or (p_start_date < v_today);

  if v_over then
    if v_role not in ('branch_manager', 'super_admin') then
      raise exception 'FREEZE_OVER_ALLOWANCE: % of % days and % of % freezes used. A branch manager can approve more.',
        v_ms.freeze_days_used, v_ms.freeze_days_allowed, v_times_used, v_ms.freeze_times_allowed
        using errcode = '42501';
    end if;
    if v_reason is null then
      raise exception 'FREEZE_REASON_REQUIRED: a reason is required above the allowance or for a past start date'
        using errcode = '22023';
    end if;
  end if;

  perform pg_catalog.set_config('ninth.freeze_rpc', 'on', true);

  insert into public.membership_freezes (membership_id, branch_id, start_date, planned_days, reason, over_allowance, created_by)
  values (p_membership_id, v_ms.branch_id, p_start_date, p_days, v_reason, v_over, auth.uid())
  returning * into v_freeze;

  update public.memberships
     set end_date = end_date + p_days,
         freeze_days_used = freeze_days_used + p_days
   where id = p_membership_id;

  -- Expiring alerts already raised for the old end date would never fire again for the new one.
  delete from public.membership_alerts a
   where a.membership_id = p_membership_id
     and a.alert_type in ('expiring_7_days', 'expiring_3_days', 'expiring_today')
     and not a.is_acknowledged;

  perform pg_catalog.set_config('ninth.freeze_rpc', 'off', true);

  perform public.log_audit_event('membership_freeze', 'membership_freezes', v_freeze.id,
    jsonb_build_object('end_date', v_ms.end_date, 'freeze_days_used', v_ms.freeze_days_used),
    jsonb_build_object('end_date', v_ms.end_date + p_days, 'freeze_days_used', v_ms.freeze_days_used + p_days,
                       'start_date', p_start_date, 'days', p_days),
    jsonb_build_object('membership_id', p_membership_id, 'reason', v_reason, 'over_allowance', v_over));

  return v_freeze;
end;
$$;

comment on function public.freeze_membership(uuid, date, integer, text) is
  'Freeze a membership for p_days from p_start_date: pushes end_date by p_days at once. Reception within the allowance; branch manager / super admin above it, with a reason. Audited.';

revoke execute on function public.freeze_membership(uuid, date, integer, text) from public, anon;
grant execute on function public.freeze_membership(uuid, date, integer, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- unfreeze_membership: end an open freeze early. p_end_date = first day back.
-- ---------------------------------------------------------------------------
create or replace function public.unfreeze_membership(p_freeze_id uuid, p_end_date date default null)
returns public.membership_freezes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := public.auth_role();
  v_today date := public.cairo_today();
  v_end date := coalesce(p_end_date, public.cairo_today());
  v_freeze public.membership_freezes;
  v_actual integer;
  v_give_back integer;
  v_ms_end date;
begin
  if auth.uid() is null or v_role is null or v_role not in ('reception', 'branch_manager', 'super_admin') then
    raise exception 'NOT_AUTHORIZED: this account cannot end a freeze' using errcode = '42501';
  end if;

  select * into v_freeze from public.membership_freezes where id = p_freeze_id for update;
  if v_freeze.id is null then
    raise exception 'FREEZE_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not public.is_branch_staff(v_freeze.branch_id) then
    raise exception 'NOT_AUTHORIZED: freeze belongs to another branch' using errcode = '42501';
  end if;
  if v_freeze.cancelled_at is not null or v_freeze.end_date is not null then
    raise exception 'FREEZE_NOT_OPEN: this freeze is already finished or cancelled' using errcode = '22023';
  end if;
  if v_freeze.start_date > v_today then
    raise exception 'FREEZE_NOT_STARTED: cancel a scheduled freeze instead of ending it' using errcode = '22023';
  end if;
  if v_end < v_freeze.start_date or v_end >= v_freeze.start_date + v_freeze.planned_days then
    raise exception 'INVALID_FREEZE_END: the return date must be between % and %',
      v_freeze.start_date, v_freeze.start_date + v_freeze.planned_days - 1 using errcode = '22023';
  end if;
  if v_end < v_today and v_role not in ('branch_manager', 'super_admin') then
    raise exception 'FREEZE_BACKDATE_NOT_ALLOWED: only a branch manager can end a freeze on a past date'
      using errcode = '42501';
  end if;

  v_actual := v_end - v_freeze.start_date;
  v_give_back := v_freeze.planned_days - v_actual;

  perform pg_catalog.set_config('ninth.freeze_rpc', 'on', true);

  update public.membership_freezes
     set end_date = v_end, actual_days = v_actual, ended_by = auth.uid(), ended_at = now()
   where id = p_freeze_id
  returning * into v_freeze;

  update public.memberships
     set end_date = greatest(end_date - v_give_back, start_date),
         freeze_days_used = greatest(freeze_days_used - v_give_back, 0)
   where id = v_freeze.membership_id
  returning end_date into v_ms_end;

  perform pg_catalog.set_config('ninth.freeze_rpc', 'off', true);

  perform public.log_audit_event('membership_unfreeze', 'membership_freezes', v_freeze.id,
    jsonb_build_object('planned_days', v_freeze.planned_days),
    jsonb_build_object('end_date', v_end, 'actual_days', v_actual, 'membership_end_date', v_ms_end),
    jsonb_build_object('membership_id', v_freeze.membership_id, 'days_given_back', v_give_back));

  return v_freeze;
end;
$$;

comment on function public.unfreeze_membership(uuid, date) is
  'End an open freeze early. p_end_date (default today) is the first day back; unused days come off the membership end date. Audited.';

revoke execute on function public.unfreeze_membership(uuid, date) from public, anon;
grant execute on function public.unfreeze_membership(uuid, date) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- cancel_membership_freeze: a scheduled freeze that has not started yet
-- ---------------------------------------------------------------------------
create or replace function public.cancel_membership_freeze(p_freeze_id uuid)
returns public.membership_freezes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := public.auth_role();
  v_freeze public.membership_freezes;
begin
  if auth.uid() is null or v_role is null or v_role not in ('reception', 'branch_manager', 'super_admin') then
    raise exception 'NOT_AUTHORIZED: this account cannot cancel a freeze' using errcode = '42501';
  end if;

  select * into v_freeze from public.membership_freezes where id = p_freeze_id for update;
  if v_freeze.id is null then
    raise exception 'FREEZE_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not public.is_branch_staff(v_freeze.branch_id) then
    raise exception 'NOT_AUTHORIZED: freeze belongs to another branch' using errcode = '42501';
  end if;
  if v_freeze.cancelled_at is not null or v_freeze.end_date is not null then
    raise exception 'FREEZE_NOT_OPEN: this freeze is already finished or cancelled' using errcode = '22023';
  end if;
  if v_freeze.start_date <= public.cairo_today() then
    raise exception 'FREEZE_ALREADY_STARTED: end the freeze instead of cancelling it' using errcode = '22023';
  end if;

  perform pg_catalog.set_config('ninth.freeze_rpc', 'on', true);

  update public.membership_freezes
     set cancelled_at = now(), cancelled_by = auth.uid()
   where id = p_freeze_id
  returning * into v_freeze;

  update public.memberships
     set end_date = greatest(end_date - v_freeze.planned_days, start_date),
         freeze_days_used = greatest(freeze_days_used - v_freeze.planned_days, 0)
   where id = v_freeze.membership_id;

  perform pg_catalog.set_config('ninth.freeze_rpc', 'off', true);

  perform public.log_audit_event('membership_freeze_cancel', 'membership_freezes', v_freeze.id,
    jsonb_build_object('start_date', v_freeze.start_date, 'planned_days', v_freeze.planned_days), null,
    jsonb_build_object('membership_id', v_freeze.membership_id));

  return v_freeze;
end;
$$;

revoke execute on function public.cancel_membership_freeze(uuid) from public, anon;
grant execute on function public.cancel_membership_freeze(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- set_membership_freeze_allowance: branch manager / super admin
-- ---------------------------------------------------------------------------
create or replace function public.set_membership_freeze_allowance(
  p_membership_id uuid,
  p_days integer,
  p_times integer,
  p_reason text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := public.auth_role();
  v_ms public.memberships;
begin
  if auth.uid() is null or v_role not in ('branch_manager', 'super_admin') then
    raise exception 'NOT_AUTHORIZED: only a branch manager or super admin can change the freeze allowance'
      using errcode = '42501';
  end if;
  if p_days is null or p_days not between 0 and 365 or p_times is null or p_times not between 0 and 20 then
    raise exception 'INVALID_FREEZE_ALLOWANCE' using errcode = '22023';
  end if;
  select * into v_ms from public.memberships where id = p_membership_id for update;
  if v_ms.id is null then
    raise exception 'MEMBERSHIP_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not public.is_branch_staff(v_ms.branch_id) then
    raise exception 'NOT_AUTHORIZED: membership belongs to another branch' using errcode = '42501';
  end if;

  update public.memberships
     set freeze_days_allowed = p_days, freeze_times_allowed = p_times
   where id = p_membership_id;

  perform public.log_audit_event('membership_freeze_allowance', 'memberships', p_membership_id,
    jsonb_build_object('freeze_days_allowed', v_ms.freeze_days_allowed, 'freeze_times_allowed', v_ms.freeze_times_allowed),
    jsonb_build_object('freeze_days_allowed', p_days, 'freeze_times_allowed', p_times),
    jsonb_build_object('reason', nullif(btrim(coalesce(p_reason, '')), '')));
end;
$$;

revoke execute on function public.set_membership_freeze_allowance(uuid, integer, integer, text) from public, anon;
grant execute on function public.set_membership_freeze_allowance(uuid, integer, integer, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- check_in_member: same function as 20261221000001, plus the frozen check
-- ---------------------------------------------------------------------------
create or replace function public.check_in_member(p_member_id uuid)
returns table (check_in_id uuid, checked_in_at timestamptz, already_checked_in boolean, source text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := public.auth_role();
  v_branch_id uuid;
  v_day date;
  v_source text;
  v_existing_id uuid;
  v_existing_at timestamptz;
  v_existing_source text;
  v_check_in_id uuid;
  v_checked_in_at timestamptz;
  v_frozen_until date;
begin
  if auth.uid() is null or v_role is null
     or v_role not in ('reception', 'branch_manager', 'super_admin', 'coach') then
    raise exception 'NOT_AUTHORIZED: this account cannot check members in' using errcode = '42501';
  end if;

  select m.branch_id into v_branch_id from public.members m where m.id = p_member_id;
  if v_branch_id is null then
    raise exception 'Unknown member: %', p_member_id;
  end if;

  if not public.is_branch_staff(v_branch_id) then
    raise exception 'NOT_AUTHORIZED: member belongs to another branch' using errcode = '42501';
  end if;

  -- Unchanged business rule (20260806000006_check_ins.sql).
  if not exists (
    select 1 from public.memberships ms
    where ms.member_id = p_member_id and ms.status = 'active' and ms.end_date >= current_date
  ) then
    raise exception 'NO_ACTIVE_MEMBERSHIP: member % has no active membership', p_member_id;
  end if;

  -- New (membership freeze): at least one of those active memberships must not be frozen today.
  if not exists (
    select 1 from public.memberships ms
    where ms.member_id = p_member_id and ms.status = 'active' and ms.end_date >= current_date
      and (public.membership_freeze_on(ms.id)).id is null
  ) then
    select max(coalesce(f.end_date, f.start_date + f.planned_days)) into v_frozen_until
    from public.memberships ms
    join public.membership_freezes f on f.membership_id = ms.id
    where ms.member_id = p_member_id and ms.status = 'active' and f.cancelled_at is null
      and f.start_date <= public.cairo_today()
      and public.cairo_today() < coalesce(f.end_date, f.start_date + f.planned_days);
    raise exception 'MEMBERSHIP_FROZEN: membership is frozen until %', v_frozen_until
      using errcode = 'P0001', hint = v_frozen_until::text;
  end if;

  v_source := case when v_role = 'coach' then 'coach' else 'reception' end;
  v_day := public.sc_operating_day(v_branch_id, now());

  -- Serialise concurrent attempts for this member and day (two devices scanning at once).
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('check_in:' || p_member_id::text || ':' || v_day::text, 0));

  select c.id, c.checked_in_at, c.source
    into v_existing_id, v_existing_at, v_existing_source
  from public.check_ins c
  where c.member_id = p_member_id
    and (c.operating_day = v_day
         or (c.operating_day is null
             and c.checked_in_at >= now() - interval '2 days'
             and public.sc_operating_day(c.branch_id, c.checked_in_at) = v_day))
  order by c.checked_in_at
  limit 1;

  if v_existing_id is not null then
    return query select v_existing_id, v_existing_at, true, v_existing_source;
    return;
  end if;

  insert into public.check_ins (member_id, branch_id, checked_in_by, source, operating_day)
  values (p_member_id, v_branch_id, auth.uid(), v_source, v_day)
  returning id, check_ins.checked_in_at into v_check_in_id, v_checked_in_at;

  return query select v_check_in_id, v_checked_in_at, false, v_source;
end;
$$;

comment on function public.check_in_member(uuid) is
  'The only way to record a check-in. Reception, branch manager, super admin and coach (same branch). Requires an active membership that is not frozen today (MEMBERSHIP_FROZEN otherwise). One check-in per member per operating day: a repeat returns the first one with already_checked_in = true. Source is derived from the operator''s role. Audited by trg_audit_check_ins_insert.';

-- ---------------------------------------------------------------------------
-- generate_membership_alerts: skip memberships frozen today
-- ---------------------------------------------------------------------------
create or replace function public.generate_membership_alerts()
returns void
language sql
security definer
set search_path = public
as $$
  insert into membership_alerts (membership_id, alert_type, alert_date)
  select id, 'expiring_7_days'::membership_alert_type, end_date - 7
  from memberships
  where status = 'active' and end_date - 7 = current_date and (membership_freeze_on(id)).id is null
  union all
  select id, 'expiring_3_days'::membership_alert_type, end_date - 3
  from memberships
  where status = 'active' and end_date - 3 = current_date and (membership_freeze_on(id)).id is null
  union all
  select id, 'expiring_today'::membership_alert_type, end_date
  from memberships
  where status = 'active' and end_date = current_date and (membership_freeze_on(id)).id is null
  union all
  select id, 'expired'::membership_alert_type, end_date
  from memberships
  where status = 'active' and end_date < current_date
  on conflict (membership_id, alert_type) do nothing;

  update memberships set status = 'expired'
  where status = 'active' and end_date < current_date;
$$;
