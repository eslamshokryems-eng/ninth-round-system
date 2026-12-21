-- Smart Coach round 2 (migration 20261221000006): card brief, today's workout, handover that cannot be missed.
-- Runs after 20_tests.sql on the same database. Same cast as 10_seed.sql.
\set ON_ERROR_STOP off
\pset pager off

-- Clean slate for shifts: end whatever 20_tests left open (local harness only).
update public.coach_station_shifts set status = 'ended', ended_at = now() where status = 'active';
update public.coach_station_handovers set status = 'closed_by_manager' where status = 'pending';
create table if not exists public._sc_ctx (k text primary key, v text);
grant select, insert, update on public._sc_ctx to authenticated;
delete from public._sc_ctx where k like 'r2_%';

-- ===================== 5. Station-less handover (the production bug) =====================
begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$ declare v jsonb; begin
  v := public.sc_start_shift(null, null, null);
  v := public.sc_end_shift((v->>'id')::uuid, 'Hoda needs a knee check');
  insert into public._sc_ctx values ('r2_h1', v->'handover'->>'id');
  if v->'handover'->>'station_id' is null and v->'handover'->>'status' = 'pending'
  then raise notice 'PASS shift without a station ends with a pending station-less handover';
  else raise notice 'FAIL station-less handover %', v->'handover'; end if;
end $$;
-- The coach who handed over is not asked to receive their own handover when they start again.
do $$ declare v jsonb; begin
  v := public.sc_station_snapshot(null, null, 5);
  if v->'start_handover' = 'null'::jsonb and jsonb_array_length(v->'pending_handovers') = 0
  then raise notice 'PASS own handover is not offered to its author';
  else raise notice 'FAIL own handover offered: %', v->'start_handover'; end if;
end $$;
do $$ begin
  perform public.sc_start_shift(null, null, (select c.v::uuid from public._sc_ctx c where k = 'r2_h1'));
  raise notice 'FAIL coach received their own handover';
exception when others then
  if sqlerrm like 'OWN_HANDOVER%' then raise notice 'PASS coach cannot receive their own handover';
  else raise notice 'FAIL own receive: %', sqlerrm; end if;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$ declare v jsonb; begin
  v := public.sc_station_snapshot(null, null, 5);
  if v->'start_handover'->>'id' = (select c.v from public._sc_ctx c where k = 'r2_h1')
     and v->'pending_handovers'->0->>'id' = (select c.v from public._sc_ctx c where k = 'r2_h1')
  then raise notice 'PASS next coach sees the station-less handover when not on shift';
  else raise notice 'FAIL start_handover missing: %', v->'start_handover'; end if;
end $$;
do $$ begin
  perform public.sc_start_shift(null, null, null);
  raise notice 'FAIL next coach started a shift without confirming the handover (the production bug)';
exception when others then
  if sqlerrm like 'HANDOVER_PENDING%' then raise notice 'PASS starting without a station now asks to confirm the pending handover';
  else raise notice 'FAIL start: %', sqlerrm; end if;
end $$;
do $$ declare v jsonb; h record; begin
  v := public.sc_start_shift(null, null, (select c.v::uuid from public._sc_ctx c where k = 'r2_h1'));
  insert into public._sc_ctx values ('r2_coach2_shift', v->>'id');
  select * into h from public.coach_station_handovers where id = (select c.v::uuid from public._sc_ctx c where k = 'r2_h1');
  if h.status = 'received' and h.incoming_coach_id = '10000000-0000-4000-8000-000000000003' and h.incoming_shift_id = (v->>'id')::uuid
  then raise notice 'PASS one tap "received" links the incoming coach and shift';
  else raise notice 'FAIL receive % %', h.status, h.incoming_coach_id; end if;
end $$;
commit;

-- A coach who is already on shift receives a handover made after they started.
begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
do $$ declare v jsonb; begin
  v := public.sc_start_shift(null, null, null);
  v := public.sc_end_shift((v->>'id')::uuid, null);
  insert into public._sc_ctx values ('r2_h2', v->'handover'->>'id');
end $$;
do $$ begin
  perform public.sc_receive_handover((select c.v::uuid from public._sc_ctx c where k = 'r2_h2'));
  raise notice 'FAIL receive without being on shift';
exception when others then
  if sqlerrm like 'NOT_ON_SHIFT%' then raise notice 'PASS receiving needs an active shift';
  else raise notice 'FAIL not on shift: %', sqlerrm; end if;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$ declare v jsonb; begin
  v := public.sc_receive_handover((select c.v::uuid from public._sc_ctx c where k = 'r2_h2'));
  if v->>'status' = 'received' and v->>'incoming_coach_name' is not null
  then raise notice 'PASS coach already on shift confirms a later handover with one tap';
  else raise notice 'FAIL receive on shift %', v; end if;
end $$;
do $$ begin
  perform public.sc_receive_handover((select c.v::uuid from public._sc_ctx c where k = 'r2_h2'));
  raise notice 'FAIL handover received twice';
exception when others then
  if sqlerrm like 'HANDOVER_NOT_PENDING%' then raise notice 'PASS a handover cannot be received twice';
  else raise notice 'FAIL twice: %', sqlerrm; end if;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
do $$ begin
  perform public.sc_receive_handover((select c.v::uuid from public._sc_ctx c where k = 'r2_h1'));
  raise notice 'FAIL other branch received a handover';
exception when others then
  if sqlerrm like 'NOT_AUTHORIZED%' then raise notice 'PASS another branch cannot receive the handover';
  else raise notice 'FAIL cross-branch receive: %', sqlerrm; end if;
end $$;
commit;

do $$ begin
  if (select count(*) from public.admin_audit_log where action = 'device_handover_receive'
        and target_id in ((select c.v::uuid from public._sc_ctx c where k = 'r2_h1'), (select c.v::uuid from public._sc_ctx c where k = 'r2_h2'))) = 2
  then raise notice 'PASS both receives are in the audit log';
  else raise notice 'FAIL receive audit rows missing'; end if;
end $$;

-- ===================== 2. Today's workout =====================
begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$ declare v jsonb; begin
  v := public.sc_set_daily_focus(array['footwork', 'core_training', 'footwork']);
  v := public.sc_station_snapshot(null, null, 5);
  if v->'daily_focus'->'training_focus' = '["core_training", "footwork"]'::jsonb and v->'daily_focus'->>'set_by_name' is not null
  then raise notice 'PASS coach sets today''s workout once; it is in the snapshot (deduplicated)';
  else raise notice 'FAIL daily focus %', v->'daily_focus'; end if;
end $$;
do $$ begin
  perform public.sc_set_daily_focus(array['juggling']);
  raise notice 'FAIL unknown focus accepted';
exception when check_violation then raise notice 'PASS unknown focus key is refused';
end $$;
do $$ declare v jsonb; begin
  perform public.sc_set_daily_focus(array[]::text[]);
  v := public.sc_station_snapshot(null, null, 5);
  if v->'daily_focus' = 'null'::jsonb then raise notice 'PASS clearing today''s workout removes it';
  else raise notice 'FAIL clear %', v->'daily_focus'; end if;
  perform public.sc_set_daily_focus(array['boxing_combos']);
end $$;
do $$ begin
  insert into public.smart_coach_daily_focus (branch_id, operating_day, training_focus, set_by_name)
  values ('a0000000-0000-4000-8000-00000000000a', current_date + 1, array['other'], 'x');
  raise notice 'FAIL direct insert into daily focus';
exception when insufficient_privilege then raise notice 'PASS daily focus is only written through the function';
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
do $$ begin
  perform public.sc_set_daily_focus(array['footwork']);
  raise notice 'FAIL sales set today''s workout';
exception when others then
  if sqlerrm like 'NOT_AUTHORIZED%' then raise notice 'PASS sales cannot set today''s workout';
  else raise notice 'FAIL sales daily focus: %', sqlerrm; end if;
end $$;
commit;

do $$ begin
  if (select count(*) from public.admin_audit_log where action in ('smart_coach_daily_focus_set', 'smart_coach_daily_focus_clear')) >= 3
  then raise notice 'PASS today''s workout changes are audited';
  else raise notice 'FAIL daily focus audit'; end if;
end $$;

-- ===================== 1. Card brief =====================
begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$ declare v jsonb; c jsonb; begin
  v := public.sc_station_snapshot(null, null, 40);
  select x into c from jsonb_array_elements(v->'recent_check_ins') x where x->>'member_id' = '20000000-0000-4000-8000-000000000004' limit 1;
  if c ? 'member_since' and (c->>'member_since') is not null and (c->'visits'->>'total_visits')::int >= 1
     and not (c::text ilike '%phone%' or c::text ilike '%national%' or c::text ilike '%price%')
  then raise notice 'PASS card carries member since, visits and no phone, ID or price';
  else raise notice 'FAIL card brief %', c; end if;
end $$;
-- One-tap note from the card: the existing sc_add_note with the day's focus.
do $$ declare v jsonb; f text[]; begin
  select training_focus into f from public.smart_coach_daily_focus where branch_id = 'a0000000-0000-4000-8000-00000000000a';
  v := public.sc_add_note('20000000-0000-4000-8000-000000000004', f, null, false, gen_random_uuid(), null);
  if v->'note'->'training_focus' = '["boxing_combos"]'::jsonb and v->>'duplicate' = 'false'
  then raise notice 'PASS one-tap note saves with today''s workout and no text';
  else raise notice 'FAIL quick note %', v; end if;
  v := public.sc_station_snapshot(null, null, 40);
  if exists (select 1 from jsonb_array_elements(v->'recent_check_ins') x
             where x->>'member_id' = '20000000-0000-4000-8000-000000000004' and (x->>'has_note_today')::boolean)
  then raise notice 'PASS card shows the note was added';
  else raise notice 'FAIL has_note_today not set'; end if;
end $$;
commit;

-- Coaches still read no member rows after this migration.
begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from public.members) = 0 and (select count(*) from public.memberships) = 0
  then raise notice 'PASS coach still cannot read members or memberships';
  else raise notice 'FAIL coach visibility regressed'; end if;
end $$;
commit;

-- No HR attendance from any of this.
do $$ begin
  if (select count(*) from public.attendance_records) = 0 then raise notice 'PASS round 2 creates no attendance records';
  else raise notice 'FAIL attendance rows exist'; end if;
end $$;
