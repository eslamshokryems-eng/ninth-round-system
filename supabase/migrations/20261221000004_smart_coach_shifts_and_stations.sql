-- Smart Coach, Phase 1 (4 of 5): shared Coach Station devices, coach shifts, handovers, day closure, station
-- snapshot and management overview.
--
-- Approved by Eslam on 2026-12-21 (decision 5): a Smart Coach shift is separate from HR attendance. Nothing here
-- reads or writes attendance_records, staff_shifts or clock_in_at_location().
--
-- Every coach signs in with their own account; a station is a device, never an account. A station proves it is the
-- registered device with a random token shown once at registration (only its SHA-256 is stored). Losing the token
-- only means re-registering the device from Device Management.
--
-- Shift rules: one active shift per coach; one active shift per station. Ending a shift on a station opens a handover
-- that the next coach confirms when starting their shift on that station. A manager (or Head Coach with
-- smart_coach.shifts.manage) can force-end a shift, close a handover and close the operating day. Everything audited.
--
-- Rollback: supabase/rollbacks/smart_coach_rollback.sql, section 4.

-- ---------------------------------------------------------------------------
-- Stations
-- ---------------------------------------------------------------------------
create table public.coach_stations (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  device_name text not null check (char_length(btrim(device_name)) between 1 and 60),
  device_code text not null unique,
  token_hash text not null,
  status text not null default 'active' check (status in ('active', 'disabled')),
  last_seen_at timestamptz,
  last_seen_by uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.coach_stations is
  'Shared Smart Coach station devices (a computer, monitor or tablet on the floor). Several per branch. Not readable through the API (token_hash); use sc_list_stations().';

alter table public.coach_stations enable row level security;
revoke all on public.coach_stations from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Shifts
-- ---------------------------------------------------------------------------
create table public.coach_station_shifts (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  station_id uuid references public.coach_stations(id),
  coach_id uuid references public.profiles(id) on delete set null,
  coach_name text not null,
  operating_day date not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  status text not null default 'active' check (status in ('active', 'ended', 'force_ended')),
  handover_summary text check (handover_summary is null or char_length(handover_summary) <= 1000),
  ended_by uuid references public.profiles(id) on delete set null,
  ended_by_name text,
  end_reason text check (end_reason is null or char_length(end_reason) <= 300),
  constraint coach_station_shifts_end check ((status = 'active') = (ended_at is null))
);

create unique index coach_station_shifts_one_active_per_coach
  on public.coach_station_shifts (coach_id) where status = 'active';
create unique index coach_station_shifts_one_active_per_station
  on public.coach_station_shifts (station_id) where status = 'active' and station_id is not null;
create index idx_coach_station_shifts_branch_day on public.coach_station_shifts (branch_id, operating_day);

alter table public.coach_station_shifts enable row level security;
create policy "smart coach staff read shifts" on public.coach_station_shifts
  for select using (public.has_permission('smart_coach.view') and public.is_branch_staff(branch_id));
revoke insert, update, delete, truncate on public.coach_station_shifts from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Handovers
-- ---------------------------------------------------------------------------
create table public.coach_station_handovers (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  station_id uuid references public.coach_stations(id),
  outgoing_shift_id uuid not null unique references public.coach_station_shifts(id),
  outgoing_coach_id uuid references public.profiles(id) on delete set null,
  outgoing_coach_name text not null,
  incoming_shift_id uuid references public.coach_station_shifts(id),
  incoming_coach_id uuid references public.profiles(id) on delete set null,
  incoming_coach_name text,
  handover_notes text check (handover_notes is null or char_length(handover_notes) <= 1000),
  open_items jsonb not null default '{}'::jsonb,
  handed_over_at timestamptz not null default now(),
  received_at timestamptz,
  status text not null default 'pending' check (status in ('pending', 'received', 'closed_by_manager')),
  closed_by uuid references public.profiles(id) on delete set null,
  closed_by_name text,
  close_note text check (close_note is null or char_length(close_note) <= 300)
);

create index idx_handovers_station_pending on public.coach_station_handovers (station_id) where status = 'pending';
create index idx_handovers_branch_time on public.coach_station_handovers (branch_id, handed_over_at desc);

alter table public.coach_station_handovers enable row level security;
create policy "smart coach staff read handovers" on public.coach_station_handovers
  for select using (public.has_permission('smart_coach.view') and public.is_branch_staff(branch_id));
revoke insert, update, delete, truncate on public.coach_station_handovers from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Day closures
-- ---------------------------------------------------------------------------
create table public.smart_coach_day_closures (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches(id),
  operating_day date not null,
  closed_by uuid references public.profiles(id) on delete set null,
  closed_by_name text not null,
  closed_at timestamptz not null default now(),
  summary jsonb not null default '{}'::jsonb,
  unique (branch_id, operating_day)
);

alter table public.smart_coach_day_closures enable row level security;
create policy "smart coach reports read day closures" on public.smart_coach_day_closures
  for select using (public.has_permission('smart_coach.view') and public.is_branch_staff(branch_id));
revoke insert, update, delete, truncate on public.smart_coach_day_closures from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.sc_token_hash(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(pg_catalog.sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
$$;

revoke execute on function public.sc_token_hash(text) from public, anon, authenticated;

create or replace function public.sc_new_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;

revoke execute on function public.sc_new_token() from public, anon, authenticated;

create or replace function public.sc_shift_json(s public.coach_station_shifts)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', s.id, 'branch_id', s.branch_id, 'station_id', s.station_id,
    'station_name', (select st.device_name from public.coach_stations st where st.id = s.station_id),
    'coach_id', s.coach_id, 'coach_name', s.coach_name, 'operating_day', s.operating_day,
    'started_at', s.started_at, 'ended_at', s.ended_at, 'status', s.status,
    'handover_summary', s.handover_summary, 'ended_by_name', s.ended_by_name, 'end_reason', s.end_reason);
$$;

revoke execute on function public.sc_shift_json(public.coach_station_shifts) from public, anon, authenticated;

create or replace function public.sc_handover_json(h public.coach_station_handovers)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', h.id, 'station_id', h.station_id,
    'station_name', (select st.device_name from public.coach_stations st where st.id = h.station_id),
    'outgoing_shift_id', h.outgoing_shift_id, 'outgoing_coach_name', h.outgoing_coach_name,
    'incoming_coach_name', h.incoming_coach_name, 'handover_notes', h.handover_notes, 'open_items', h.open_items,
    'handed_over_at', h.handed_over_at, 'received_at', h.received_at, 'status', h.status,
    'closed_by_name', h.closed_by_name, 'close_note', h.close_note);
$$;

revoke execute on function public.sc_handover_json(public.coach_station_handovers) from public, anon, authenticated;

-- Open follow-ups for a branch: notes flagged for follow-up and not cleared, plus active alerts due for review.
create or replace function public.sc_open_follow_ups(p_branch_id uuid, p_limit integer default 30)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(x order by x->>'since' desc), '[]'::jsonb)
  from (
    (select jsonb_build_object('kind', 'note', 'id', n.id, 'member_id', n.member_id, 'member_name', m.full_name,
                               'member_code', m.member_code, 'text', coalesce(n.notes, ''),
                               'by', n.coach_name, 'since', n.created_at) as x
     from public.member_training_notes n join public.members m on m.id = n.member_id
     where n.branch_id = p_branch_id and n.follow_up_required and n.follow_up_cleared_at is null
     order by n.created_at desc limit p_limit)
    union all
    (select jsonb_build_object('kind', 'alert_review', 'id', a.id, 'member_id', a.member_id, 'member_name', m.full_name,
                               'member_code', m.member_code, 'text', a.category || ': ' || a.description,
                               'by', a.reported_by_name, 'since', a.review_date::timestamptz) as x
     from public.member_training_alerts a join public.members m on m.id = a.member_id
     where a.branch_id = p_branch_id and a.status = 'active' and a.review_date is not null
       and a.review_date <= public.sc_operating_day(p_branch_id, now())
     order by a.review_date desc limit p_limit)
  ) items;
$$;

revoke execute on function public.sc_open_follow_ups(uuid, integer) from public, anon, authenticated;

-- One row of the station's check-in list.
create or replace function public.sc_check_in_card(p_check_in_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'check_in_id', c.id, 'member_id', c.member_id, 'member_name', m.full_name, 'member_code', m.member_code,
    'profile_image_url', m.profile_image_url, 'checked_in_at', c.checked_in_at, 'source', c.source,
    'operator_name', (select p.full_name from public.profiles p where p.id = c.checked_in_by),
    'active_alerts', coalesce((select jsonb_agg(jsonb_build_object('category', a.category, 'description', a.description,
                                                                   'source', a.source) order by a.reported_at desc)
                               from public.member_training_alerts a
                               where a.member_id = c.member_id and a.status = 'active'), '[]'::jsonb),
    'follow_up_open', exists (select 1 from public.member_training_notes n
                              where n.member_id = c.member_id and n.follow_up_required and n.follow_up_cleared_at is null)
                      or exists (select 1 from public.member_training_alerts a
                                 where a.member_id = c.member_id and a.status = 'active' and a.review_date is not null
                                   and a.review_date <= coalesce(c.operating_day, public.sc_operating_day(c.branch_id, c.checked_in_at))),
    'has_note_today', exists (select 1 from public.member_training_notes n
                              where n.member_id = c.member_id
                                and n.operating_day = coalesce(c.operating_day, public.sc_operating_day(c.branch_id, c.checked_in_at))),
    'visits', public.sc_member_visit_stats(c.member_id))
  from public.check_ins c join public.members m on m.id = c.member_id
  where c.id = p_check_in_id;
$$;

revoke execute on function public.sc_check_in_card(uuid) from public, anon, authenticated;

-- Public wrapper for one card (used when a realtime event arrives), with the same authorization as the snapshot.
create or replace function public.sc_get_check_in_card(p_check_in_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch uuid;
begin
  select c.branch_id into v_branch from public.check_ins c where c.id = p_check_in_id;
  if v_branch is null then raise exception 'CHECK_IN_NOT_FOUND' using errcode = 'P0002'; end if;
  perform public.sc_assert('smart_coach.view', v_branch);
  return public.sc_check_in_card(p_check_in_id);
end;
$$;

revoke execute on function public.sc_get_check_in_card(uuid) from public, anon;
grant execute on function public.sc_get_check_in_card(uuid) to authenticated;

-- Check-ins of one operating day (index-friendly: the day is at most ~1 day wide around the local date).
create or replace function public.sc_day_check_in_ids(p_branch_id uuid, p_day date)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id from public.check_ins c
  where c.branch_id = p_branch_id
    and c.checked_in_at >= (p_day - 2)::timestamptz and c.checked_in_at < (p_day + 3)::timestamptz
    and coalesce(c.operating_day, public.sc_operating_day(c.branch_id, c.checked_in_at)) = p_day;
$$;

revoke execute on function public.sc_day_check_in_ids(uuid, date) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Station snapshot: everything the Coach Station dashboard shows, in one call.
-- ---------------------------------------------------------------------------
create or replace function public.sc_station_snapshot(p_branch_id uuid default null, p_station_id uuid default null,
                                                      p_limit integer default 40)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch uuid := public.sc_resolve_branch(p_branch_id);
  v_day date;
  v_limit integer := least(greatest(coalesce(p_limit, 40), 1), 200);
begin
  perform public.sc_assert('smart_coach.view', v_branch);
  v_day := public.sc_operating_day(v_branch, now());

  return jsonb_build_object(
    'server_time', now(),
    'operating_day', v_day,
    'branch', (select jsonb_build_object('id', b.id, 'name', b.name) from public.branches b where b.id = v_branch),
    'settings', (select jsonb_build_object(
                   'timezone', coalesce(s.timezone, 'Africa/Cairo'),
                   'operating_day_starts_at', coalesce(s.operating_day_starts_at, time '00:00'),
                   'inactivity_lock_minutes', coalesce(s.inactivity_lock_minutes, 10))
                 from (select 1) one left join public.smart_coach_branch_settings s on s.branch_id = v_branch),
    'checked_in_today', (select count(distinct c.member_id) from public.check_ins c
                         where c.id in (select public.sc_day_check_in_ids(v_branch, v_day))),
    'recent_check_ins', coalesce((
      select jsonb_agg(public.sc_check_in_card(c.id) order by c.checked_in_at desc)
      from (select c.id, c.checked_in_at from public.check_ins c
            where c.id in (select public.sc_day_check_in_ids(v_branch, v_day))
            order by c.checked_in_at desc limit v_limit) c), '[]'::jsonb),
    'active_alerts_today', coalesce((
      select jsonb_agg(jsonb_build_object('member_id', a.member_id, 'member_name', m.full_name,
                                          'member_code', m.member_code, 'alert', public.sc_alert_json(a))
                       order by a.reported_at desc)
      from public.member_training_alerts a join public.members m on m.id = a.member_id
      where a.status = 'active'
        and a.member_id in (select c.member_id from public.check_ins c
                            where c.id in (select public.sc_day_check_in_ids(v_branch, v_day)))), '[]'::jsonb),
    'active_alerts_total', (select count(*) from public.member_training_alerts a
                            where a.branch_id = v_branch and a.status = 'active'),
    'follow_ups', public.sc_open_follow_ups(v_branch, 30),
    'my_shift', (select public.sc_shift_json(s) from public.coach_station_shifts s
                 where s.coach_id = auth.uid() and s.status = 'active' limit 1),
    'station', case when p_station_id is null then null else (
      select jsonb_build_object(
        'id', st.id, 'device_name', st.device_name, 'device_code', st.device_code, 'status', st.status,
        'active_shift', (select public.sc_shift_json(s) from public.coach_station_shifts s
                         where s.station_id = st.id and s.status = 'active' limit 1),
        'pending_handover', (select public.sc_handover_json(h) from public.coach_station_handovers h
                             where h.station_id = st.id and h.status = 'pending'
                             order by h.handed_over_at desc limit 1))
      from public.coach_stations st where st.id = p_station_id and st.branch_id = v_branch) end,
    'last_handover', (select public.sc_handover_json(h) from public.coach_station_handovers h
                      where h.branch_id = v_branch and h.handed_over_at > now() - interval '24 hours'
                      order by h.handed_over_at desc limit 1),
    'day_closed', exists (select 1 from public.smart_coach_day_closures d
                          where d.branch_id = v_branch and d.operating_day = v_day),
    'can', jsonb_build_object(
      'write_notes', public.has_permission('smart_coach.notes.write'),
      'manage_alerts', public.has_permission('smart_coach.alerts.manage'),
      'manage_shifts', public.has_permission('smart_coach.shifts.manage'),
      'view_reports', public.has_permission('smart_coach.reports.view'),
      'manage_devices', public.has_permission('smart_coach.devices.manage'),
      'check_in', public.auth_role() in ('reception', 'branch_manager', 'super_admin', 'coach'))
  );
end;
$$;

revoke execute on function public.sc_station_snapshot(uuid, uuid, integer) from public, anon;
grant execute on function public.sc_station_snapshot(uuid, uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Station management
-- ---------------------------------------------------------------------------
create or replace function public.sc_register_station(p_device_name text, p_branch_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch uuid := public.sc_resolve_branch(p_branch_id);
  v_token text := public.sc_new_token();
  v_code text;
  v_row public.coach_stations%rowtype;
begin
  perform public.sc_assert('smart_coach.devices.manage', v_branch);
  loop
    v_code := 'ST-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6));
    exit when not exists (select 1 from public.coach_stations s where s.device_code = v_code);
  end loop;

  insert into public.coach_stations (branch_id, device_name, device_code, token_hash, created_by)
  values (v_branch, btrim(p_device_name), v_code, public.sc_token_hash(v_token), auth.uid())
  returning * into v_row;

  perform public.log_audit_event('coach_station_register', 'coach_station', v_row.id, null,
                                 to_jsonb(v_row) - 'token_hash', '{}'::jsonb);
  return jsonb_build_object('station_id', v_row.id, 'device_code', v_row.device_code,
                            'device_name', v_row.device_name, 'token', v_token);
end;
$$;

revoke execute on function public.sc_register_station(text, uuid) from public, anon;
grant execute on function public.sc_register_station(text, uuid) to authenticated;

-- Pair this browser with an existing station again (lost storage, new browser): issues a new token.
create or replace function public.sc_reset_station_token(p_station_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.coach_stations%rowtype;
  v_token text := public.sc_new_token();
begin
  select * into v_row from public.coach_stations s where s.id = p_station_id for update;
  if v_row.id is null then raise exception 'STATION_NOT_FOUND' using errcode = 'P0002'; end if;
  perform public.sc_assert('smart_coach.devices.manage', v_row.branch_id);
  update public.coach_stations s set token_hash = public.sc_token_hash(v_token), updated_at = now()
   where s.id = p_station_id;
  perform public.log_audit_event('coach_station_pair', 'coach_station', p_station_id, null, null, '{}'::jsonb);
  return jsonb_build_object('station_id', v_row.id, 'device_code', v_row.device_code,
                            'device_name', v_row.device_name, 'token', v_token);
end;
$$;

revoke execute on function public.sc_reset_station_token(uuid) from public, anon;
grant execute on function public.sc_reset_station_token(uuid) to authenticated;

create or replace function public.sc_set_station_status(p_station_id uuid, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.coach_stations%rowtype;
  v_after public.coach_stations%rowtype;
begin
  select * into v_before from public.coach_stations s where s.id = p_station_id for update;
  if v_before.id is null then raise exception 'STATION_NOT_FOUND' using errcode = 'P0002'; end if;
  perform public.sc_assert('smart_coach.devices.manage', v_before.branch_id);
  if p_status not in ('active', 'disabled') then raise exception 'INVALID_STATUS' using errcode = '22023'; end if;
  if p_status = 'disabled' and exists (select 1 from public.coach_station_shifts s
                                       where s.station_id = p_station_id and s.status = 'active') then
    raise exception 'STATION_HAS_ACTIVE_SHIFT: end or force-end the shift first' using errcode = '22023';
  end if;
  update public.coach_stations s set status = p_status, updated_at = now() where s.id = p_station_id
  returning * into v_after;
  perform public.log_audit_event('coach_station_status', 'coach_station', p_station_id,
                                 to_jsonb(v_before) - 'token_hash', to_jsonb(v_after) - 'token_hash', '{}'::jsonb);
  return jsonb_build_object('station_id', v_after.id, 'status', v_after.status);
end;
$$;

revoke execute on function public.sc_set_station_status(uuid, text) from public, anon;
grant execute on function public.sc_set_station_status(uuid, text) to authenticated;

-- Called by a paired station every minute or so; proves the device and updates "last activity".
create or replace function public.sc_station_heartbeat(p_station_id uuid, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.coach_stations%rowtype;
begin
  select * into v_row from public.coach_stations s where s.id = p_station_id;
  if v_row.id is null or v_row.token_hash <> public.sc_token_hash(p_token) then
    return jsonb_build_object('ok', false, 'reason', 'UNKNOWN_STATION');
  end if;
  perform public.sc_assert('smart_coach.view', v_row.branch_id);
  if v_row.status <> 'active' then
    return jsonb_build_object('ok', false, 'reason', 'STATION_DISABLED');
  end if;
  update public.coach_stations s set last_seen_at = now(), last_seen_by = auth.uid() where s.id = p_station_id;
  return jsonb_build_object('ok', true, 'station_id', v_row.id, 'device_name', v_row.device_name,
                            'device_code', v_row.device_code, 'branch_id', v_row.branch_id);
end;
$$;

revoke execute on function public.sc_station_heartbeat(uuid, text) from public, anon;
grant execute on function public.sc_station_heartbeat(uuid, text) to authenticated;

create or replace function public.sc_list_stations(p_branch_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch uuid := public.sc_resolve_branch(p_branch_id);
begin
  perform public.sc_assert('smart_coach.view', v_branch);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', st.id, 'device_name', st.device_name, 'device_code', st.device_code, 'status', st.status,
      'last_seen_at', st.last_seen_at,
      'last_seen_by_name', (select p.full_name from public.profiles p where p.id = st.last_seen_by),
      'created_at', st.created_at,
      'active_shift', (select public.sc_shift_json(s) from public.coach_station_shifts s
                       where s.station_id = st.id and s.status = 'active' limit 1),
      'pending_handover', (select public.sc_handover_json(h) from public.coach_station_handovers h
                           where h.station_id = st.id and h.status = 'pending' order by h.handed_over_at desc limit 1))
      order by st.device_name)
    from public.coach_stations st where st.branch_id = v_branch), '[]'::jsonb);
end;
$$;

revoke execute on function public.sc_list_stations(uuid) from public, anon;
grant execute on function public.sc_list_stations(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Shifts and handovers
-- ---------------------------------------------------------------------------
-- What a shift leaves behind: check-ins during it, members checked in without a note, open follow-ups.
create or replace function public.sc_shift_open_items(p_shift_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with s as (select * from public.coach_station_shifts where id = p_shift_id),
  ci as (
    select distinct on (c.member_id) c.member_id, m.full_name, m.member_code,
           coalesce(c.operating_day, public.sc_operating_day(c.branch_id, c.checked_in_at)) as day
    from public.check_ins c join public.members m on m.id = c.member_id, s
    where c.branch_id = s.branch_id and c.checked_in_at >= s.started_at
      and c.checked_in_at < coalesce(s.ended_at, now())
    order by c.member_id, c.checked_in_at
  )
  select jsonb_build_object(
    'check_ins_during_shift', (select count(*) from ci),
    'notes_written', (select count(*) from public.member_training_notes n, s
                      where n.coach_id = s.coach_id and n.created_at >= s.started_at
                        and n.created_at < coalesce(s.ended_at, now())),
    'members_without_note', coalesce((
      select jsonb_agg(jsonb_build_object('member_id', ci.member_id, 'member_name', ci.full_name,
                                          'member_code', ci.member_code) order by ci.full_name)
      from ci where not exists (select 1 from public.member_training_notes n
                                where n.member_id = ci.member_id and n.operating_day = ci.day)), '[]'::jsonb),
    'open_follow_ups', (select public.sc_open_follow_ups(s.branch_id, 30) from s));
$$;

revoke execute on function public.sc_shift_open_items(uuid) from public, anon, authenticated;

create or replace function public.sc_shift_summary(p_shift_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_shift public.coach_station_shifts%rowtype;
begin
  select * into v_shift from public.coach_station_shifts s where s.id = p_shift_id;
  if v_shift.id is null then raise exception 'SHIFT_NOT_FOUND' using errcode = 'P0002'; end if;
  perform public.sc_assert('smart_coach.view', v_shift.branch_id);
  return jsonb_build_object('shift', public.sc_shift_json(v_shift), 'open_items', public.sc_shift_open_items(p_shift_id));
end;
$$;

revoke execute on function public.sc_shift_summary(uuid) from public, anon;
grant execute on function public.sc_shift_summary(uuid) to authenticated;

create or replace function public.sc_start_shift(p_station_id uuid default null, p_station_token text default null,
                                                 p_receive_handover_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch uuid;
  v_station public.coach_stations%rowtype;
  v_pending public.coach_station_handovers%rowtype;
  v_busy public.coach_station_shifts%rowtype;
  v_row public.coach_station_shifts%rowtype;
begin
  if p_station_id is not null then
    select * into v_station from public.coach_stations s where s.id = p_station_id for update;
    if v_station.id is null or v_station.token_hash <> public.sc_token_hash(p_station_token) then
      raise exception 'UNKNOWN_STATION: this device is not paired with the station' using errcode = '42501';
    end if;
    if v_station.status <> 'active' then
      raise exception 'STATION_DISABLED' using errcode = '22023';
    end if;
    v_branch := v_station.branch_id;
  else
    v_branch := public.sc_resolve_branch(null);
  end if;
  perform public.sc_assert('smart_coach.view', v_branch);

  if exists (select 1 from public.coach_station_shifts s where s.coach_id = auth.uid() and s.status = 'active') then
    raise exception 'ALREADY_ON_SHIFT: end your current shift first' using errcode = '22023';
  end if;

  if v_station.id is not null then
    select * into v_busy from public.coach_station_shifts s where s.station_id = v_station.id and s.status = 'active';
    if v_busy.id is not null then
      raise exception 'STATION_BUSY: % is on shift at this station', v_busy.coach_name using errcode = '22023';
    end if;
    select * into v_pending from public.coach_station_handovers h
    where h.station_id = v_station.id and h.status = 'pending' order by h.handed_over_at desc limit 1 for update;
    if v_pending.id is not null and v_pending.id is distinct from p_receive_handover_id then
      raise exception 'HANDOVER_PENDING: confirm the handover from % first', v_pending.outgoing_coach_name
        using errcode = '22023';
    end if;
  end if;

  insert into public.coach_station_shifts (branch_id, station_id, coach_id, coach_name, operating_day)
  values (v_branch, v_station.id, auth.uid(), public.sc_caller_name(), public.sc_operating_day(v_branch, now()))
  returning * into v_row;

  if v_pending.id is not null then
    update public.coach_station_handovers h
       set status = 'received', received_at = now(), incoming_shift_id = v_row.id,
           incoming_coach_id = auth.uid(), incoming_coach_name = v_row.coach_name
     where h.id = v_pending.id;
    perform public.log_audit_event('device_handover_receive', 'coach_station_handover', v_pending.id, null, null,
                                   jsonb_build_object('incoming_shift_id', v_row.id, 'station_id', v_station.id));
  end if;

  if v_station.id is not null then
    update public.coach_stations s set last_seen_at = now(), last_seen_by = auth.uid() where s.id = v_station.id;
  end if;

  perform public.log_audit_event('coach_shift_start', 'coach_station_shift', v_row.id, null, to_jsonb(v_row), '{}'::jsonb);
  return public.sc_shift_json(v_row);
end;
$$;

revoke execute on function public.sc_start_shift(uuid, text, uuid) from public, anon;
grant execute on function public.sc_start_shift(uuid, text, uuid) to authenticated;

-- Shared by end / force-end / close day.
create or replace function public.sc_finish_shift(p_shift_id uuid, p_status text, p_summary text, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.coach_station_shifts%rowtype;
  v_after public.coach_station_shifts%rowtype;
  v_handover public.coach_station_handovers%rowtype;
begin
  select * into v_before from public.coach_station_shifts s where s.id = p_shift_id for update;
  if v_before.status <> 'active' then
    raise exception 'SHIFT_NOT_ACTIVE' using errcode = '22023';
  end if;

  update public.coach_station_shifts s
     set status = p_status, ended_at = now(), handover_summary = nullif(btrim(coalesce(p_summary, '')), ''),
         ended_by = auth.uid(), ended_by_name = public.sc_caller_name(),
         end_reason = nullif(btrim(coalesce(p_reason, '')), '')
   where s.id = p_shift_id
  returning * into v_after;

  insert into public.coach_station_handovers
    (branch_id, station_id, outgoing_shift_id, outgoing_coach_id, outgoing_coach_name, handover_notes, open_items)
  values (v_after.branch_id, v_after.station_id, v_after.id, v_after.coach_id, v_after.coach_name,
          v_after.handover_summary, public.sc_shift_open_items(v_after.id))
  returning * into v_handover;

  perform public.log_audit_event(
    case when p_status = 'ended' then 'coach_shift_end' else 'coach_shift_force_end' end,
    'coach_station_shift', p_shift_id, to_jsonb(v_before), to_jsonb(v_after),
    jsonb_build_object('handover_id', v_handover.id, 'reason', v_after.end_reason));
  perform public.log_audit_event('device_handover', 'coach_station_handover', v_handover.id, null,
                                 to_jsonb(v_handover), jsonb_build_object('station_id', v_after.station_id));

  return jsonb_build_object('shift', public.sc_shift_json(v_after), 'handover', public.sc_handover_json(v_handover));
end;
$$;

revoke execute on function public.sc_finish_shift(uuid, text, text, text) from public, anon, authenticated;

create or replace function public.sc_end_shift(p_shift_id uuid, p_handover_summary text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift public.coach_station_shifts%rowtype;
begin
  select * into v_shift from public.coach_station_shifts s where s.id = p_shift_id;
  if v_shift.id is null then raise exception 'SHIFT_NOT_FOUND' using errcode = 'P0002'; end if;
  perform public.sc_assert('smart_coach.view', v_shift.branch_id);
  if v_shift.coach_id is distinct from auth.uid() then
    raise exception 'NOT_AUTHORIZED: this is another coach''s shift' using errcode = '42501';
  end if;
  return public.sc_finish_shift(p_shift_id, 'ended', p_handover_summary, null);
end;
$$;

revoke execute on function public.sc_end_shift(uuid, text) from public, anon;
grant execute on function public.sc_end_shift(uuid, text) to authenticated;

create or replace function public.sc_force_end_shift(p_shift_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shift public.coach_station_shifts%rowtype;
begin
  select * into v_shift from public.coach_station_shifts s where s.id = p_shift_id;
  if v_shift.id is null then raise exception 'SHIFT_NOT_FOUND' using errcode = 'P0002'; end if;
  perform public.sc_assert('smart_coach.shifts.manage', v_shift.branch_id);
  if char_length(btrim(coalesce(p_reason, ''))) = 0 then
    raise exception 'REASON_REQUIRED' using errcode = '22023';
  end if;
  return public.sc_finish_shift(p_shift_id, 'force_ended', null, p_reason);
end;
$$;

revoke execute on function public.sc_force_end_shift(uuid, text) from public, anon;
grant execute on function public.sc_force_end_shift(uuid, text) to authenticated;

create or replace function public.sc_close_handover(p_handover_id uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.coach_station_handovers%rowtype;
  v_after public.coach_station_handovers%rowtype;
begin
  select * into v_before from public.coach_station_handovers h where h.id = p_handover_id for update;
  if v_before.id is null then raise exception 'HANDOVER_NOT_FOUND' using errcode = 'P0002'; end if;
  perform public.sc_assert('smart_coach.shifts.manage', v_before.branch_id);
  if v_before.status <> 'pending' then raise exception 'HANDOVER_NOT_PENDING' using errcode = '22023'; end if;
  update public.coach_station_handovers h
     set status = 'closed_by_manager', closed_by = auth.uid(), closed_by_name = public.sc_caller_name(),
         close_note = nullif(btrim(coalesce(p_note, '')), '')
   where h.id = p_handover_id
  returning * into v_after;
  perform public.log_audit_event('device_handover_close', 'coach_station_handover', p_handover_id,
                                 to_jsonb(v_before), to_jsonb(v_after), '{}'::jsonb);
  return public.sc_handover_json(v_after);
end;
$$;

revoke execute on function public.sc_close_handover(uuid, text) from public, anon;
grant execute on function public.sc_close_handover(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Management
-- ---------------------------------------------------------------------------
create or replace function public.sc_day_stats(p_branch_id uuid, p_day date)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with ci as (select c.* from public.check_ins c where c.id in (select public.sc_day_check_in_ids(p_branch_id, p_day)))
  select jsonb_build_object(
    'check_ins', (select count(*) from ci),
    'members_checked_in', (select count(distinct member_id) from ci),
    'coach_check_ins', (select count(*) from ci where ci.source = 'coach'),
    'notes', (select count(*) from public.member_training_notes n where n.branch_id = p_branch_id and n.operating_day = p_day),
    'members_without_note', (select count(distinct ci.member_id) from ci
                             where not exists (select 1 from public.member_training_notes n
                                               where n.member_id = ci.member_id and n.operating_day = p_day)),
    'alerts_reported', (select count(*) from public.member_training_alerts a
                        where a.branch_id = p_branch_id and public.sc_operating_day(p_branch_id, a.reported_at) = p_day),
    'alerts_resolved', (select count(*) from public.member_training_alerts a
                        where a.branch_id = p_branch_id and a.resolved_at is not null
                          and public.sc_operating_day(p_branch_id, a.resolved_at) = p_day),
    'shifts', (select count(*) from public.coach_station_shifts s where s.branch_id = p_branch_id and s.operating_day = p_day));
$$;

revoke execute on function public.sc_day_stats(uuid, date) from public, anon, authenticated;

create or replace function public.sc_manager_overview(p_branch_id uuid default null, p_day date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch uuid := public.sc_resolve_branch(p_branch_id);
  v_day date;
begin
  if not (public.has_permission('smart_coach.reports.view') or public.has_permission('smart_coach.shifts.manage')) then
    raise exception 'NOT_AUTHORIZED: smart_coach.reports.view required' using errcode = '42501';
  end if;
  perform public.sc_assert('smart_coach.view', v_branch);
  v_day := coalesce(p_day, public.sc_operating_day(v_branch, now()));

  return jsonb_build_object(
    'operating_day', v_day,
    'current_operating_day', public.sc_operating_day(v_branch, now()),
    'stats', public.sc_day_stats(v_branch, v_day),
    'active_shifts', coalesce((select jsonb_agg(public.sc_shift_json(s) order by s.started_at)
                               from public.coach_station_shifts s
                               where s.branch_id = v_branch and s.status = 'active'), '[]'::jsonb),
    'shifts', coalesce((select jsonb_agg(public.sc_shift_json(s) order by s.started_at desc)
                        from public.coach_station_shifts s
                        where s.branch_id = v_branch and s.operating_day = v_day), '[]'::jsonb),
    'handovers', coalesce((select jsonb_agg(public.sc_handover_json(h) order by h.handed_over_at desc)
                           from public.coach_station_handovers h
                           join public.coach_station_shifts s on s.id = h.outgoing_shift_id
                           where h.branch_id = v_branch and s.operating_day = v_day), '[]'::jsonb),
    'pending_handovers', coalesce((select jsonb_agg(public.sc_handover_json(h) order by h.handed_over_at desc)
                                   from public.coach_station_handovers h
                                   where h.branch_id = v_branch and h.status = 'pending'), '[]'::jsonb),
    'follow_ups', public.sc_open_follow_ups(v_branch, 50),
    'stations', public.sc_list_stations(v_branch),
    'day_closure', (select jsonb_build_object('closed_at', d.closed_at, 'closed_by_name', d.closed_by_name, 'summary', d.summary)
                    from public.smart_coach_day_closures d where d.branch_id = v_branch and d.operating_day = v_day),
    'can', jsonb_build_object('manage_shifts', public.has_permission('smart_coach.shifts.manage'),
                              'manage_devices', public.has_permission('smart_coach.devices.manage'),
                              'manage_settings', public.is_super_admin() or public.is_branch_admin(v_branch)),
    'settings', (select jsonb_build_object(
                   'timezone', coalesce(s.timezone, 'Africa/Cairo'),
                   'operating_day_starts_at', coalesce(s.operating_day_starts_at, time '00:00'),
                   'inactivity_lock_minutes', coalesce(s.inactivity_lock_minutes, 10))
                 from (select 1) one left join public.smart_coach_branch_settings s on s.branch_id = v_branch)
  );
end;
$$;

revoke execute on function public.sc_manager_overview(uuid, date) from public, anon;
grant execute on function public.sc_manager_overview(uuid, date) to authenticated;

create or replace function public.sc_close_day(p_branch_id uuid default null, p_day date default null, p_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch uuid := public.sc_resolve_branch(p_branch_id);
  v_day date;
  v_shift record;
  v_closed_shifts integer := 0;
  v_closed_handovers integer := 0;
  v_summary jsonb;
  v_row public.smart_coach_day_closures%rowtype;
begin
  perform public.sc_assert('smart_coach.shifts.manage', v_branch);
  v_day := coalesce(p_day, public.sc_operating_day(v_branch, now()));
  if exists (select 1 from public.smart_coach_day_closures d where d.branch_id = v_branch and d.operating_day = v_day) then
    raise exception 'DAY_ALREADY_CLOSED' using errcode = '22023';
  end if;

  for v_shift in select s.id from public.coach_station_shifts s
                 where s.branch_id = v_branch and s.status = 'active' and s.operating_day <= v_day loop
    perform public.sc_finish_shift(v_shift.id, 'force_ended', null, 'Operating day closed');
    v_closed_shifts := v_closed_shifts + 1;
  end loop;

  update public.coach_station_handovers h
     set status = 'closed_by_manager', closed_by = auth.uid(), closed_by_name = public.sc_caller_name(),
         close_note = coalesce(nullif(btrim(coalesce(p_note, '')), ''), 'Operating day closed')
   where h.branch_id = v_branch and h.status = 'pending';
  get diagnostics v_closed_handovers = row_count;

  v_summary := public.sc_day_stats(v_branch, v_day)
               || jsonb_build_object('shifts_force_ended', v_closed_shifts, 'handovers_closed', v_closed_handovers,
                                     'note', nullif(btrim(coalesce(p_note, '')), ''));

  insert into public.smart_coach_day_closures (branch_id, operating_day, closed_by, closed_by_name, summary)
  values (v_branch, v_day, auth.uid(), public.sc_caller_name(), v_summary)
  returning * into v_row;

  perform public.log_audit_event('smart_coach_day_close', 'smart_coach_day_closure', v_row.id, null, to_jsonb(v_row),
                                 jsonb_build_object('operating_day', v_day));
  return jsonb_build_object('operating_day', v_day, 'summary', v_summary);
end;
$$;

revoke execute on function public.sc_close_day(uuid, date, text) from public, anon;
grant execute on function public.sc_close_day(uuid, date, text) to authenticated;

create or replace function public.sc_shift_history(p_branch_id uuid default null, p_from date default null, p_to date default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch uuid := public.sc_resolve_branch(p_branch_id);
  v_to date := coalesce(p_to, public.sc_operating_day(v_branch, now()));
  v_from date := coalesce(p_from, v_to - 13);
begin
  if not (public.has_permission('smart_coach.reports.view') or public.has_permission('smart_coach.shifts.manage')) then
    raise exception 'NOT_AUTHORIZED: smart_coach.reports.view required' using errcode = '42501';
  end if;
  perform public.sc_assert('smart_coach.view', v_branch);
  if v_to - v_from > 92 then raise exception 'RANGE_TOO_LONG' using errcode = '22023'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'shift', public.sc_shift_json(s),
      'handover', (select public.sc_handover_json(h) from public.coach_station_handovers h where h.outgoing_shift_id = s.id))
      order by s.started_at desc)
    from public.coach_station_shifts s
    where s.branch_id = v_branch and s.operating_day between v_from and v_to), '[]'::jsonb);
end;
$$;

revoke execute on function public.sc_shift_history(uuid, date, date) from public, anon;
grant execute on function public.sc_shift_history(uuid, date, date) to authenticated;
