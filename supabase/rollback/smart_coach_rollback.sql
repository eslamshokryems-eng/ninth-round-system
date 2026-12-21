-- Rollback for Smart Coach (20261221000001 .. 20261221000005). One transaction, sections in reverse order.
--
-- SAFETY: refuses to run once coaches have written training data (notes, alerts, shifts, handovers, stations), because
-- dropping those tables loses member history. With data present, fix forward instead, or hide the module in the app
-- (remove the smart_coach.* permissions from roles) and keep the tables.
--
-- Check-ins are never deleted. Section 1 drops the two new columns (source, operating_day): which check-ins were
-- recorded by a coach stays visible in admin_audit_log ('check_in' rows keep the full row as written).
--
-- Section 2 restores the coach read policies exactly as they were. It does NOT give anon access to the revenue view
-- again (that exposure was a defect, not a behaviour to restore); it only switches the view back to definer rights.
--
-- Restores production's definitions and grants as read on 2026-12-21 (check_ins: anon and authenticated had every
-- table privilege; check_in_member was SECURITY INVOKER with the default EXECUTE grant).
begin;

do $$ begin
  if exists (select 1 from public.member_training_notes) or exists (select 1 from public.member_training_alerts)
     or exists (select 1 from public.coach_station_shifts) or exists (select 1 from public.coach_stations) then
    raise exception 'Rollback refused: Smart Coach data exists (notes %, alerts %, shifts %, stations %). Fix forward instead.',
      (select count(*) from public.member_training_notes), (select count(*) from public.member_training_alerts),
      (select count(*) from public.coach_station_shifts), (select count(*) from public.coach_stations);
  end if;
end $$;

-- 5. Realtime ---------------------------------------------------------------------------------------------------------
do $$ begin
  if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'check_ins') then
    alter publication supabase_realtime drop table public.check_ins;
  end if;
end $$;

-- 4. Shifts and stations ----------------------------------------------------------------------------------------------
drop function if exists public.sc_shift_history(uuid, date, date);
drop function if exists public.sc_close_day(uuid, date, text);
drop function if exists public.sc_manager_overview(uuid, date);
drop function if exists public.sc_day_stats(uuid, date);
drop function if exists public.sc_close_handover(uuid, text);
drop function if exists public.sc_force_end_shift(uuid, text);
drop function if exists public.sc_end_shift(uuid, text);
drop function if exists public.sc_finish_shift(uuid, text, text, text);
drop function if exists public.sc_start_shift(uuid, text, uuid);
drop function if exists public.sc_shift_summary(uuid);
drop function if exists public.sc_shift_open_items(uuid);
drop function if exists public.sc_list_stations(uuid);
drop function if exists public.sc_station_heartbeat(uuid, text);
drop function if exists public.sc_set_station_status(uuid, text);
drop function if exists public.sc_reset_station_token(uuid);
drop function if exists public.sc_register_station(text, uuid);
drop function if exists public.sc_station_snapshot(uuid, uuid, integer);
drop function if exists public.sc_day_check_in_ids(uuid, date);
drop function if exists public.sc_get_check_in_card(uuid);
drop function if exists public.sc_check_in_card(uuid);
drop function if exists public.sc_open_follow_ups(uuid, integer);
drop function if exists public.sc_handover_json(public.coach_station_handovers);
drop function if exists public.sc_shift_json(public.coach_station_shifts);
drop function if exists public.sc_new_token();
drop function if exists public.sc_token_hash(text);
drop table if exists public.smart_coach_day_closures;
drop table if exists public.coach_station_handovers;
drop table if exists public.coach_station_shifts;
drop table if exists public.coach_stations;

-- 3. Core -------------------------------------------------------------------------------------------------------------
drop function if exists public.sc_clear_follow_up(uuid);
drop function if exists public.sc_correct_note(uuid, text[], text, boolean, text);
drop function if exists public.sc_add_note(uuid, text[], text, boolean, uuid, uuid);
drop function if exists public.sc_resolve_alert(uuid, text);
drop function if exists public.sc_update_alert(uuid, text, text, text, text, date);
drop function if exists public.sc_report_alert(uuid, text, text, text, text, date);
drop function if exists public.sc_search_members(text, uuid, integer);
drop function if exists public.sc_member_notes(uuid, timestamptz, integer);
drop function if exists public.sc_member_profile(uuid, integer);
drop function if exists public.sc_alert_json(public.member_training_alerts);
drop function if exists public.sc_note_json(public.member_training_notes);
drop function if exists public.sc_member_visit_stats(uuid);
drop table if exists public.member_training_notes;
drop table if exists public.member_training_alerts;
drop function if exists public.sc_caller_name();
drop function if exists public.sc_resolve_branch(uuid);
drop function if exists public.sc_assert(text, uuid);
delete from public.user_permission_overrides where permission_key like 'smart\_coach.%';
delete from public.role_permissions where permission_key like 'smart\_coach.%';
delete from public.permissions where key like 'smart\_coach.%';

-- 2. Coach data visibility ---------------------------------------------------------------------------------------------
alter view public.reception_dashboard_stats set (security_invoker = false);
drop policy if exists "branch staff (not coach) read members" on public.members;
create policy "branch staff read members" on public.members for select using (public.is_branch_staff(branch_id));
drop policy if exists "branch staff (not coach) read memberships" on public.memberships;
create policy "branch staff read memberships" on public.memberships for select using (public.is_branch_staff(branch_id));
drop policy if exists "branch staff (not coach) read alerts" on public.membership_alerts;
create policy "branch staff read alerts" on public.membership_alerts for select using (
  exists (select 1 from public.memberships ms where ms.id = membership_alerts.membership_id and public.is_branch_staff(ms.branch_id)));
insert into public.role_permissions (role, permission_key) values ('coach', 'members.view'), ('coach', 'memberships.view')
on conflict do nothing;

-- 1. Check-in rules ---------------------------------------------------------------------------------------------------
delete from public.role_permissions where role = 'coach' and permission_key = 'checkins.create';
drop function if exists public.check_in_member(uuid);
create function public.check_in_member(p_member_id uuid)
returns table(check_in_id uuid, checked_in_at timestamptz)
language plpgsql
as $function$
declare
  v_branch_id uuid;
  v_has_active_membership boolean;
  v_check_in_id uuid;
  v_checked_in_at timestamptz;
begin
  select branch_id into v_branch_id from members where id = p_member_id;
  if v_branch_id is null then
    raise exception 'Unknown member: %', p_member_id;
  end if;

  select exists(
    select 1 from memberships
    where member_id = p_member_id and status = 'active' and end_date >= current_date
  ) into v_has_active_membership;

  if not v_has_active_membership then
    raise exception 'NO_ACTIVE_MEMBERSHIP: member % has no active membership', p_member_id;
  end if;

  insert into check_ins (member_id, branch_id, checked_in_by)
  values (p_member_id, v_branch_id, auth.uid())
  returning id, check_ins.checked_in_at into v_check_in_id, v_checked_in_at;

  return query select v_check_in_id, v_checked_in_at;
end;
$function$;
grant execute on function public.check_in_member(uuid) to anon, authenticated, service_role;

create policy "reception/branch_manager insert check-ins" on public.check_ins for insert
  with check (public.is_branch_staff(branch_id) and public.auth_role() = any (array['reception', 'branch_manager', 'super_admin']));
grant insert, update, delete, truncate on public.check_ins to anon, authenticated;

drop index if exists public.idx_check_ins_branch_checked_in_at;
drop index if exists public.check_ins_one_per_member_per_operating_day;
alter table public.check_ins drop column if exists operating_day, drop column if exists source;

drop function if exists public.sc_save_branch_settings(uuid, text, time, integer);
drop function if exists public.sc_operating_day(uuid, timestamptz);
drop table if exists public.smart_coach_branch_settings;

commit;
