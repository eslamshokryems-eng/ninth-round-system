-- Rollback for 20261221000006_smart_coach_quick_actions.sql. Restores the three replaced functions to their 000004
-- versions and drops what 000006 added. Today's-workout rows go with their table (they only pre-fill notes); notes,
-- shifts and handovers stay.
begin;
drop function if exists public.sc_receive_handover(uuid);
drop function if exists public.sc_set_daily_focus(text[], uuid);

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

drop function if exists public.sc_pending_handover_for(uuid, uuid);
drop table if exists public.smart_coach_daily_focus;
do $$ begin
  if to_regclass('supabase_migrations.schema_migrations') is not null then
    delete from supabase_migrations.schema_migrations where version = '20261221000006';
  end if;
end $$;
commit;
