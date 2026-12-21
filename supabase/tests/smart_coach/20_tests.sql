-- Smart Coach assertions. Every block runs as a real `authenticated` session for one cast member and prints
-- "PASS <name>" or "FAIL <name> ...". The harness fails on any FAIL or unexpected SQL error.
--
-- Cast (10_seed.sql):
--   reception A 10..01 | coach1 A 10..02 | coach2 A 10..03 | manager A 10..04 | sales A 10..05
--   coach B 10..06 | head coach A (coach + overrides) 10..07 | inactive coach A 10..08
--   members: Ahmed active A 20..01 | Eman expired A 20..02 | Badr active B 20..03 | Hoda active A with history 20..04
\set ON_ERROR_STOP off
\pset pager off

create table if not exists public._sc_ctx (k text primary key, v text);
grant select, insert, update on public._sc_ctx to authenticated;

-- ============================ CHECK-IN RULES ============================
begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
do $$ declare r record; begin
  select * into r from public.check_in_member('20000000-0000-4000-8000-000000000001');
  if r.already_checked_in = false and r.source = 'reception' then raise notice 'PASS reception QR check-in records source=reception';
  else raise notice 'FAIL reception check-in % %', r.already_checked_in, r.source; end if;
  insert into public._sc_ctx values ('ahmed_check_in', r.check_in_id::text);
end $$;
do $$ declare r record; v_first uuid := (select v::uuid from public._sc_ctx where k = 'ahmed_check_in'); begin
  select * into r from public.check_in_member('20000000-0000-4000-8000-000000000001');
  if r.already_checked_in and r.check_in_id = v_first then raise notice 'PASS second scan same day returns the first check-in (no duplicate)';
  else raise notice 'FAIL duplicate scan % %', r.already_checked_in, r.check_in_id; end if;
end $$;
commit;

do $$ begin
  if (select count(*) from public.check_ins where member_id = '20000000-0000-4000-8000-000000000001') = 1
  then raise notice 'PASS exactly one check-in row for the member today';
  else raise notice 'FAIL duplicate rows were written'; end if;
end $$;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$ declare r record; begin
  select * into r from public.check_in_member('20000000-0000-4000-8000-000000000004');
  if r.already_checked_in = false and r.source = 'coach' then raise notice 'PASS coach manual check-in records source=coach';
  else raise notice 'FAIL coach check-in % %', r.already_checked_in, r.source; end if;
end $$;
do $$ begin
  perform public.check_in_member('20000000-0000-4000-8000-000000000002');
  raise notice 'FAIL expired member was checked in';
exception when others then
  if sqlerrm like 'NO_ACTIVE_MEMBERSHIP%' then raise notice 'PASS membership rule unchanged (expired member refused)';
  else raise notice 'FAIL expired member: %', sqlerrm; end if;
end $$;
do $$ begin
  perform public.check_in_member('20000000-0000-4000-8000-000000000003');
  raise notice 'FAIL coach checked in a member of another branch';
exception when others then
  if sqlerrm like 'NOT_AUTHORIZED%' then raise notice 'PASS coach cannot check in another branch''s member';
  else raise notice 'FAIL cross-branch: %', sqlerrm; end if;
end $$;
do $$ begin
  insert into public.check_ins (member_id, branch_id) values ('20000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a');
  raise notice 'FAIL coach inserted a check-in directly';
exception when insufficient_privilege then raise notice 'PASS direct insert into check_ins is refused (coach)';
end $$;
do $$ begin
  update public.check_ins set checked_in_at = now() - interval '1 day';
  raise notice 'FAIL coach updated a check-in';
exception when insufficient_privilege then raise notice 'PASS coach cannot edit check-ins';
end $$;
do $$ begin
  delete from public.check_ins;
  raise notice 'FAIL coach deleted check-ins';
exception when insufficient_privilege then raise notice 'PASS coach cannot delete check-ins';
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
do $$ declare r record; begin
  select * into r from public.check_in_member('20000000-0000-4000-8000-000000000004');
  if r.already_checked_in and r.source = 'coach' then raise notice 'PASS reception scan after coach check-in is not a duplicate';
  else raise notice 'FAIL reception after coach % %', r.already_checked_in, r.source; end if;
end $$;
do $$ begin
  insert into public.check_ins (member_id, branch_id) values ('20000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a');
  raise notice 'FAIL reception inserted a check-in directly';
exception when insufficient_privilege then raise notice 'PASS direct insert into check_ins is refused (reception)';
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000005","role":"authenticated"}', true);
do $$ begin
  perform public.check_in_member('20000000-0000-4000-8000-000000000001');
  raise notice 'FAIL sales employee checked a member in';
exception when others then
  if sqlerrm like 'NOT_AUTHORIZED%' then raise notice 'PASS sales employee still cannot check in';
  else raise notice 'FAIL sales: %', sqlerrm; end if;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000008","role":"authenticated"}', true);
do $$ begin
  perform public.check_in_member('20000000-0000-4000-8000-000000000001');
  raise notice 'FAIL inactive coach checked a member in';
exception when others then
  if sqlerrm like 'NOT_AUTHORIZED%' then raise notice 'PASS deactivated coach cannot check in';
  else raise notice 'FAIL inactive: %', sqlerrm; end if;
end $$;
commit;

do $$ begin
  if (select count(*) from public.admin_audit_log where action = 'check_in'
        and after->>'source' = 'coach' and admin_id = '10000000-0000-4000-8000-000000000002') = 1
     and (select count(*) from public.admin_audit_log where action = 'check_in'
        and after->>'source' = 'reception' and admin_id = '10000000-0000-4000-8000-000000000001') = 1
  then raise notice 'PASS every check-in is in the audit log with operator and source';
  else raise notice 'FAIL audit rows for check-ins'; end if;
end $$;

-- ============================ COACH DATA VISIBILITY ============================
begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from public.members) = 0 and (select count(*) from public.memberships) = 0
     and (select count(*) from public.membership_payments) = 0
  then raise notice 'PASS coach cannot read members, memberships or payments directly';
  else raise notice 'FAIL coach still reads member/membership rows'; end if;
end $$;
do $$ declare v numeric; begin
  select daily_revenue + monthly_revenue into v from public.reception_dashboard_stats;
  if coalesce(v, 0) = 0 then raise notice 'PASS coach sees no revenue in reception_dashboard_stats';
  else raise notice 'FAIL coach sees revenue %', v; end if;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from public.members) = 3 and (select count(*) from public.memberships) = 4
  then raise notice 'PASS reception keeps its member and membership access';
  else raise notice 'FAIL reception access changed: % members % memberships',
         (select count(*) from public.members), (select count(*) from public.memberships); end if;
  perform * from public.reception_dashboard_stats;
  raise notice 'PASS reception still reads the dashboard stats view';
end $$;
commit;

begin; set local role anon;
do $$ begin
  perform * from public.reception_dashboard_stats;
  raise notice 'FAIL anon reads dashboard revenue';
exception when insufficient_privilege then raise notice 'PASS anon can no longer read dashboard revenue';
end $$;
do $$ begin
  perform public.sc_member_profile('20000000-0000-4000-8000-000000000001');
  raise notice 'FAIL anon called a Smart Coach function';
exception when insufficient_privilege then raise notice 'PASS anon cannot call Smart Coach functions';
end $$;
commit;

-- ============================ PROFILE, VISITS, SEARCH ============================
begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$ declare p jsonb := public.sc_member_profile('20000000-0000-4000-8000-000000000001'); begin
  if p::text not like '%01011112222%' and p::text not like '%29001011234567%' and p::text not like '%price%'
     and p::text not like '%phone%' and p::text not like '%national%'
  then raise notice 'PASS training profile carries no phone, national ID or price';
  else raise notice 'FAIL profile leaks sensitive data: %', p; end if;
  if (p->'membership'->>'first_start_date')::date = current_date - 60 and p->'membership'->>'status' = 'active'
  then raise notice 'PASS membership start date is the first membership''s start, status active';
  else raise notice 'FAIL membership block %', p->'membership'; end if;
  if (p->'visits'->>'total_visits')::int = 1 and p->'today_check_in' is not null
  then raise notice 'PASS first visit counted and today''s check-in linked';
  else raise notice 'FAIL visits %', p->'visits'; end if;
end $$;
do $$ declare p jsonb := public.sc_member_profile('20000000-0000-4000-8000-000000000004'); begin
  if (p->'visits'->>'total_visits')::int = 4
     and (p->'visits'->>'first_visit_at')::timestamptz < now() - interval '8 days'
     and (p->'membership'->>'first_start_date')::date = current_date - 10
  then raise notice 'PASS visits count distinct days (old same-day duplicate counted once); first visit differs from membership start';
  else raise notice 'FAIL history visits %', p->'visits'; end if;
end $$;
do $$ declare s jsonb; begin
  s := public.sc_search_members('Ahmed');
  if jsonb_array_length(s) = 1 and s::text not like '%0101111%' then raise notice 'PASS coach finds a member by name, no phone in result';
  else raise notice 'FAIL name search %', s; end if;
  s := public.sc_search_members('M-0004');
  if jsonb_array_length(s) = 1 then raise notice 'PASS coach finds a member by member code';
  else raise notice 'FAIL code search %', s; end if;
  s := public.sc_search_members('01011112');
  if jsonb_array_length(s) = 0 then raise notice 'PASS coach cannot search by phone number';
  else raise notice 'FAIL coach phone search %', s; end if;
  s := public.sc_search_members('Badr');
  if jsonb_array_length(s) = 0 then raise notice 'PASS search is limited to the coach''s branch';
  else raise notice 'FAIL cross-branch search %', s; end if;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
do $$ declare s jsonb := public.sc_search_members('01011112'); begin
  if jsonb_array_length(s) = 1 and s::text not like '%01011112222%' then raise notice 'PASS manager can search by phone, phone not returned';
  else raise notice 'FAIL manager phone search %', s; end if;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000006","role":"authenticated"}', true);
do $$ begin
  perform public.sc_member_profile('20000000-0000-4000-8000-000000000001');
  raise notice 'FAIL branch B coach opened a branch A profile';
exception when others then
  if sqlerrm like 'NOT_AUTHORIZED%' then raise notice 'PASS coaches cannot open another branch''s member profile';
  else raise notice 'FAIL cross-branch profile: %', sqlerrm; end if;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
do $$ begin
  perform public.sc_station_snapshot();
  raise notice 'FAIL reception opened Smart Coach without permission';
exception when others then
  if sqlerrm like 'NOT_AUTHORIZED%' then raise notice 'PASS reception has no Smart Coach access by default';
  else raise notice 'FAIL reception snapshot: %', sqlerrm; end if;
end $$;
commit;

-- ============================ ALERTS ============================
begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$ declare a jsonb; begin
  a := public.sc_report_alert('20000000-0000-4000-8000-000000000001', 'knee', 'Pain on deep squats', 'No jumping lunges', 'member_reported', current_date);
  if a->>'status' = 'active' and a->>'reported_by_name' = 'Karim Coach' and a->>'source' = 'member_reported'
  then raise notice 'PASS coach reports a knee alert (member-reported, attributed)';
  else raise notice 'FAIL report alert %', a; end if;
  insert into public._sc_ctx values ('knee_alert', a->>'id');
  a := public.sc_report_alert('20000000-0000-4000-8000-000000000004', 'back', 'Lower back stiffness', null, 'clinician_diagnosed', null);
  a := public.sc_report_alert('20000000-0000-4000-8000-000000000004', 'shoulder', 'Old shoulder injury', 'Light pads only', null, null);
  raise notice 'PASS back and shoulder alerts reported';
end $$;
do $$ begin
  perform public.sc_report_alert('20000000-0000-4000-8000-000000000001', 'toe', 'x', null, null, null);
  raise notice 'FAIL invalid category accepted';
exception when check_violation then raise notice 'PASS alert category is validated';
end $$;
do $$ begin
  insert into public.member_training_alerts (member_id, branch_id, category, description, reported_by_name)
  values ('20000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'knee', 'x', 'x');
  raise notice 'FAIL direct alert insert';
exception when insufficient_privilege then raise notice 'PASS alerts cannot be written directly';
end $$;
do $$ begin
  delete from public.member_training_alerts;
  raise notice 'FAIL alerts deleted';
exception when insufficient_privilege then raise notice 'PASS alerts cannot be deleted';
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$ declare v_id uuid := (select v::uuid from public._sc_ctx where k = 'knee_alert'); a jsonb; begin
  if (select count(*) from public.member_training_alerts where id = v_id) = 1
  then raise notice 'PASS another coach sees the same alert (shared history)';
  else raise notice 'FAIL coach2 cannot see alert'; end if;
  a := public.sc_update_alert(v_id, 'knee', 'Pain on deep squats and lunges', 'No jumping lunges', 'member_reported', current_date + 7);
  a := public.sc_resolve_alert(v_id, 'Member says pain is gone');
  if a->>'status' = 'resolved' and a->>'resolved_by_name' = 'Nour Coach' then raise notice 'PASS alert updated then resolved';
  else raise notice 'FAIL resolve %', a; end if;
  begin
    a := public.sc_update_alert(v_id, 'knee', 'x', null, null, null);
    raise notice 'FAIL resolved alert edited';
  exception when others then
    if sqlerrm like 'ALERT_RESOLVED%' then raise notice 'PASS resolved alert is read-only history';
    else raise notice 'FAIL edit resolved: %', sqlerrm; end if;
  end;
end $$;
do $$ declare p jsonb := public.sc_member_profile('20000000-0000-4000-8000-000000000001'); begin
  if jsonb_array_length(p->'alerts') = 1 and p->'alerts'->0->>'status' = 'resolved'
  then raise notice 'PASS resolved alert stays in the member''s history';
  else raise notice 'FAIL resolved history %', p->'alerts'; end if;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
do $$ begin
  if (select count(*) from public.member_training_alerts) = 0 and (select count(*) from public.member_training_notes) = 0
  then raise notice 'PASS reception cannot read training alerts or notes (health data)';
  else raise notice 'FAIL reception reads training data'; end if;
end $$;
commit;

do $$ begin
  if (select count(*) from public.admin_audit_log where action in ('training_alert_create','training_alert_update','training_alert_resolve')) = 5
  then raise notice 'PASS alert create, update and resolve are audited';
  else raise notice 'FAIL alert audit count %', (select count(*) from public.admin_audit_log where action like 'training_alert%'); end if;
end $$;

-- ============================ NOTES ============================
begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$ declare r jsonb; begin
  r := public.sc_add_note('20000000-0000-4000-8000-000000000001', array['boxing_combos','basic_techniques','boxing_combos'],
                          'Needs improvement in defensive movement.', true, 'c0000000-0000-4000-8000-000000000001');
  if (r->>'duplicate')::boolean = false and r->'note'->>'coach_name' = 'Karim Coach'
     and r->'note'->>'check_in_id' = (select v from public._sc_ctx where k = 'ahmed_check_in')
     and jsonb_array_length(r->'note'->'training_focus') = 2
  then raise notice 'PASS quick note saved, attributed, linked to today''s check-in, focus de-duplicated';
  else raise notice 'FAIL add note %', r; end if;
  insert into public._sc_ctx values ('note1', r->'note'->>'id');
  r := public.sc_add_note('20000000-0000-4000-8000-000000000001', array['footwork'], 'resent', false, 'c0000000-0000-4000-8000-000000000001');
  if (r->>'duplicate')::boolean and r->'note'->>'id' = (select v from public._sc_ctx where k = 'note1')
  then raise notice 'PASS resubmitting the same request does not create a second note';
  else raise notice 'FAIL idempotency %', r; end if;
end $$;
do $$ begin
  perform public.sc_add_note('20000000-0000-4000-8000-000000000001', array['karate'], null, false, gen_random_uuid());
  raise notice 'FAIL unknown focus accepted';
exception when check_violation then raise notice 'PASS training focus must come from the predefined list';
end $$;
do $$ begin
  perform public.sc_add_note('20000000-0000-4000-8000-000000000001', array[]::text[], null, false, gen_random_uuid());
  raise notice 'FAIL empty focus accepted';
exception when others then
  if sqlerrm like 'TRAINING_FOCUS_REQUIRED%' then raise notice 'PASS at least one training focus is required';
  else raise notice 'FAIL empty focus: %', sqlerrm; end if;
end $$;
commit;

do $$ begin
  if (select count(*) from public.member_training_notes) = 1 then raise notice 'PASS exactly one note row';
  else raise notice 'FAIL note rows %', (select count(*) from public.member_training_notes); end if;
end $$;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$ declare v_id uuid := (select v::uuid from public._sc_ctx where k = 'note1'); p jsonb; begin
  p := public.sc_member_profile('20000000-0000-4000-8000-000000000001');
  if jsonb_array_length(p->'notes') = 1 and p->'notes'->0->>'coach_name' = 'Karim Coach'
     and (p->'visits'->>'visits_with_notes')::int = 1 and p->'visits'->'latest_focus' is not null
  then raise notice 'PASS the next coach sees the previous coach''s note, focus and counts';
  else raise notice 'FAIL coach2 profile %', p; end if;
  begin
    perform public.sc_correct_note(v_id, array['footwork'], 'changed', false, null);
    raise notice 'FAIL another coach corrected the note';
  exception when others then
    if sqlerrm like 'NOT_AUTHORIZED%' then raise notice 'PASS a coach cannot change another coach''s note';
    else raise notice 'FAIL coach2 correct: %', sqlerrm; end if;
  end;
  begin
    update public.member_training_notes set notes = 'hack';
    raise notice 'FAIL direct note update';
  exception when insufficient_privilege then raise notice 'PASS notes cannot be edited directly';
  end;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$ declare v_id uuid := (select v::uuid from public._sc_ctx where k = 'note1'); n jsonb; begin
  n := public.sc_correct_note(v_id, array['boxing_combos','footwork'], 'Needs work on defence and footwork.', true, 'typo');
  if (n->>'correction_count')::int = 1 then raise notice 'PASS author corrects own note within 24 hours';
  else raise notice 'FAIL own correction %', n; end if;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
do $$ declare v_id uuid := (select v::uuid from public._sc_ctx where k = 'note1'); n jsonb; begin
  n := public.sc_correct_note(v_id, array['boxing_combos','footwork'], 'Needs work on defence and footwork (HC).', true, 'clarified');
  if (n->>'correction_count')::int = 2 then raise notice 'PASS Head Coach (coach + override) corrects any note';
  else raise notice 'FAIL head coach correction %', n; end if;
end $$;
commit;

do $$ begin
  if (select count(*) from public.admin_audit_log where action = 'training_note_correct' and before is not null and after is not null) = 2
     and (select count(*) from public.admin_audit_log where action = 'training_note_create') = 1
  then raise notice 'PASS note creation and corrections are audited with before/after';
  else raise notice 'FAIL note audit'; end if;
end $$;

-- ============================ STATIONS, SHIFTS, HANDOVER ============================
begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$ begin
  perform public.sc_register_station('Floor tablet');
  raise notice 'FAIL coach registered a station';
exception when others then
  if sqlerrm like 'NOT_AUTHORIZED%' then raise notice 'PASS only managers register stations';
  else raise notice 'FAIL coach register: %', sqlerrm; end if;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
do $$ declare r jsonb; r2 jsonb; begin
  r := public.sc_register_station('Floor monitor');
  r2 := public.sc_register_station('Floor tablet');
  insert into public._sc_ctx values ('station', r->>'station_id'), ('token', r->>'token'),
                                    ('station2', r2->>'station_id'), ('token2', r2->>'token');
  if r->>'device_code' like 'ST-%' and length(r->>'token') >= 32 then raise notice 'PASS manager registers two stations in one branch';
  else raise notice 'FAIL register %', r; end if;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$ declare st uuid := (select v::uuid from public._sc_ctx where k = 'station'); tk text := (select v from public._sc_ctx where k = 'token'); h jsonb; s jsonb; begin
  h := public.sc_station_heartbeat(st, 'wrong');
  if (h->>'ok')::boolean = false then raise notice 'PASS a device without the station token is not accepted'; else raise notice 'FAIL heartbeat wrong token'; end if;
  h := public.sc_station_heartbeat(st, tk);
  if (h->>'ok')::boolean then raise notice 'PASS paired station heartbeat updates last activity'; else raise notice 'FAIL heartbeat %', h; end if;
  s := public.sc_start_shift(st, tk, null);
  if s->>'status' = 'active' and s->>'coach_name' = 'Karim Coach' then raise notice 'PASS coach starts a shift on the station';
  else raise notice 'FAIL start shift %', s; end if;
  insert into public._sc_ctx values ('shift1', s->>'id');
  begin
    perform public.sc_start_shift(null, null, null);
    raise notice 'FAIL second active shift for the same coach';
  exception when others then
    if sqlerrm like 'ALREADY_ON_SHIFT%' then raise notice 'PASS one active shift per coach'; else raise notice 'FAIL already on shift: %', sqlerrm; end if;
  end;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$ declare st uuid := (select v::uuid from public._sc_ctx where k = 'station'); tk text := (select v from public._sc_ctx where k = 'token'); begin
  perform public.sc_start_shift(st, tk, null);
  raise notice 'FAIL two coaches on one station';
exception when others then
  if sqlerrm like 'STATION_BUSY%' then raise notice 'PASS one active shift per station';
  else raise notice 'FAIL station busy: %', sqlerrm; end if;
end $$;
do $$ begin
  perform public.sc_end_shift((select v::uuid from public._sc_ctx where k = 'shift1'), 'x');
  raise notice 'FAIL coach ended another coach''s shift';
exception when others then
  if sqlerrm like 'NOT_AUTHORIZED%' then raise notice 'PASS a coach cannot end another coach''s shift';
  else raise notice 'FAIL end other: %', sqlerrm; end if;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$ declare st uuid := (select v::uuid from public._sc_ctx where k = 'station'); sum jsonb; r jsonb; snap jsonb; begin
  snap := public.sc_station_snapshot(null, st, 40);
  if (snap->>'checked_in_today')::int = 2 and jsonb_array_length(snap->'recent_check_ins') = 2
     and snap->'station'->'active_shift'->>'coach_name' = 'Karim Coach'
     and jsonb_array_length(snap->'follow_ups') >= 1 and snap->'my_shift' is not null
  then raise notice 'PASS station snapshot: today''s check-ins, follow-ups, current coach and station shift';
  else raise notice 'FAIL snapshot %', snap; end if;
  if exists (select 1 from jsonb_array_elements(snap->'recent_check_ins') c
             where c->>'member_name' = 'Hoda History' and jsonb_array_length(c->'active_alerts') = 2 and c->>'source' = 'coach')
  then raise notice 'PASS check-in card shows active back/shoulder alerts and the coach source';
  else raise notice 'FAIL card alerts %', snap->'recent_check_ins'; end if;
  sum := public.sc_shift_summary((select v::uuid from public._sc_ctx where k = 'shift1'));
  if sum ? 'open_items' then raise notice 'PASS end-of-shift summary lists open items'; else raise notice 'FAIL summary %', sum; end if;
  r := public.sc_end_shift((select v::uuid from public._sc_ctx where k = 'shift1'), 'Hoda: watch the shoulder.');
  if r->'shift'->>'status' = 'ended' and r->'handover'->>'status' = 'pending'
     and r->'handover'->>'handover_notes' = 'Hoda: watch the shoulder.'
  then raise notice 'PASS ending the shift opens a handover with the summary';
  else raise notice 'FAIL end shift %', r; end if;
  insert into public._sc_ctx values ('handover1', r->'handover'->>'id');
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}', true);
do $$ declare st uuid := (select v::uuid from public._sc_ctx where k = 'station'); tk text := (select v from public._sc_ctx where k = 'token');
             ho uuid := (select v::uuid from public._sc_ctx where k = 'handover1'); s jsonb; snap jsonb; begin
  snap := public.sc_station_snapshot(null, st, 40);
  if snap->'station'->'pending_handover'->>'outgoing_coach_name' = 'Karim Coach'
  then raise notice 'PASS incoming coach sees the pending handover from the previous shift';
  else raise notice 'FAIL pending handover %', snap->'station'; end if;
  begin
    perform public.sc_start_shift(st, tk, null);
    raise notice 'FAIL shift started without confirming handover';
  exception when others then
    if sqlerrm like 'HANDOVER_PENDING%' then raise notice 'PASS incoming coach must confirm the handover';
    else raise notice 'FAIL handover pending: %', sqlerrm; end if;
  end;
  s := public.sc_start_shift(st, tk, ho);
  insert into public._sc_ctx values ('shift2', s->>'id');
  if (select status = 'received' and incoming_coach_name = 'Nour Coach' from public.coach_station_handovers where id = ho)
  then raise notice 'PASS incoming coach confirms receipt and starts their shift';
  else raise notice 'FAIL receive handover'; end if;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$ begin
  perform public.sc_manager_overview();
  raise notice 'FAIL coach opened the management overview';
exception when others then
  if sqlerrm like 'NOT_AUTHORIZED%' then raise notice 'PASS plain coaches cannot open the management overview';
  else raise notice 'FAIL coach overview: %', sqlerrm; end if;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000007","role":"authenticated"}', true);
do $$ declare o jsonb; r jsonb; h jsonb; begin
  o := public.sc_manager_overview();
  if (o->'stats'->>'check_ins')::int = 2 and (o->'stats'->>'coach_check_ins')::int = 1
     and jsonb_array_length(o->'active_shifts') = 1 and jsonb_array_length(o->'stations') = 2
     and jsonb_array_length(o->'handovers') = 1
  then raise notice 'PASS Head Coach sees shifts, handovers, stations and the day''s activity';
  else raise notice 'FAIL overview %', o; end if;
  r := public.sc_force_end_shift((select v::uuid from public._sc_ctx where k = 'shift2'), 'Coach left early (emergency)');
  if r->'shift'->>'status' = 'force_ended' then raise notice 'PASS Head Coach force-ends a shift (emergency handover)';
  else raise notice 'FAIL force end %', r; end if;
  h := public.sc_close_handover((r->'handover'->>'id')::uuid, 'Covered by manager');
  if h->>'status' = 'closed_by_manager' then raise notice 'PASS manager closes an exceptional handover';
  else raise notice 'FAIL close handover %', h; end if;
  h := public.sc_shift_history();
  if jsonb_array_length(h) = 2 then raise notice 'PASS shift history lists both shifts with their handovers';
  else raise notice 'FAIL history %', h; end if;
end $$;
commit;

do $$ begin
  if (select count(*) from public.attendance_records) = 0
  then raise notice 'PASS Smart Coach shifts never create HR attendance records';
  else raise notice 'FAIL attendance rows were created'; end if;
  if (select count(*) from public.admin_audit_log where action in ('coach_shift_start','coach_shift_end','coach_shift_force_end',
                                                                    'device_handover','device_handover_receive','device_handover_close')) = 8
  then raise notice 'PASS shift start/end, force-end and handovers are audited';
  else raise notice 'FAIL shift audit count %', (select count(*) from public.admin_audit_log where action like 'coach_shift%' or action like 'device_handover%'); end if;
end $$;

-- ============================ SETTINGS AND DAY CLOSE ============================
begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
do $$ begin
  perform public.sc_save_branch_settings('a0000000-0000-4000-8000-00000000000a', 'Africa/Cairo', '04:00', 5);
  raise notice 'FAIL coach changed settings';
exception when others then
  if sqlerrm like 'NOT_AUTHORIZED%' then raise notice 'PASS coaches cannot change Smart Coach settings';
  else raise notice 'FAIL coach settings: %', sqlerrm; end if;
end $$;
commit;

begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
do $$ declare r jsonb; begin
  begin
    perform public.sc_save_branch_settings('a0000000-0000-4000-8000-00000000000a', 'Mars/Olympus', '04:00', 5);
    raise notice 'FAIL bad time zone accepted';
  exception when others then
    if sqlerrm like 'INVALID_TIMEZONE%' then raise notice 'PASS time zone is validated'; else raise notice 'FAIL tz: %', sqlerrm; end if;
  end;
  perform public.sc_save_branch_settings('a0000000-0000-4000-8000-00000000000a', 'Africa/Cairo', '00:00', 15);
  if (select inactivity_lock_minutes from public.smart_coach_branch_settings where branch_id = 'a0000000-0000-4000-8000-00000000000a') = 15
  then raise notice 'PASS manager configures the inactivity lock'; else raise notice 'FAIL settings save'; end if;
  r := public.sc_close_day();
  if (r->'summary'->>'check_ins')::int = 2 then raise notice 'PASS manager closes the operating day with a summary';
  else raise notice 'FAIL close day %', r; end if;
  begin
    perform public.sc_close_day();
    raise notice 'FAIL day closed twice';
  exception when others then
    if sqlerrm like 'DAY_ALREADY_CLOSED%' then raise notice 'PASS a day closes only once'; else raise notice 'FAIL close twice: %', sqlerrm; end if;
  end;
end $$;
commit;

-- ============================ EXISTING BEHAVIOUR ============================
begin; set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000004","role":"authenticated"}', true);
do $$ begin
  perform public.delete_member('20000000-0000-4000-8000-000000000001');
  if not exists (select 1 from public.check_ins where member_id = '20000000-0000-4000-8000-000000000001')
  then raise notice 'PASS deleting a member still works and removes their check-ins and training data';
  else raise notice 'FAIL delete member left rows'; end if;
exception when others then raise notice 'FAIL delete_member: %', sqlerrm;
end $$;
commit;

do $$ begin
  if not exists (select 1 from public.member_training_notes where member_id = '20000000-0000-4000-8000-000000000001')
     and not exists (select 1 from public.member_training_alerts where member_id = '20000000-0000-4000-8000-000000000001')
  then raise notice 'PASS member deletion cascades to notes and alerts';
  else raise notice 'FAIL cascade'; end if;
end $$;

drop table public._sc_ctx;
