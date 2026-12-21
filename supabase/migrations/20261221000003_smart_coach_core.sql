-- Smart Coach, Phase 1 (3 of 5): permissions, training alerts, training notes, member profile and search.
--
-- One member, one training history: alerts and notes belong to the member, never to a coach, so every coach of the
-- branch sees the same history. Coach names are copied onto each row (coach_name / reported_by_name) so history
-- survives a staff account being deleted (profile ids become null through ON DELETE SET NULL).
--
-- Clients never write these tables directly (no INSERT/UPDATE/DELETE grant or policy). Every write goes through an
-- sc_* SECURITY DEFINER function that checks the permission and the branch, validates input and writes the audit log
-- itself. Reads go through RLS (smart_coach.view + same branch) or the sc_* read functions, which return only training
-- fields: never phone, national ID, address, price or payment data.
--
-- Health wording: an alert is "member-reported" unless the source is explicitly clinician_diagnosed. Nothing here
-- prescribes exercises or treatment.
--
-- Rollback: supabase/rollbacks/smart_coach_rollback.sql, section 3.

-- ---------------------------------------------------------------------------
-- Permissions (reuse the existing permission system; no new role)
-- ---------------------------------------------------------------------------
insert into public.permissions (key, category, description) values
  ('smart_coach.view',          'smart_coach', 'Open Smart Coach: coach station, member training profiles and history'),
  ('smart_coach.notes.write',   'smart_coach', 'Write post-session training notes and correct own notes within 24 hours'),
  ('smart_coach.notes.manage',  'smart_coach', 'Correct any training note (Head Coach)'),
  ('smart_coach.alerts.manage', 'smart_coach', 'Report, update and resolve member training alerts'),
  ('smart_coach.shifts.manage', 'smart_coach', 'Manage coach shifts: force-end a shift, close handovers, close the operating day (Head Coach)'),
  ('smart_coach.reports.view',  'smart_coach', 'View Smart Coach management overview, shift and handover history (Head Coach)'),
  ('smart_coach.devices.manage','smart_coach', 'Register and manage shared Coach Station devices')
on conflict (key) do nothing;

insert into public.role_permissions (role, permission_key) values
  ('coach', 'smart_coach.view'),
  ('coach', 'smart_coach.notes.write'),
  ('coach', 'smart_coach.alerts.manage'),
  ('branch_manager', 'smart_coach.view'),
  ('branch_manager', 'smart_coach.notes.write'),
  ('branch_manager', 'smart_coach.notes.manage'),
  ('branch_manager', 'smart_coach.alerts.manage'),
  ('branch_manager', 'smart_coach.shifts.manage'),
  ('branch_manager', 'smart_coach.reports.view'),
  ('branch_manager', 'smart_coach.devices.manage')
on conflict do nothing;
-- super_admin passes every has_permission() check already. A Head Coach is a coach with an override
-- (Permissions page) for smart_coach.notes.manage, smart_coach.shifts.manage and smart_coach.reports.view.

-- Raises unless the caller holds the permission and works in the branch.
create or replace function public.sc_assert(p_permission text, p_branch_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or p_branch_id is null
     or not public.has_permission(p_permission)
     or not public.is_branch_staff(p_branch_id) then
    raise exception 'NOT_AUTHORIZED: % required', p_permission using errcode = '42501';
  end if;
end;
$$;

revoke execute on function public.sc_assert(text, uuid) from public, anon, authenticated;

-- The caller's branch: the given one, else the caller's own.
create or replace function public.sc_resolve_branch(p_branch_id uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_branch_id, (select p.branch_id from public.profiles p where p.id = auth.uid()));
$$;

revoke execute on function public.sc_resolve_branch(uuid) from public, anon, authenticated;

create or replace function public.sc_caller_name()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(nullif(trim(p.full_name), ''), 'Staff') from public.profiles p where p.id = auth.uid();
$$;

revoke execute on function public.sc_caller_name() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Training alerts
-- ---------------------------------------------------------------------------
create table public.member_training_alerts (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  branch_id uuid not null references public.branches(id),
  category text not null check (category in ('knee','back','shoulder','neck','ankle','hip','wrist','elbow','other')),
  description text not null check (char_length(btrim(description)) between 1 and 500),
  training_precautions text check (training_precautions is null or char_length(training_precautions) <= 500),
  source text not null default 'member_reported' check (source in ('member_reported', 'clinician_diagnosed')),
  status text not null default 'active' check (status in ('active', 'resolved')),
  review_date date,
  reported_by uuid references public.profiles(id) on delete set null,
  reported_by_name text not null,
  reported_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now(),
  resolved_by uuid references public.profiles(id) on delete set null,
  resolved_by_name text,
  resolved_at timestamptz,
  resolution_note text check (resolution_note is null or char_length(resolution_note) <= 500),
  constraint member_training_alerts_resolution check (
    (status = 'active' and resolved_at is null) or (status = 'resolved' and resolved_at is not null)
  )
);

comment on table public.member_training_alerts is
  'Smart Coach training alerts (limitations a member reported, or a diagnosis the member shared). Never deleted: resolving keeps the row as history. Written only by sc_report_alert / sc_update_alert / sc_resolve_alert.';

create index idx_training_alerts_member on public.member_training_alerts (member_id, status, reported_at desc);
create index idx_training_alerts_branch_active on public.member_training_alerts (branch_id) where status = 'active';

alter table public.member_training_alerts enable row level security;
create policy "smart coach staff read training alerts" on public.member_training_alerts
  for select using (public.has_permission('smart_coach.view') and public.is_branch_staff(branch_id));
revoke insert, update, delete, truncate on public.member_training_alerts from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Training notes
-- ---------------------------------------------------------------------------
create table public.member_training_notes (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members(id) on delete cascade,
  branch_id uuid not null references public.branches(id),
  coach_id uuid references public.profiles(id) on delete set null,
  coach_name text not null,
  check_in_id uuid references public.check_ins(id) on delete set null,
  operating_day date not null,
  training_focus text[] not null check (
    cardinality(training_focus) between 1 and 9
    and training_focus <@ array['basic_techniques','boxing_combos','power_strength','speed_coordination',
                                'footwork','core_training','endurance','mobility','other']::text[]
  ),
  notes text check (notes is null or char_length(notes) <= 500),
  follow_up_required boolean not null default false,
  follow_up_cleared_at timestamptz,
  follow_up_cleared_by uuid references public.profiles(id) on delete set null,
  client_request_id uuid not null unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  corrected_at timestamptz,
  corrected_by uuid references public.profiles(id) on delete set null,
  correction_count integer not null default 0
);

comment on table public.member_training_notes is
  'Smart Coach post-session notes. client_request_id makes a resubmission (network retry, double tap) return the first note instead of a duplicate. Corrections are audited with before/after in admin_audit_log.';

create index idx_training_notes_member on public.member_training_notes (member_id, created_at desc);
create index idx_training_notes_branch_day on public.member_training_notes (branch_id, operating_day);
create index idx_training_notes_follow_up on public.member_training_notes (branch_id)
  where follow_up_required and follow_up_cleared_at is null;

alter table public.member_training_notes enable row level security;
create policy "smart coach staff read training notes" on public.member_training_notes
  for select using (public.has_permission('smart_coach.view') and public.is_branch_staff(branch_id));
revoke insert, update, delete, truncate on public.member_training_notes from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Visit statistics: check_ins are the source of truth. A visit = one operating day with at least one check-in
-- (older duplicate check-ins on the same day count once). Visits with notes = those days that also have a note.
-- ---------------------------------------------------------------------------
create or replace function public.sc_member_visit_stats(p_member_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  with days as (
    select distinct coalesce(c.operating_day, public.sc_operating_day(c.branch_id, c.checked_in_at)) as day
    from public.check_ins c where c.member_id = p_member_id
  )
  select jsonb_build_object(
    'first_visit_at', (select min(c.checked_in_at) from public.check_ins c where c.member_id = p_member_id),
    'last_visit_at',  (select max(c.checked_in_at) from public.check_ins c where c.member_id = p_member_id),
    'total_visits',   (select count(*) from days),
    'visits_with_notes', (select count(*) from days d
                          where exists (select 1 from public.member_training_notes n
                                        where n.member_id = p_member_id and n.operating_day = d.day)),
    'latest_focus', (select to_jsonb(n.training_focus) from public.member_training_notes n
                     where n.member_id = p_member_id order by n.created_at desc limit 1),
    'latest_note_at', (select max(n.created_at) from public.member_training_notes n where n.member_id = p_member_id)
  );
$$;

revoke execute on function public.sc_member_visit_stats(uuid) from public, anon, authenticated;

create or replace function public.sc_note_json(n public.member_training_notes)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', n.id, 'member_id', n.member_id, 'coach_id', n.coach_id, 'coach_name', n.coach_name,
    'check_in_id', n.check_in_id, 'operating_day', n.operating_day, 'training_focus', to_jsonb(n.training_focus),
    'notes', n.notes, 'follow_up_required', n.follow_up_required,
    'follow_up_open', n.follow_up_required and n.follow_up_cleared_at is null,
    'created_at', n.created_at, 'corrected_at', n.corrected_at, 'correction_count', n.correction_count,
    'related_alert_categories', coalesce((
      select jsonb_agg(distinct a.category) from public.member_training_alerts a
      where a.member_id = n.member_id and a.reported_at <= n.created_at
        and (a.resolved_at is null or a.resolved_at >= n.created_at)), '[]'::jsonb)
  );
$$;

revoke execute on function public.sc_note_json(public.member_training_notes) from public, anon, authenticated;

create or replace function public.sc_alert_json(a public.member_training_alerts)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', a.id, 'member_id', a.member_id, 'category', a.category, 'description', a.description,
    'training_precautions', a.training_precautions, 'source', a.source, 'status', a.status,
    'review_date', a.review_date, 'reported_by_name', a.reported_by_name, 'reported_at', a.reported_at,
    'updated_at', a.updated_at, 'resolved_by_name', a.resolved_by_name, 'resolved_at', a.resolved_at,
    'resolution_note', a.resolution_note
  );
$$;

revoke execute on function public.sc_alert_json(public.member_training_alerts) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Member training profile (one call for the whole screen)
-- ---------------------------------------------------------------------------
create or replace function public.sc_member_profile(p_member_id uuid, p_notes_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_member public.members%rowtype;
  v_limit integer := least(greatest(coalesce(p_notes_limit, 20), 1), 100);
  v_today date;
  v_result jsonb;
begin
  select * into v_member from public.members m where m.id = p_member_id;
  if v_member.id is null then
    raise exception 'MEMBER_NOT_FOUND' using errcode = 'P0002';
  end if;
  perform public.sc_assert('smart_coach.view', v_member.branch_id);
  v_today := public.sc_operating_day(v_member.branch_id, now());

  select jsonb_build_object(
    'member', jsonb_build_object(
      'id', v_member.id, 'full_name', v_member.full_name, 'member_code', v_member.member_code,
      'profile_image_url', v_member.profile_image_url, 'registered_at', v_member.created_at,
      'branch_id', v_member.branch_id),
    'membership', (
      select jsonb_build_object(
        'first_start_date', min(ms.start_date),
        'status', case
          when bool_or(ms.status = 'active' and ms.end_date >= current_date) then 'active'
          when count(*) > 0 then 'expired' else 'none' end,
        'current_start_date', (array_agg(ms.start_date order by ms.end_date desc))[1],
        'current_end_date', (array_agg(ms.end_date order by ms.end_date desc))[1],
        'program_type', (array_agg(ms.program_type::text order by ms.end_date desc))[1])
      from public.memberships ms where ms.member_id = p_member_id),
    'visits', public.sc_member_visit_stats(p_member_id),
    'today_check_in', (
      select jsonb_build_object('id', c.id, 'checked_in_at', c.checked_in_at, 'source', c.source)
      from public.check_ins c
      where c.member_id = p_member_id
        and coalesce(c.operating_day, public.sc_operating_day(c.branch_id, c.checked_in_at)) = v_today
      order by c.checked_in_at limit 1),
    'alerts', coalesce((
      select jsonb_agg(public.sc_alert_json(a) order by (a.status = 'active') desc, a.reported_at desc)
      from public.member_training_alerts a where a.member_id = p_member_id), '[]'::jsonb),
    'notes', coalesce((
      select jsonb_agg(public.sc_note_json(n) order by n.created_at desc)
      from (select * from public.member_training_notes n
            where n.member_id = p_member_id order by n.created_at desc limit v_limit) n), '[]'::jsonb),
    'notes_has_more', (select count(*) > v_limit from public.member_training_notes n where n.member_id = p_member_id),
    'operating_day', v_today,
    'can', jsonb_build_object(
      'write_notes', public.has_permission('smart_coach.notes.write'),
      'manage_notes', public.has_permission('smart_coach.notes.manage'),
      'manage_alerts', public.has_permission('smart_coach.alerts.manage'),
      'check_in', public.auth_role() in ('reception', 'branch_manager', 'super_admin', 'coach'))
  ) into v_result;

  return v_result;
end;
$$;

revoke execute on function public.sc_member_profile(uuid, integer) from public, anon;
grant execute on function public.sc_member_profile(uuid, integer) to authenticated;

-- Older notes, newest first, before a timestamp (for "load more").
create or replace function public.sc_member_notes(p_member_id uuid, p_before timestamptz, p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch uuid;
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 100);
begin
  select m.branch_id into v_branch from public.members m where m.id = p_member_id;
  perform public.sc_assert('smart_coach.view', v_branch);
  return jsonb_build_object(
    'notes', coalesce((
      select jsonb_agg(public.sc_note_json(n) order by n.created_at desc)
      from (select * from public.member_training_notes n
            where n.member_id = p_member_id and n.created_at < coalesce(p_before, 'infinity'::timestamptz)
            order by n.created_at desc limit v_limit) n), '[]'::jsonb),
    'has_more', (select count(*) > v_limit from public.member_training_notes n
                 where n.member_id = p_member_id and n.created_at < coalesce(p_before, 'infinity'::timestamptz)));
end;
$$;

revoke execute on function public.sc_member_notes(uuid, timestamptz, integer) from public, anon;
grant execute on function public.sc_member_notes(uuid, timestamptz, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Member search: name or member code for everyone; phone digits only for roles that may already read phones
-- (never coaches). Phone is never returned.
-- ---------------------------------------------------------------------------
create or replace function public.sc_search_members(p_term text, p_branch_id uuid default null, p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_branch uuid := public.sc_resolve_branch(p_branch_id);
  v_term text := btrim(coalesce(p_term, ''));
  v_digits text := regexp_replace(coalesce(p_term, ''), '\D', '', 'g');
  v_phone_ok boolean := public.auth_role() is distinct from 'coach' and public.has_permission('members.view');
  v_limit integer := least(greatest(coalesce(p_limit, 20), 1), 50);
begin
  perform public.sc_assert('smart_coach.view', v_branch);
  if char_length(v_term) < 2 then
    return '[]'::jsonb;
  end if;

  return coalesce((
    select jsonb_agg(r order by r->>'full_name')
    from (
      select jsonb_build_object(
        'member_id', m.id, 'full_name', m.full_name, 'member_code', m.member_code,
        'profile_image_url', m.profile_image_url,
        'membership_active', exists (select 1 from public.memberships ms
                                     where ms.member_id = m.id and ms.status = 'active' and ms.end_date >= current_date),
        'active_alert_count', (select count(*) from public.member_training_alerts a
                               where a.member_id = m.id and a.status = 'active'),
        'last_visit_at', (select max(c.checked_in_at) from public.check_ins c where c.member_id = m.id)) as r
      from public.members m
      where m.branch_id = v_branch
        and (m.full_name ilike '%' || v_term || '%'
             or m.member_code ilike '%' || v_term || '%'
             or (v_phone_ok and char_length(v_digits) >= 4 and regexp_replace(m.phone, '\D', '', 'g') like '%' || v_digits || '%'))
      order by m.full_name
      limit v_limit
    ) found), '[]'::jsonb);
end;
$$;

revoke execute on function public.sc_search_members(text, uuid, integer) from public, anon;
grant execute on function public.sc_search_members(text, uuid, integer) to authenticated;

-- ---------------------------------------------------------------------------
-- Alerts: report / update / resolve (never delete)
-- ---------------------------------------------------------------------------
create or replace function public.sc_report_alert(
  p_member_id uuid,
  p_category text,
  p_description text,
  p_training_precautions text default null,
  p_source text default 'member_reported',
  p_review_date date default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch uuid;
  v_row public.member_training_alerts%rowtype;
begin
  select m.branch_id into v_branch from public.members m where m.id = p_member_id;
  if v_branch is null then raise exception 'MEMBER_NOT_FOUND' using errcode = 'P0002'; end if;
  perform public.sc_assert('smart_coach.alerts.manage', v_branch);

  insert into public.member_training_alerts
    (member_id, branch_id, category, description, training_precautions, source, review_date,
     reported_by, reported_by_name, updated_by)
  values (p_member_id, v_branch, p_category, btrim(p_description), nullif(btrim(coalesce(p_training_precautions, '')), ''),
          coalesce(p_source, 'member_reported'), p_review_date, auth.uid(), public.sc_caller_name(), auth.uid())
  returning * into v_row;

  perform public.log_audit_event('training_alert_create', 'member_training_alert', v_row.id, null,
                                 to_jsonb(v_row), jsonb_build_object('member_id', p_member_id));
  return public.sc_alert_json(v_row);
end;
$$;

revoke execute on function public.sc_report_alert(uuid, text, text, text, text, date) from public, anon;
grant execute on function public.sc_report_alert(uuid, text, text, text, text, date) to authenticated;

create or replace function public.sc_update_alert(
  p_alert_id uuid,
  p_category text,
  p_description text,
  p_training_precautions text,
  p_source text,
  p_review_date date
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.member_training_alerts%rowtype;
  v_after public.member_training_alerts%rowtype;
begin
  select * into v_before from public.member_training_alerts a where a.id = p_alert_id for update;
  if v_before.id is null then raise exception 'ALERT_NOT_FOUND' using errcode = 'P0002'; end if;
  perform public.sc_assert('smart_coach.alerts.manage', v_before.branch_id);
  if v_before.status <> 'active' then
    raise exception 'ALERT_RESOLVED: a resolved alert is history and cannot be edited' using errcode = '22023';
  end if;

  update public.member_training_alerts a
     set category = p_category,
         description = btrim(p_description),
         training_precautions = nullif(btrim(coalesce(p_training_precautions, '')), ''),
         source = coalesce(p_source, a.source),
         review_date = p_review_date,
         updated_by = auth.uid(),
         updated_at = now()
   where a.id = p_alert_id
  returning * into v_after;

  perform public.log_audit_event('training_alert_update', 'member_training_alert', p_alert_id,
                                 to_jsonb(v_before), to_jsonb(v_after), jsonb_build_object('member_id', v_after.member_id));
  return public.sc_alert_json(v_after);
end;
$$;

revoke execute on function public.sc_update_alert(uuid, text, text, text, text, date) from public, anon;
grant execute on function public.sc_update_alert(uuid, text, text, text, text, date) to authenticated;

create or replace function public.sc_resolve_alert(p_alert_id uuid, p_resolution_note text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.member_training_alerts%rowtype;
  v_after public.member_training_alerts%rowtype;
begin
  select * into v_before from public.member_training_alerts a where a.id = p_alert_id for update;
  if v_before.id is null then raise exception 'ALERT_NOT_FOUND' using errcode = 'P0002'; end if;
  perform public.sc_assert('smart_coach.alerts.manage', v_before.branch_id);
  if v_before.status <> 'active' then
    raise exception 'ALERT_ALREADY_RESOLVED' using errcode = '22023';
  end if;

  update public.member_training_alerts a
     set status = 'resolved', resolved_at = now(), resolved_by = auth.uid(), resolved_by_name = public.sc_caller_name(),
         resolution_note = nullif(btrim(coalesce(p_resolution_note, '')), ''), updated_by = auth.uid(), updated_at = now()
   where a.id = p_alert_id
  returning * into v_after;

  perform public.log_audit_event('training_alert_resolve', 'member_training_alert', p_alert_id,
                                 to_jsonb(v_before), to_jsonb(v_after), jsonb_build_object('member_id', v_after.member_id));
  return public.sc_alert_json(v_after);
end;
$$;

revoke execute on function public.sc_resolve_alert(uuid, text) from public, anon;
grant execute on function public.sc_resolve_alert(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Notes: add (idempotent) / correct (audited) / clear follow-up
-- ---------------------------------------------------------------------------
create or replace function public.sc_add_note(
  p_member_id uuid,
  p_training_focus text[],
  p_notes text,
  p_follow_up_required boolean,
  p_client_request_id uuid,
  p_check_in_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_branch uuid;
  v_day date;
  v_check_in uuid := p_check_in_id;
  v_existing public.member_training_notes%rowtype;
  v_row public.member_training_notes%rowtype;
  v_focus text[];
begin
  if p_client_request_id is null then
    raise exception 'CLIENT_REQUEST_ID_REQUIRED' using errcode = '22023';
  end if;
  select m.branch_id into v_branch from public.members m where m.id = p_member_id;
  if v_branch is null then raise exception 'MEMBER_NOT_FOUND' using errcode = 'P0002'; end if;
  perform public.sc_assert('smart_coach.notes.write', v_branch);

  -- A resubmission of the same request returns the note that was already saved.
  select * into v_existing from public.member_training_notes n where n.client_request_id = p_client_request_id;
  if v_existing.id is not null then
    if v_existing.coach_id is distinct from auth.uid() or v_existing.member_id <> p_member_id then
      raise exception 'CLIENT_REQUEST_ID_CONFLICT' using errcode = '23505';
    end if;
    return jsonb_build_object('note', public.sc_note_json(v_existing), 'duplicate', true);
  end if;

  select array_agg(distinct f order by f) into v_focus from unnest(coalesce(p_training_focus, '{}'::text[])) f;
  if v_focus is null then
    raise exception 'TRAINING_FOCUS_REQUIRED' using errcode = '22023';
  end if;

  v_day := public.sc_operating_day(v_branch, now());
  if v_check_in is not null then
    if not exists (select 1 from public.check_ins c where c.id = v_check_in and c.member_id = p_member_id) then
      raise exception 'CHECK_IN_MISMATCH' using errcode = '22023';
    end if;
  else
    select c.id into v_check_in from public.check_ins c
    where c.member_id = p_member_id
      and coalesce(c.operating_day, public.sc_operating_day(c.branch_id, c.checked_in_at)) = v_day
    order by c.checked_in_at limit 1;
  end if;

  insert into public.member_training_notes
    (member_id, branch_id, coach_id, coach_name, check_in_id, operating_day, training_focus, notes,
     follow_up_required, client_request_id)
  values (p_member_id, v_branch, auth.uid(), public.sc_caller_name(), v_check_in, v_day, v_focus,
          nullif(btrim(coalesce(p_notes, '')), ''), coalesce(p_follow_up_required, false), p_client_request_id)
  returning * into v_row;

  perform public.log_audit_event('training_note_create', 'member_training_note', v_row.id, null, to_jsonb(v_row),
                                 jsonb_build_object('member_id', p_member_id));
  return jsonb_build_object('note', public.sc_note_json(v_row), 'duplicate', false);
end;
$$;

revoke execute on function public.sc_add_note(uuid, text[], text, boolean, uuid, uuid) from public, anon;
grant execute on function public.sc_add_note(uuid, text[], text, boolean, uuid, uuid) to authenticated;

create or replace function public.sc_correct_note(
  p_note_id uuid,
  p_training_focus text[],
  p_notes text,
  p_follow_up_required boolean,
  p_reason text default null
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.member_training_notes%rowtype;
  v_after public.member_training_notes%rowtype;
  v_focus text[];
begin
  select * into v_before from public.member_training_notes n where n.id = p_note_id for update;
  if v_before.id is null then raise exception 'NOTE_NOT_FOUND' using errcode = 'P0002'; end if;

  if public.has_permission('smart_coach.notes.manage') then
    perform public.sc_assert('smart_coach.notes.manage', v_before.branch_id);
  else
    perform public.sc_assert('smart_coach.notes.write', v_before.branch_id);
    if v_before.coach_id is distinct from auth.uid() then
      raise exception 'NOT_AUTHORIZED: only the coach who wrote this note can correct it' using errcode = '42501';
    end if;
    if v_before.created_at < now() - interval '24 hours' then
      raise exception 'CORRECTION_WINDOW_CLOSED: notes can be corrected by their author for 24 hours' using errcode = '42501';
    end if;
  end if;

  select array_agg(distinct f order by f) into v_focus from unnest(coalesce(p_training_focus, '{}'::text[])) f;
  if v_focus is null then
    raise exception 'TRAINING_FOCUS_REQUIRED' using errcode = '22023';
  end if;

  update public.member_training_notes n
     set training_focus = v_focus,
         notes = nullif(btrim(coalesce(p_notes, '')), ''),
         follow_up_required = coalesce(p_follow_up_required, n.follow_up_required),
         follow_up_cleared_at = case when coalesce(p_follow_up_required, n.follow_up_required) then n.follow_up_cleared_at else null end,
         follow_up_cleared_by = case when coalesce(p_follow_up_required, n.follow_up_required) then n.follow_up_cleared_by else null end,
         corrected_at = now(), corrected_by = auth.uid(), correction_count = n.correction_count + 1, updated_at = now()
   where n.id = p_note_id
  returning * into v_after;

  perform public.log_audit_event('training_note_correct', 'member_training_note', p_note_id,
                                 to_jsonb(v_before), to_jsonb(v_after),
                                 jsonb_build_object('member_id', v_after.member_id,
                                                    'reason', nullif(btrim(coalesce(p_reason, '')), '')));
  return public.sc_note_json(v_after);
end;
$$;

revoke execute on function public.sc_correct_note(uuid, text[], text, boolean, text) from public, anon;
grant execute on function public.sc_correct_note(uuid, text[], text, boolean, text) to authenticated;

create or replace function public.sc_clear_follow_up(p_note_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.member_training_notes%rowtype;
  v_after public.member_training_notes%rowtype;
begin
  select * into v_before from public.member_training_notes n where n.id = p_note_id for update;
  if v_before.id is null then raise exception 'NOTE_NOT_FOUND' using errcode = 'P0002'; end if;
  perform public.sc_assert('smart_coach.notes.write', v_before.branch_id);
  if not v_before.follow_up_required or v_before.follow_up_cleared_at is not null then
    return public.sc_note_json(v_before);
  end if;

  update public.member_training_notes n
     set follow_up_cleared_at = now(), follow_up_cleared_by = auth.uid(), updated_at = now()
   where n.id = p_note_id
  returning * into v_after;

  perform public.log_audit_event('training_follow_up_clear', 'member_training_note', p_note_id,
                                 to_jsonb(v_before), to_jsonb(v_after), jsonb_build_object('member_id', v_after.member_id));
  return public.sc_note_json(v_after);
end;
$$;

revoke execute on function public.sc_clear_follow_up(uuid) from public, anon;
grant execute on function public.sc_clear_follow_up(uuid) to authenticated;
