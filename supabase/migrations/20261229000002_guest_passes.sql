-- Guest passes, guest check-in, and every guest becomes a sales lead. Prompt 2 of the Dec 29 build list.
-- Builds on 20261229000001_membership_freeze.sql (a frozen host cannot bring a guest; cairo_today()).
--
-- What it adds
--   * membership_types.guest_passes_included; memberships.guest_passes_total (copied at sale, editable by
--     branch_manager / super_admin through set_membership_guest_passes()) and guest_passes_used.
--   * leads.referred_by_member_id: the member who brought this person.
--   * guest_branch_settings: per-branch free-trial window (default one free trial per phone per 90 days).
--   * guest_visits: one row per guest visit (member invite, free trial or paid day pass), linked to the lead.
--   * check_in_guest(): in ONE transaction validates the host and the phone, uses one pass (invites), creates or
--     reopens the lead (source referral for invites, walk_in otherwise), adds a 'visit' activity and a follow-up
--     due today for the salesperson, records the visit and writes the audit log.
--
-- Who gets the lead (no automatic assignment existed before):
--   1. the salesperson already on an open lead for this phone, else
--   2. the seller of the host's current membership, if an active sales employee of this branch, else
--   3. the active sales employee of this branch with the fewest open leads, else
--   4. unassigned (branch manager sees it).
--
-- Rules
--   * reception, branch_manager, super_admin check guests in, own branch only. Coaches read today's guests,
--     sales employees read the visits of leads assigned to them, managers read their branch.
--   * A phone that belongs to a member with an active membership is refused (check the member in instead).
--   * Invites: the host needs an active, unexpired, not frozen membership with a pass left; exactly one pass is used.
--   * Free trial: one per phone per N days (guest_branch_settings.free_trial_window_days, default 90), across branches.
--   * Pass counters can only change through these functions; the total through set_membership_guest_passes()
--     (branch_manager / super_admin).
--   * Conversion keeps the chain guest_visit -> lead -> member (convert_lead_to_member sets leads.converted_member_id).
--
-- Apply on its own (never `supabase db push`). Rollback: supabase/rollback/guest_passes_rollback.sql.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
alter table public.membership_types
  add column guest_passes_included integer not null default 0 check (guest_passes_included between 0 and 100);

alter table public.memberships
  add column guest_passes_total integer not null default 0 check (guest_passes_total between 0 and 100),
  add column guest_passes_used integer not null default 0 check (guest_passes_used >= 0);

comment on column public.memberships.guest_passes_used is 'Written only by check_in_guest().';

alter table public.leads
  add column referred_by_member_id uuid references public.members(id) on delete set null;

create index idx_leads_referred_by on public.leads (referred_by_member_id) where referred_by_member_id is not null;

-- ---------------------------------------------------------------------------
-- Phone helper: Egyptian mobile in E.164 (+20 1x xxxx xxxx). Accepts 01xxxxxxxxx, 1xxxxxxxxx, 201xxxxxxxxx,
-- +201xxxxxxxxx, 00201xxxxxxxxx and Arabic-Indic digits. Returns null when it is not a valid Egyptian mobile.
-- ---------------------------------------------------------------------------
create or replace function public.normalize_eg_mobile(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  with d as (
    select pg_catalog.regexp_replace(
             pg_catalog.translate(coalesce(p_phone, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
             '[^0-9]', '', 'g') as digits
  ), n as (
    select case
      when digits ~ '^00201[0125][0-9]{8}$' then pg_catalog.right(digits, 10)
      when digits ~ '^201[0125][0-9]{8}$' then pg_catalog.right(digits, 10)
      when digits ~ '^01[0125][0-9]{8}$' then pg_catalog.right(digits, 10)
      when digits ~ '^1[0125][0-9]{8}$' then digits
      else null end as ten
    from d
  )
  select case when ten is null then null else '+20' || ten end from n;
$$;

grant execute on function public.normalize_eg_mobile(text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Branch settings
-- ---------------------------------------------------------------------------
create table public.guest_branch_settings (
  branch_id uuid primary key references public.branches(id) on delete cascade,
  free_trial_window_days integer not null default 90 check (free_trial_window_days between 0 and 365),
  free_trial_enabled boolean not null default true,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

alter table public.guest_branch_settings enable row level security;
create policy "branch staff read guest settings" on public.guest_branch_settings for select using (public.is_branch_staff(branch_id));
create policy "branch manager manages guest settings" on public.guest_branch_settings for all
  using (public.is_super_admin() or public.is_branch_admin(branch_id))
  with check (public.is_super_admin() or public.is_branch_admin(branch_id));
grant select, insert, update on public.guest_branch_settings to authenticated;

-- ---------------------------------------------------------------------------
-- guest_visits
-- ---------------------------------------------------------------------------
create table public.guest_visits (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  visit_type text not null check (visit_type in ('member_invite', 'free_trial', 'paid_day_pass')),
  host_member_id uuid references public.members(id) on delete set null,
  host_membership_id uuid references public.memberships(id) on delete set null,
  guest_name text not null check (pg_catalog.length(pg_catalog.btrim(guest_name)) between 2 and 120),
  guest_phone text not null check (guest_phone ~ '^\+201[0125][0-9]{8}$'),
  visited_at timestamptz not null default now(),
  visit_day date not null default public.cairo_today(),
  checked_in_by uuid references public.profiles(id) on delete set null,
  lead_id uuid references public.leads(id) on delete set null,
  notes text,
  check (visit_type <> 'member_invite' or (host_member_id is not null and host_membership_id is not null))
);

comment on table public.guest_visits is
  'One row per guest visit. Written only by check_in_guest(). guest_visit -> lead -> leads.converted_member_id gives guest conversions per host.';

create index idx_guest_visits_branch_day on public.guest_visits (branch_id, visited_at desc);
create index idx_guest_visits_phone on public.guest_visits (guest_phone, visited_at desc);
create index idx_guest_visits_host on public.guest_visits (host_member_id) where host_member_id is not null;
create index idx_guest_visits_lead on public.guest_visits (lead_id) where lead_id is not null;

alter table public.guest_visits enable row level security;

create policy "branch staff read guest visits" on public.guest_visits for select using (
  public.is_branch_staff(branch_id)
  and case (select public.auth_role())
        when 'coach' then visit_day = public.cairo_today()
        when 'sales_employee' then exists (select 1 from public.leads l where l.id = guest_visits.lead_id and l.assigned_to = auth.uid())
        else true
      end
);

revoke insert, update, delete, truncate on public.guest_visits from anon, authenticated;
grant select on public.guest_visits to authenticated;

-- ---------------------------------------------------------------------------
-- Guard: passes copied at sale; counters only through check_in_guest()
-- ---------------------------------------------------------------------------
create or replace function public.guard_membership_guest_fields()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_role text := (select public.auth_role());
  v_rpc boolean := coalesce(pg_catalog.current_setting('ninth.guest_rpc', true), '') = 'on';
begin
  if auth.uid() is null then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if v_role not in ('branch_manager', 'super_admin') or new.guest_passes_total = 0 then
      select t.guest_passes_included into new.guest_passes_total
      from public.membership_types t where t.id = new.membership_type_id;
      new.guest_passes_total := coalesce(new.guest_passes_total, 0);
    end if;
    if not v_rpc then
      new.guest_passes_used := 0;
    end if;
    return new;
  end if;

  if new.guest_passes_used is distinct from old.guest_passes_used and not v_rpc then
    raise exception 'GUEST_FIELDS_LOCKED: guest passes are used only by guest check-in.' using errcode = '42501';
  end if;
  if new.guest_passes_total is distinct from old.guest_passes_total and v_role not in ('branch_manager', 'super_admin') then
    raise exception 'GUEST_PASSES_LOCKED: only a branch manager or super admin can change guest passes.' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_membership_guest_fields() from public, anon;

create trigger trg_guard_membership_guest_fields
  before insert or update on public.memberships
  for each row execute function public.guard_membership_guest_fields();

-- ---------------------------------------------------------------------------
-- check_in_guest
-- ---------------------------------------------------------------------------
create or replace function public.check_in_guest(
  p_branch_id uuid,
  p_visit_type text,
  p_guest_name text,
  p_guest_phone text,
  p_host_member_id uuid default null,
  p_notes text default null
) returns table (
  guest_visit_id uuid,
  lead_id uuid,
  lead_created boolean,
  assigned_to uuid,
  assigned_to_name text,
  host_name text,
  passes_left integer
)
language plpgsql
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_role text := public.auth_role();
  v_uid uuid := auth.uid();
  v_today date := public.cairo_today();
  v_phone text := public.normalize_eg_mobile(p_guest_phone);
  v_name text := pg_catalog.btrim(coalesce(p_guest_name, ''));
  v_host public.members;
  v_ms public.memberships;
  v_window integer;
  v_trial_enabled boolean;
  v_lead public.leads;
  v_lead_created boolean := false;
  v_owner uuid;
  v_owner_name text;
  v_actor_name text;
  v_visit_id uuid;
  v_passes_left integer;
begin
  if v_uid is null or v_role is null or v_role not in ('reception', 'branch_manager', 'super_admin') then
    raise exception 'NOT_AUTHORIZED: this account cannot check guests in' using errcode = '42501';
  end if;
  if p_branch_id is null or not public.is_branch_staff(p_branch_id) then
    raise exception 'NOT_AUTHORIZED: guests can only be checked in at your own branch' using errcode = '42501';
  end if;
  if p_visit_type is null or p_visit_type not in ('member_invite', 'free_trial', 'paid_day_pass') then
    raise exception 'INVALID_VISIT_TYPE' using errcode = '22023';
  end if;
  if pg_catalog.length(v_name) < 2 then
    raise exception 'GUEST_NAME_REQUIRED: enter the guest''s name' using errcode = '22023';
  end if;
  if v_phone is null then
    raise exception 'INVALID_PHONE: enter an Egyptian mobile number (11 digits starting 01)' using errcode = '22023';
  end if;

  -- The guest must not be a member with an active membership (any branch).
  if exists (
    select 1 from public.members m join public.memberships ms on ms.member_id = m.id
    where public.normalize_eg_mobile(m.phone) = v_phone and ms.status = 'active' and ms.end_date >= v_today
  ) then
    raise exception 'GUEST_IS_ACTIVE_MEMBER: this phone belongs to a member with an active membership. Check them in as a member.'
      using errcode = '22023';
  end if;

  -- Serialise two desks checking in the same phone at once.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('guest:' || v_phone, 0));

  if p_visit_type = 'member_invite' then
    if p_host_member_id is null then
      raise exception 'HOST_REQUIRED: choose the member who invited the guest' using errcode = '22023';
    end if;
    select * into v_host from public.members where id = p_host_member_id;
    if v_host.id is null then
      raise exception 'HOST_NOT_FOUND' using errcode = 'P0002';
    end if;
    if v_host.branch_id <> p_branch_id then
      raise exception 'NOT_AUTHORIZED: the host belongs to another branch' using errcode = '42501';
    end if;
    if public.normalize_eg_mobile(v_host.phone) = v_phone then
      raise exception 'GUEST_IS_HOST: a member cannot invite themselves' using errcode = '22023';
    end if;

    -- An active, unexpired membership of the host with a pass left. Frozen ones do not count.
    select ms.* into v_ms
    from public.memberships ms
    where ms.member_id = v_host.id and ms.status = 'active' and ms.end_date >= v_today
      and (public.membership_freeze_on(ms.id)).id is null
      and ms.guest_passes_total - ms.guest_passes_used > 0
    order by ms.end_date
    limit 1
    for update;

    if v_ms.id is null then
      if not exists (select 1 from public.memberships ms where ms.member_id = v_host.id and ms.status = 'active' and ms.end_date >= v_today) then
        raise exception 'HOST_NO_ACTIVE_MEMBERSHIP: the host has no active membership' using errcode = '22023';
      end if;
      if not exists (select 1 from public.memberships ms where ms.member_id = v_host.id and ms.status = 'active' and ms.end_date >= v_today
                     and (public.membership_freeze_on(ms.id)).id is null) then
        raise exception 'HOST_FROZEN: the host''s membership is frozen' using errcode = '22023';
      end if;
      raise exception 'NO_GUEST_PASSES_LEFT: the host has no guest passes left' using errcode = '22023';
    end if;
  elsif p_visit_type = 'free_trial' then
    select coalesce(s.free_trial_window_days, 90), coalesce(s.free_trial_enabled, true)
      into v_window, v_trial_enabled
    from (select 1) one left join public.guest_branch_settings s on s.branch_id = p_branch_id;
    if not v_trial_enabled then
      raise exception 'FREE_TRIAL_DISABLED: this branch does not offer free trials' using errcode = '22023';
    end if;
    if exists (
      select 1 from public.guest_visits g
      where g.guest_phone = v_phone and g.visit_type = 'free_trial' and g.visit_day > v_today - v_window
    ) then
      raise exception 'FREE_TRIAL_USED: this phone already had a free trial in the last % days', v_window using errcode = '22023';
    end if;
  end if;

  select full_name into v_actor_name from public.profiles where id = v_uid;

  -- Find this person's open lead in the branch, else the newest lead of any status.
  select l.* into v_lead
  from public.leads l
  where l.branch_id = p_branch_id and public.normalize_eg_mobile(l.phone) = v_phone and l.status <> 'converted'
  order by (l.status in ('new', 'contacted', 'follow_up')) desc, l.created_at desc
  limit 1
  for update;

  -- Who follows up.
  v_owner := v_lead.assigned_to;
  if v_owner is not null and not exists (
    select 1 from public.profiles p where p.id = v_owner and p.is_active and p.branch_id = p_branch_id
      and p.role in ('sales_employee', 'branch_manager')) then
    v_owner := null;
  end if;
  if v_owner is null and v_ms.id is not null then
    select p.id into v_owner from public.profiles p
    where p.id = v_ms.sold_by and p.is_active and p.role = 'sales_employee' and p.branch_id = p_branch_id;
  end if;
  if v_owner is null then
    select p.id into v_owner
    from public.profiles p
    left join public.leads l on l.assigned_to = p.id and l.status in ('new', 'contacted', 'follow_up')
    where p.role = 'sales_employee' and p.is_active and p.branch_id = p_branch_id
    group by p.id
    order by count(l.id), p.id
    limit 1;
  end if;
  select full_name into v_owner_name from public.profiles where id = v_owner;

  if v_lead.id is null then
    insert into public.leads (branch_id, full_name, phone, source, status, assigned_to, created_by, interest_notes, referred_by_member_id)
    values (p_branch_id, v_name, '0' || pg_catalog.right(v_phone, 10),
            case when p_visit_type = 'member_invite' then 'referral'::public.lead_source else 'walk_in'::public.lead_source end,
            'new', v_owner, v_uid,
            case p_visit_type when 'member_invite' then 'Guest of ' || v_host.full_name
                              when 'free_trial' then 'Free trial visit' else 'Paid day pass' end,
            v_host.id)
    returning * into v_lead;
    v_lead_created := true;
  else
    update public.leads
       -- Production's trg_enforce_lead_assignment_rules lets only a branch manager or super admin
       -- assign a lead to someone else, so reception leaves an unassigned lead in the branch pool.
       set assigned_to = case when v_lead.assigned_to is null and v_role in ('branch_manager', 'super_admin')
                              then v_owner else v_lead.assigned_to end,
           status = case when v_lead.status = 'lost' then 'follow_up'::public.lead_status else v_lead.status end,
           referred_by_member_id = coalesce(v_lead.referred_by_member_id, v_host.id)
     where id = v_lead.id
    returning * into v_lead;
    v_owner := v_lead.assigned_to;
    select full_name into v_owner_name from public.profiles where id = v_owner;
  end if;

  insert into public.lead_activities (lead_id, branch_id, actor_id, actor_name, kind, outcome, note, detail)
  values (v_lead.id, p_branch_id, v_uid, v_actor_name, 'visit', 'attended_visit',
          case p_visit_type when 'member_invite' then 'Guest visit, invited by ' || v_host.full_name
                            when 'free_trial' then 'Free trial visit' else 'Paid day pass visit' end,
          jsonb_build_object('visit_type', p_visit_type, 'host_member_id', v_host.id, 'host_name', v_host.full_name));

  if v_lead.assigned_to is not null and not exists (
    select 1 from public.lead_followups f
    where f.lead_id = v_lead.id and f.status = 'pending' and (f.due_at at time zone 'Africa/Cairo')::date <= v_today
  ) then
    insert into public.lead_followups (lead_id, branch_id, due_at, note, kind, created_by)
    values (v_lead.id, p_branch_id,
            least(now() + interval '1 hour', ((v_today + 1)::timestamp at time zone 'Africa/Cairo') - interval '1 minute'),
            'Guest visited today — follow up before they forget us', 'call', v_uid);
  end if;

  if v_ms.id is not null then
    perform pg_catalog.set_config('ninth.guest_rpc', 'on', true);
    update public.memberships set guest_passes_used = guest_passes_used + 1 where id = v_ms.id
    returning guest_passes_total - guest_passes_used into v_passes_left;
    perform pg_catalog.set_config('ninth.guest_rpc', 'off', true);
  end if;

  insert into public.guest_visits (branch_id, visit_type, host_member_id, host_membership_id, guest_name, guest_phone,
                                   checked_in_by, lead_id, notes)
  values (p_branch_id, p_visit_type, v_host.id, v_ms.id, v_name, v_phone, v_uid, v_lead.id,
          nullif(pg_catalog.btrim(coalesce(p_notes, '')), ''))
  returning id into v_visit_id;

  perform public.log_audit_event('guest_check_in', 'guest_visits', v_visit_id, null,
    jsonb_build_object('visit_type', p_visit_type, 'guest_phone', v_phone, 'lead_id', v_lead.id, 'lead_created', v_lead_created),
    jsonb_build_object('host_member_id', v_host.id, 'host_membership_id', v_ms.id, 'passes_left', v_passes_left));

  return query select v_visit_id, v_lead.id, v_lead_created, v_owner, v_owner_name, v_host.full_name, v_passes_left;
end;
$$;

comment on function public.check_in_guest(uuid, text, text, text, uuid, text) is
  'Guest check-in in one transaction: validates host / phone / free-trial window, uses one guest pass for invites, creates or reopens the lead with a visit activity and a follow-up due today, records guest_visits, audits.';

revoke execute on function public.check_in_guest(uuid, text, text, text, uuid, text) from public, anon;
grant execute on function public.check_in_guest(uuid, text, text, text, uuid, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- set_membership_guest_passes: branch manager / super admin
-- ---------------------------------------------------------------------------
create or replace function public.set_membership_guest_passes(p_membership_id uuid, p_total integer, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ms public.memberships;
begin
  if auth.uid() is null or public.auth_role() not in ('branch_manager', 'super_admin') then
    raise exception 'NOT_AUTHORIZED: only a branch manager or super admin can change guest passes' using errcode = '42501';
  end if;
  select * into v_ms from public.memberships where id = p_membership_id for update;
  if v_ms.id is null then
    raise exception 'MEMBERSHIP_NOT_FOUND' using errcode = 'P0002';
  end if;
  if not public.is_branch_staff(v_ms.branch_id) then
    raise exception 'NOT_AUTHORIZED: membership belongs to another branch' using errcode = '42501';
  end if;
  if p_total is null or p_total < v_ms.guest_passes_used or p_total > 100 then
    raise exception 'INVALID_GUEST_PASSES: the total must be between % (already used) and 100', v_ms.guest_passes_used
      using errcode = '22023';
  end if;
  update public.memberships set guest_passes_total = p_total where id = p_membership_id;
  perform public.log_audit_event('membership_guest_passes', 'memberships', p_membership_id,
    jsonb_build_object('guest_passes_total', v_ms.guest_passes_total), jsonb_build_object('guest_passes_total', p_total),
    jsonb_build_object('reason', nullif(pg_catalog.btrim(coalesce(p_reason, '')), '')));
end;
$$;

revoke execute on function public.set_membership_guest_passes(uuid, integer, text) from public, anon;
grant execute on function public.set_membership_guest_passes(uuid, integer, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- guest_visit_report: guests per month, conversions, top hosts. Branch manager (own branch), super admin (any / all).
-- ---------------------------------------------------------------------------
create or replace function public.guest_visit_report(p_branch_id uuid, p_from date, p_to date)
returns table (
  month date,
  visits bigint,
  unique_guests bigint,
  invites bigint,
  free_trials bigint,
  day_passes bigint,
  converted bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not (public.is_super_admin()
      or (public.auth_role() = 'branch_manager' and p_branch_id is not null and public.is_branch_staff(p_branch_id))) then
    raise exception 'NOT_AUTHORIZED: guest reports are for branch managers and super admins' using errcode = '42501';
  end if;
  return query
  with v as (
    select g.*, l.converted_member_id, l.converted_at
    from public.guest_visits g left join public.leads l on l.id = g.lead_id
    where (p_branch_id is null or g.branch_id = p_branch_id) and g.visit_day between p_from and p_to
  )
  select pg_catalog.date_trunc('month', v.visit_day)::date,
         count(*), count(distinct v.guest_phone),
         count(*) filter (where v.visit_type = 'member_invite'),
         count(*) filter (where v.visit_type = 'free_trial'),
         count(*) filter (where v.visit_type = 'paid_day_pass'),
         count(distinct v.guest_phone) filter (where v.converted_member_id is not null)
  from v
  group by 1
  order by 1;
end;
$$;

revoke execute on function public.guest_visit_report(uuid, date, date) from public, anon;
grant execute on function public.guest_visit_report(uuid, date, date) to authenticated, service_role;

create or replace function public.guest_top_hosts(p_branch_id uuid, p_from date, p_to date)
returns table (host_member_id uuid, host_name text, guests bigint, converted bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not (public.is_super_admin()
      or (public.auth_role() = 'branch_manager' and p_branch_id is not null and public.is_branch_staff(p_branch_id))) then
    raise exception 'NOT_AUTHORIZED: guest reports are for branch managers and super admins' using errcode = '42501';
  end if;
  return query
  select g.host_member_id, m.full_name, count(distinct g.guest_phone),
         count(distinct g.guest_phone) filter (where l.converted_member_id is not null)
  from public.guest_visits g
  join public.members m on m.id = g.host_member_id
  left join public.leads l on l.id = g.lead_id
  where g.visit_type = 'member_invite' and (p_branch_id is null or g.branch_id = p_branch_id)
    and g.visit_day between p_from and p_to
  group by g.host_member_id, m.full_name
  order by 3 desc, 4 desc, 2
  limit 20;
end;
$$;

revoke execute on function public.guest_top_hosts(uuid, date, date) from public, anon;
grant execute on function public.guest_top_hosts(uuid, date, date) to authenticated, service_role;
