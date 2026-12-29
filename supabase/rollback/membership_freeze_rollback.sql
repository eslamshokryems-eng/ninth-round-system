-- Rollback for 20261229000001_membership_freeze.sql. Run on its own; it is one transaction.
-- Restores check_in_member() and generate_membership_alerts() exactly as they were before (copied from
-- 20261221000001_smart_coach_check_in_rules.sql and 20260806000002_reception_membership.sql), then drops the freeze
-- functions, the membership_freezes table and the new columns.
-- DATA NOTE: end dates already pushed by a freeze stay as they are. The freeze history (membership_freezes rows) is
-- dropped with the table, so export it first if it is still needed.
begin;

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
  'The only way to record a check-in. Reception, branch manager, super admin and coach (same branch). Requires an active membership. One check-in per member per operating day: a repeat returns the first one with already_checked_in = true. Source is derived from the operator''s role. Audited by trg_audit_check_ins_insert.';


create or replace function public.generate_membership_alerts()
returns void
language sql
security definer
set search_path = public
as $$
  insert into membership_alerts (membership_id, alert_type, alert_date)
  select id, 'expiring_7_days'::membership_alert_type, end_date - 7
  from memberships
  where status = 'active' and end_date - 7 = current_date
  union all
  select id, 'expiring_3_days'::membership_alert_type, end_date - 3
  from memberships
  where status = 'active' and end_date - 3 = current_date
  union all
  select id, 'expiring_today'::membership_alert_type, end_date
  from memberships
  where status = 'active' and end_date = current_date
  union all
  select id, 'expired'::membership_alert_type, end_date
  from memberships
  where status = 'active' and end_date < current_date
  on conflict (membership_id, alert_type) do nothing;

  update memberships set status = 'expired'
  where status = 'active' and end_date < current_date;
$$;

drop trigger if exists trg_guard_membership_freeze_fields on public.memberships;
drop function if exists public.guard_membership_freeze_fields();
drop function if exists public.freeze_membership(uuid, date, integer, text);
drop function if exists public.unfreeze_membership(uuid, date);
drop function if exists public.cancel_membership_freeze(uuid);
drop function if exists public.set_membership_freeze_allowance(uuid, integer, integer, text);
drop function if exists public.membership_freeze_on(uuid, date);
drop table if exists public.membership_freezes;
drop function if exists public.cairo_today();

alter table public.memberships
  drop column if exists freeze_days_allowed,
  drop column if exists freeze_times_allowed,
  drop column if exists freeze_days_used;
alter table public.membership_types
  drop column if exists freeze_days_allowed,
  drop column if exists freeze_times_allowed;

commit;
