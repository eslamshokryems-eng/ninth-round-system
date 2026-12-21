-- Smart Coach, Phase 1 (1 of 5): branch operating-day settings + check-in rules.
--
-- Approved by Eslam on 2026-12-21 (decision 4): reception AND coaches may check a member in; reception keeps the
-- existing QR workflow, coaches check in manually only when needed. Every check-in records the operator
-- (checked_in_by, existing), the source (reception / coach, new), the timestamp and the branch (existing). Duplicate
-- check-ins are prevented. Nobody can edit or delete a check-in through the API (there has never been an UPDATE or
-- DELETE policy on check_ins; this migration also removes the direct INSERT policy so check_in_member() is the only
-- way in). Every check-in is still written to admin_audit_log by the existing trg_audit_check_ins_insert trigger.
--
-- What does NOT change:
--   * the membership rule: an active membership whose end_date >= current_date (copied unchanged);
--   * the function's name and argument, so the current production frontend keeps working before the new one ships
--     (the result gains two columns, which the current frontend ignores);
--   * any existing check_ins row. Old rows keep operating_day = null and source = 'reception' (every existing row was
--     written by reception, branch_manager or super_admin — the only roles the old policy allowed).
--
-- Duplicate rule: one check-in per member per operating day. The operating day is the branch's local date, shifted by
-- a configurable start time so a 24-hour branch can close its day at e.g. 04:00 (smart_coach_branch_settings). A
-- second scan on the same operating day returns the first check-in with already_checked_in = true instead of an error.
-- Enforced twice: an advisory lock serialises concurrent attempts for the same member and day, and a unique index on
-- (member_id, operating_day) makes a duplicate impossible even if two requests race past the lookup.
--
-- Apply on its own (never `supabase db push`). Rollback: supabase/rollbacks/smart_coach_rollback.sql, section 1.

-- ---------------------------------------------------------------------------
-- Branch settings (one optional row per branch; defaults apply when absent)
-- ---------------------------------------------------------------------------
create table public.smart_coach_branch_settings (
  branch_id uuid primary key references public.branches(id) on delete cascade,
  timezone text not null default 'Africa/Cairo',
  operating_day_starts_at time not null default '00:00',
  inactivity_lock_minutes integer not null default 10 check (inactivity_lock_minutes between 1 and 240),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

comment on table public.smart_coach_branch_settings is
  'Smart Coach per-branch settings: time zone, when the operating day starts (supports overnight and 24-hour branches) and the station inactivity lock. No row = defaults (Africa/Cairo, 00:00, 10 minutes). Written only through sc_save_branch_settings().';

alter table public.smart_coach_branch_settings enable row level security;

create policy "branch staff read smart coach settings" on public.smart_coach_branch_settings
  for select using (public.is_branch_staff(branch_id));

revoke insert, update, delete, truncate on public.smart_coach_branch_settings from anon, authenticated;

-- The branch's operating day for a moment in time. Stable, not immutable: it reads the settings row.
create or replace function public.sc_operating_day(p_branch_id uuid, p_at timestamptz default now())
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select ((p_at at time zone coalesce(s.timezone, 'Africa/Cairo'))
          - coalesce(s.operating_day_starts_at, time '00:00'))::date
  from (select 1) as one
  left join public.smart_coach_branch_settings s on s.branch_id = p_branch_id;
$$;

revoke execute on function public.sc_operating_day(uuid, timestamptz) from public, anon;
grant execute on function public.sc_operating_day(uuid, timestamptz) to authenticated, service_role;

create or replace function public.sc_save_branch_settings(
  p_branch_id uuid,
  p_timezone text,
  p_operating_day_starts_at time,
  p_inactivity_lock_minutes integer
) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before jsonb;
  v_after jsonb;
begin
  if not (public.is_super_admin() or public.is_branch_admin(p_branch_id)) then
    raise exception 'NOT_AUTHORIZED: only a branch manager or super admin can change Smart Coach settings'
      using errcode = '42501';
  end if;
  if p_timezone is null or not exists (select 1 from pg_catalog.pg_timezone_names where name = p_timezone) then
    raise exception 'INVALID_TIMEZONE: %', coalesce(p_timezone, 'null') using errcode = '22023';
  end if;
  if p_operating_day_starts_at is null then
    raise exception 'INVALID_DAY_START' using errcode = '22023';
  end if;
  if p_inactivity_lock_minutes is null or p_inactivity_lock_minutes not between 1 and 240 then
    raise exception 'INVALID_LOCK_MINUTES' using errcode = '22023';
  end if;

  select to_jsonb(s) into v_before from public.smart_coach_branch_settings s where s.branch_id = p_branch_id;

  insert into public.smart_coach_branch_settings as s
    (branch_id, timezone, operating_day_starts_at, inactivity_lock_minutes, updated_at, updated_by)
  values (p_branch_id, p_timezone, p_operating_day_starts_at, p_inactivity_lock_minutes, now(), auth.uid())
  on conflict (branch_id) do update
    set timezone = excluded.timezone,
        operating_day_starts_at = excluded.operating_day_starts_at,
        inactivity_lock_minutes = excluded.inactivity_lock_minutes,
        updated_at = excluded.updated_at,
        updated_by = excluded.updated_by
  returning to_jsonb(s) into v_after;

  perform public.log_audit_event('smart_coach_settings_update', 'smart_coach_branch_settings', p_branch_id,
                                 v_before, v_after, '{}'::jsonb);
end;
$$;

revoke execute on function public.sc_save_branch_settings(uuid, text, time, integer) from public, anon;
grant execute on function public.sc_save_branch_settings(uuid, text, time, integer) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- check_ins: source + operating day + duplicate guard
-- ---------------------------------------------------------------------------
alter table public.check_ins
  add column source text not null default 'reception' check (source in ('reception', 'coach')),
  add column operating_day date;

comment on column public.check_ins.source is
  'Who recorded the visit: reception (QR scan / front desk, also used by managers) or coach (manual check-in from the Smart Coach station). Derived from the operator''s role inside check_in_member(); never sent by the client.';
comment on column public.check_ins.operating_day is
  'Branch operating day of the visit (sc_operating_day). Set for check-ins made from 2026-12-21 on; null on older rows. Unique per member, which is what prevents duplicates.';

create unique index check_ins_one_per_member_per_operating_day
  on public.check_ins (member_id, operating_day)
  where operating_day is not null;

create index if not exists idx_check_ins_branch_checked_in_at
  on public.check_ins (branch_id, checked_in_at desc);

-- The only write path. Direct inserts through the API are no longer allowed.
drop policy if exists "reception/branch_manager insert check-ins" on public.check_ins;
revoke insert, update, delete, truncate on public.check_ins from anon, authenticated;

drop function if exists public.check_in_member(uuid);

create function public.check_in_member(p_member_id uuid)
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

revoke execute on function public.check_in_member(uuid) from public, anon;
grant execute on function public.check_in_member(uuid) to authenticated, service_role;

-- UI hint only (has_permission): coaches may now check in. The database rule above is what enforces it.
insert into public.role_permissions (role, permission_key) values ('coach', 'checkins.create')
on conflict do nothing;
