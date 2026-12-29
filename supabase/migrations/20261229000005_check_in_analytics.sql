-- Check-in analytics: when the gym is full or empty, by day and hour (Africa/Cairo), plus a weekly timeline.
--
--   * check_in_stats(branch, from, to, program): per-day counts (members / guests), day-of-week x hour heatmap,
--     busiest and quietest day, daily average, unique members. Read only, SECURITY INVOKER (RLS applies).
--   * check_in_timeline(...): the check-ins behind those numbers (members and guests), optionally one heatmap cell.
--   * Who may read: super_admin any branch; branch_manager own branch; reception own branch, this week only
--     (Saturday to Friday, Cairo); coach and sales_employee none.
--   * Days and hours are Cairo time: a check-in at 23:30 Cairo time is on that Cairo day, whatever the UTC date.
--   * A program filter keeps the member check-ins whose membership on that day is of that program; guests have no
--     program, so they drop out when a program is chosen.
-- Nothing is written, so nothing is audited. Rollback: supabase/rollback/check_in_analytics_rollback.sql

-- Already created by an earlier migration; kept here so a database that lacks it gets it (the rollback leaves it).
create index if not exists idx_check_ins_branch_checked_in_at on public.check_ins (branch_id, checked_in_at desc);

-- Saturday 0 .. Friday 6, the gym's week.
create or replace function public.gym_weekday(p_day date)
returns integer
language sql
immutable
set search_path = public
as $$ select ((extract(dow from p_day)::int + 1) % 7) $$;

-- Who may read check-in analytics for which branch and range. Returns the branch to read.
create or replace function public.check_in_analytics_branch(p_branch_id uuid, p_from date, p_to date)
returns uuid
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_role text := auth_role();
  v_own uuid;
  v_today date := cairo_today();
  v_week_start date := v_today - gym_weekday(v_today);
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'INVALID_RANGE: choose a date range of up to one year' using errcode = '22023';
  end if;
  if v_role = 'super_admin' then
    if p_branch_id is null then
      raise exception 'BRANCH_REQUIRED: choose a branch' using errcode = '22023';
    end if;
    return p_branch_id;
  end if;
  if v_role not in ('branch_manager', 'reception') then
    raise exception 'NOT_AUTHORIZED: check-in analytics are for managers and reception' using errcode = '42501';
  end if;
  select p.branch_id into v_own from profiles p where p.id = auth.uid() and p.is_active;
  if v_own is null or (p_branch_id is not null and p_branch_id <> v_own) then
    raise exception 'NOT_AUTHORIZED: you can only see your own branch' using errcode = '42501';
  end if;
  if v_role = 'reception' and (p_from < v_week_start or p_to > v_week_start + 6) then
    raise exception 'RANGE_NOT_ALLOWED: reception can see this week only' using errcode = '42501';
  end if;
  return v_own;
end;
$$;

create or replace function public.check_in_stats(
  p_branch_id uuid, p_from date, p_to date, p_program_type public.program_type default null
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_branch uuid := check_in_analytics_branch(p_branch_id, p_from, p_to);
  v_last date := least(p_to, cairo_today());
  v_result jsonb;
begin
  with member_rows as (
    select c.member_id, (c.checked_in_at at time zone 'Africa/Cairo') as local_at
      from check_ins c
     where c.branch_id = v_branch
       and c.checked_in_at >= (p_from::timestamp at time zone 'Africa/Cairo')
       and c.checked_in_at < ((p_to + 1)::timestamp at time zone 'Africa/Cairo')
       and (p_program_type is null or exists (
             select 1 from memberships ms
              where ms.member_id = c.member_id and ms.program_type = p_program_type
                and (c.checked_in_at at time zone 'Africa/Cairo')::date between ms.start_date and ms.end_date))
  ),
  guest_rows as (
    select (g.visited_at at time zone 'Africa/Cairo') as local_at
      from guest_visits g
     where p_program_type is null
       and g.branch_id = v_branch
       and g.visited_at >= (p_from::timestamp at time zone 'Africa/Cairo')
       and g.visited_at < ((p_to + 1)::timestamp at time zone 'Africa/Cairo')
  ),
  all_rows as (
    select local_at, true as is_member from member_rows
    union all
    select local_at, false from guest_rows
  ),
  days as (
    select d::date as day,
           count(r.local_at) filter (where r.is_member) as members,
           count(r.local_at) filter (where not r.is_member) as guests
      from generate_series(p_from, p_to, interval '1 day') d
      left join all_rows r on r.local_at::date = d::date
     group by d
  ),
  cells as (
    select gym_weekday(r.local_at::date) as weekday, extract(hour from r.local_at)::int as hour, count(*) as n
      from all_rows r group by 1, 2
  ),
  counted as (select * from days where day <= v_last)
  select jsonb_build_object(
    'branch_id', v_branch,
    'from', p_from, 'to', p_to,
    'total', (select count(*) from all_rows),
    'members', (select count(*) from member_rows),
    'guests', (select count(*) from guest_rows),
    'unique_members', (select count(distinct member_id) from member_rows),
    'days_counted', (select count(*) from counted),
    'daily_average', (select case when count(*) > 0 then round(sum(members + guests)::numeric / count(*), 1) else 0 end from counted),
    'busiest_day', (select jsonb_build_object('day', day, 'count', members + guests) from counted order by members + guests desc, day limit 1),
    'quietest_day', (select jsonb_build_object('day', day, 'count', members + guests) from counted order by members + guests, day limit 1),
    'days', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'members', members, 'guests', guests) order by day) from days), '[]'::jsonb),
    'heatmap', coalesce((select jsonb_agg(jsonb_build_object('weekday', weekday, 'hour', hour, 'count', n) order by weekday, hour) from cells), '[]'::jsonb)
  ) into v_result;
  return v_result;
end;
$$;

create or replace function public.check_in_timeline(
  p_branch_id uuid, p_from date, p_to date, p_program_type public.program_type default null,
  p_kind text default null, p_weekday integer default null, p_hour integer default null
)
returns table (
  kind text, id uuid, member_id uuid, person_name text, program_type public.program_type,
  checked_in_at timestamptz, cairo_day date, cairo_time text, checked_in_by_name text
)
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_branch uuid := check_in_analytics_branch(p_branch_id, p_from, p_to);
begin
  if p_kind is not null and p_kind not in ('member', 'guest') then
    raise exception 'INVALID_KIND: member or guest' using errcode = '22023';
  end if;
  return query
  select * from (
    select 'member'::text, c.id, c.member_id, m.full_name,
           (select ms.program_type from memberships ms
             where ms.member_id = c.member_id
               and (c.checked_in_at at time zone 'Africa/Cairo')::date between ms.start_date and ms.end_date
             order by (ms.program_type is null), ms.start_date desc limit 1),
           c.checked_in_at, (c.checked_in_at at time zone 'Africa/Cairo')::date,
           to_char(c.checked_in_at at time zone 'Africa/Cairo', 'HH24:MI'), p.full_name
      from check_ins c
      join members m on m.id = c.member_id
      left join profiles p on p.id = c.checked_in_by
     where c.branch_id = v_branch
       and (p_kind is null or p_kind = 'member')
       and c.checked_in_at >= (p_from::timestamp at time zone 'Africa/Cairo')
       and c.checked_in_at < ((p_to + 1)::timestamp at time zone 'Africa/Cairo')
    union all
    select 'guest'::text, g.id, null::uuid, g.guest_name, null::program_type,
           g.visited_at, (g.visited_at at time zone 'Africa/Cairo')::date,
           to_char(g.visited_at at time zone 'Africa/Cairo', 'HH24:MI'), p.full_name
      from guest_visits g
      left join profiles p on p.id = g.checked_in_by
     where g.branch_id = v_branch
       and p_program_type is null
       and (p_kind is null or p_kind = 'guest')
       and g.visited_at >= (p_from::timestamp at time zone 'Africa/Cairo')
       and g.visited_at < ((p_to + 1)::timestamp at time zone 'Africa/Cairo')
  ) t (kind, id, member_id, person_name, program_type, checked_in_at, cairo_day, cairo_time, checked_in_by_name)
  where (p_program_type is null or t.program_type = p_program_type)
    and (p_weekday is null or gym_weekday(t.cairo_day) = p_weekday)
    and (p_hour is null or extract(hour from t.checked_in_at at time zone 'Africa/Cairo')::int = p_hour)
  order by t.checked_in_at
  limit 3000;
end;
$$;

revoke execute on function public.check_in_analytics_branch(uuid, date, date) from public, anon;
revoke execute on function public.check_in_stats(uuid, date, date, public.program_type) from public, anon;
revoke execute on function public.check_in_timeline(uuid, date, date, public.program_type, text, integer, integer) from public, anon;
grant execute on function public.check_in_analytics_branch(uuid, date, date) to authenticated, service_role;
grant execute on function public.check_in_stats(uuid, date, date, public.program_type) to authenticated, service_role;
grant execute on function public.check_in_timeline(uuid, date, date, public.program_type, text, integer, integer) to authenticated, service_role;
