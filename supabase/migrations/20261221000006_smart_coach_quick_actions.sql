-- Smart Coach round 2 (Eslam, 2026-12-21: "ابدأ بـ 1 و2 و5"): fewer steps for coaches on the floor.
--
--   1. Check-in card brief: the card now carries member_since so the station can show one line
--      (member since · visits · last focus · alerts) without opening the profile.
--   2. One-tap notes: a branch-wide "today's workout" focus, set once per operating day, pre-fills the quick note on
--      every card (the coach can change it). Notes still go through sc_add_note (unchanged).
--   5. Handover that cannot be missed:
--      * Bug fixed: a shift started without a paired station (station_id null) created a handover nobody was ever
--        asked to receive. Seen in production on 2026-12-21 (handover cf9d4466, still pending). sc_start_shift now
--        treats a pending station-less handover in the branch exactly like a station handover.
--      * The snapshot lists every pending handover of the branch that the caller can receive (not their own).
--      * sc_receive_handover() lets a coach who is already on shift confirm a pending handover with one tap.
--
-- Additive only: one new table, two new functions, three functions replaced with the same signatures. No existing row
-- is changed. Apply on its own (never `supabase db push`). Rollback: supabase/rollback/smart_coach_quick_actions_rollback.sql.

-- ---------------------------------------------------------------------------
-- Today's workout (one row per branch and operating day)
-- ---------------------------------------------------------------------------
create table public.smart_coach_daily_focus (
  branch_id uuid not null references public.branches(id) on delete cascade,
  operating_day date not null,
  training_focus text[] not null check (
    cardinality(training_focus) between 1 and 9
    and training_focus <@ array['basic_techniques','boxing_combos','power_strength','speed_coordination',
                                'footwork','core_training','endurance','mobility','other']::text[]
  ),
  set_by uuid references public.profiles(id) on delete set null,
  set_by_name text not null,
  set_at timestamptz not null default now(),
  primary key (branch_id, operating_day)
);

comment on table public.smart_coach_daily_focus is
  'Smart Coach "today''s workout": the training focus set once per branch and operating day. Pre-fills quick notes; the coach can still change each note. Written only by sc_set_daily_focus().';

alter table public.smart_coach_daily_focus enable row level security;

create policy "smart coach staff read daily focus" on public.smart_coach_daily_focus
  for select using (public.has_permission('smart_coach.view') and public.is_branch_staff(branch_id));

revoke insert, update, delete, truncate on public.smart_coach_daily_focus from anon, authenticated;

create or replace function public.sc_set_daily_focus(p_training_focus text[], p_branch_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch uuid := public.sc_resolve_branch(p_branch_id);
  v_day date;
  v_focus text[];
  v_before jsonb;
  v_row public.smart_coach_daily_focus%rowtype;
begin
  perform public.sc_assert('smart_coach.notes.write', v_branch);
  v_day := public.sc_operating_day(v_branch, now());
  select array_agg(distinct f order by f) into v_focus from unnest(coalesce(p_training_focus, '{}'::text[])) f;

  select to_jsonb(d) into v_before from public.smart_coach_daily_focus d
  where d.branch_id = v_branch and d.operating_day = v_day;

  if v_focus is null then
    delete from public.smart_coach_daily_focus d where d.branch_id = v_branch and d.operating_day = v_day;
    perform public.log_audit_event('smart_coach_daily_focus_clear', 'smart_coach_daily_focus', v_branch,
                                   v_before, null, jsonb_build_object('operating_day', v_day));
    return null;
  end if;

  insert into public.smart_coach_daily_focus as d (branch_id, operating_day, training_focus, set_by, set_by_name)
  values (v_branch, v_day, v_focus, auth.uid(), public.sc_caller_name())
  on conflict (branch_id, operating_day) do update
    set training_focus = excluded.training_focus, set_by = excluded.set_by,
        set_by_name = excluded.set_by_name, set_at = now()
  returning * into v_row;

  perform public.log_audit_event('smart_coach_daily_focus_set', 'smart_coach_daily_focus', v_branch,
                                 v_before, to_jsonb(v_row), jsonb_build_object('operating_day', v_day));
  return jsonb_build_object('operating_day', v_row.operating_day, 'training_focus', to_jsonb(v_row.training_focus),
                            'set_by_name', v_row.set_by_name, 'set_at', v_row.set_at);
end;
$$;

revoke execute on function public.sc_set_daily_focus(text[], uuid) from public, anon;
grant execute on function public.sc_set_daily_focus(text[], uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- 1. Check-in card: + member_since
-- ---------------------------------------------------------------------------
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
    'member_since', coalesce((select min(ms.start_date) from public.memberships ms where ms.member_id = c.member_id),
                             m.created_at::date),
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

-- ---------------------------------------------------------------------------
-- 5. Which pending handover a coach starting a shift must confirm
-- ---------------------------------------------------------------------------
-- With a station: the newest pending handover of that station. Without one: the newest pending handover of the
-- branch that was also made without a station. A coach is never asked to receive their own handover (ending and
-- restarting leaves it for the next coach). Stable helper so the snapshot and sc_start_shift agree.
create or replace function public.sc_pending_handover_for(p_branch_id uuid, p_station_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select h.id from public.coach_station_handovers h
  where h.branch_id = p_branch_id and h.status = 'pending'
    and ((p_station_id is not null and h.station_id = p_station_id)
         or (p_station_id is null and h.station_id is null))
    and h.outgoing_coach_id is distinct from auth.uid()
  order by h.handed_over_at desc
  limit 1;
$$;

revoke execute on function public.sc_pending_handover_for(uuid, uuid) from public, anon, authenticated;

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
  end if;

  -- The handover waiting for this start (station or station-less). It must be confirmed, as before.
  select * into v_pending from public.coach_station_handovers h
  where h.id = public.sc_pending_handover_for(v_branch, v_station.id)
  for update;
  if v_pending.id is not null and v_pending.id is distinct from p_receive_handover_id then
    raise exception 'HANDOVER_PENDING: confirm the handover from % first', v_pending.outgoing_coach_name
      using errcode = '22023';
  end if;
  -- A coach may also confirm any other pending handover of the branch while starting.
  if v_pending.id is null and p_receive_handover_id is not null then
    select * into v_pending from public.coach_station_handovers h
    where h.id = p_receive_handover_id and h.branch_id = v_branch and h.status = 'pending'
    for update;
    if v_pending.id is null then
      raise exception 'HANDOVER_NOT_PENDING' using errcode = '22023';
    end if;
    if v_pending.outgoing_coach_id = auth.uid() then
      raise exception 'OWN_HANDOVER: another coach receives your handover' using errcode = '22023';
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

-- One tap for a coach who is already on shift (or started before this fix).
create or replace function public.sc_receive_handover(p_handover_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.coach_station_handovers%rowtype;
  v_after public.coach_station_handovers%rowtype;
  v_shift public.coach_station_shifts%rowtype;
begin
  select * into v_before from public.coach_station_handovers h where h.id = p_handover_id for update;
  if v_before.id is null then raise exception 'HANDOVER_NOT_FOUND' using errcode = 'P0002'; end if;
  perform public.sc_assert('smart_coach.view', v_before.branch_id);
  if v_before.status <> 'pending' then raise exception 'HANDOVER_NOT_PENDING' using errcode = '22023'; end if;

  select * into v_shift from public.coach_station_shifts s
  where s.coach_id = auth.uid() and s.status = 'active' and s.branch_id = v_before.branch_id;
  if v_shift.id is null then
    raise exception 'NOT_ON_SHIFT: start your shift to receive the handover' using errcode = '22023';
  end if;
  if v_before.outgoing_coach_id = auth.uid() then
    raise exception 'OWN_HANDOVER: another coach receives your handover' using errcode = '22023';
  end if;

  update public.coach_station_handovers h
     set status = 'received', received_at = now(), incoming_shift_id = v_shift.id,
         incoming_coach_id = auth.uid(), incoming_coach_name = v_shift.coach_name
   where h.id = p_handover_id
  returning * into v_after;

  perform public.log_audit_event('device_handover_receive', 'coach_station_handover', p_handover_id,
                                 to_jsonb(v_before), to_jsonb(v_after),
                                 jsonb_build_object('incoming_shift_id', v_shift.id, 'station_id', v_before.station_id));
  return public.sc_handover_json(v_after);
end;
$$;

revoke execute on function public.sc_receive_handover(uuid) from public, anon;
grant execute on function public.sc_receive_handover(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Snapshot: + daily_focus, + pending_handovers, station.pending_handover via the shared rule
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
                             where h.id = public.sc_pending_handover_for(v_branch, st.id)))
      from public.coach_stations st where st.id = p_station_id and st.branch_id = v_branch) end,
    'pending_handovers', coalesce((
      select jsonb_agg(public.sc_handover_json(h) order by h.handed_over_at desc)
      from public.coach_station_handovers h
      where h.branch_id = v_branch and h.status = 'pending'
        and h.outgoing_coach_id is distinct from auth.uid()), '[]'::jsonb),
    'start_handover', (select public.sc_handover_json(h) from public.coach_station_handovers h
                       where h.id = public.sc_pending_handover_for(v_branch, (
                         select st.id from public.coach_stations st
                         where st.id = p_station_id and st.branch_id = v_branch))),
    'daily_focus', (select jsonb_build_object('training_focus', to_jsonb(d.training_focus), 'set_by_name', d.set_by_name,
                                              'set_at', d.set_at)
                    from public.smart_coach_daily_focus d where d.branch_id = v_branch and d.operating_day = v_day),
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
