-- Members list power-ups: contact log (WhatsApp queue, calls, in-app notifications) and saved segments.
--
--   * member_contact_log: one row per message sent to a member (channel whatsapp | push | call). Written only by
--     log_member_contact() / notify_members(). Read by staff of the branch (not coaches).
--   * log_member_contact(): one WhatsApp (or call) to one member. A send from a bulk queue carries a batch id:
--     bulk queues are for branch_manager, super_admin and sales_employee only, 200 sends per batch at most.
--     Reception may log single-row WhatsApp and calls only. A converted lead also gets a 'whatsapp' activity.
--   * member_push_reach() / notify_members(): in-app notifications for members whose linked app profile has an
--     active push token ("Will reach N of M"). Bulk staff only, 200 members at most. The phone push itself is sent
--     by the notifications-send Edge Function, which is not built yet; until it is, members see these in the app's
--     notification list only.
--   * saved_member_segments + save_member_segment() / delete_member_segment(): named filter sets for the list.
--   * Every write is logged with log_audit_event().
-- Rollback: supabase/rollback/members_list_power_ups_rollback.sql

create table public.member_contact_log (
  id uuid primary key default gen_random_uuid(),
  member_id uuid not null references public.members (id) on delete cascade,
  branch_id uuid not null references public.branches (id),
  channel text not null check (channel in ('whatsapp', 'push', 'call')),
  template_key text check (char_length(template_key) <= 40),
  message_text text not null check (char_length(message_text) between 1 and 2000),
  batch_id uuid,
  sent_by uuid references public.profiles (id) default auth.uid(),
  sent_at timestamptz not null default now()
);
create index member_contact_log_member_idx on public.member_contact_log (member_id, sent_at desc);
create index member_contact_log_batch_idx on public.member_contact_log (batch_id) where batch_id is not null;

alter table public.member_contact_log enable row level security;
create policy "branch staff read member contacts" on public.member_contact_log
  for select using (public.is_branch_staff(branch_id) and public.auth_role() <> 'coach');

create table public.saved_member_segments (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid references public.branches (id) on delete cascade,
  owner_id uuid not null references public.profiles (id) on delete cascade default auth.uid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  filters jsonb not null default '{}'::jsonb check (jsonb_typeof(filters) = 'object' and pg_column_size(filters) < 4000),
  created_at timestamptz not null default now(),
  unique (owner_id, name)
);
alter table public.saved_member_segments enable row level security;
create policy "own or managed segments" on public.saved_member_segments
  for select using (
    owner_id = auth.uid()
    or public.is_super_admin()
    or (public.auth_role() = 'branch_manager' and public.is_branch_staff(branch_id))
  );

-- Bulk staff: branch_manager, super_admin, sales_employee.
create or replace function public.can_message_members_in_bulk()
returns boolean
language sql
stable
set search_path = public
as $$ select auth_role() in ('branch_manager', 'super_admin', 'sales_employee') $$;

create or replace function public.log_member_contact(
  p_member_id uuid, p_channel text, p_template_key text, p_message_text text, p_batch_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := auth_role();
  v_member members%rowtype;
  v_id uuid;
  v_lead uuid;
  v_actor text;
begin
  select * into v_member from members where id = p_member_id;
  if not found then
    raise exception 'MEMBER_NOT_FOUND: member not found' using errcode = 'P0002';
  end if;
  if v_role = 'coach' or not is_branch_staff(v_member.branch_id) then
    raise exception 'NOT_AUTHORIZED: you cannot message this member' using errcode = '42501';
  end if;
  if p_channel not in ('whatsapp', 'call') then
    raise exception 'INVALID_CHANNEL: whatsapp or call' using errcode = '22023';
  end if;
  if nullif(btrim(coalesce(p_message_text, '')), '') is null or char_length(p_message_text) > 2000 then
    raise exception 'INVALID_MESSAGE: write the message (up to 2000 characters)' using errcode = '22023';
  end if;
  if p_batch_id is not null then
    if not can_message_members_in_bulk() then
      raise exception 'NOT_AUTHORIZED: bulk messages are for managers and sales' using errcode = '42501';
    end if;
    if (select count(*) from member_contact_log l where l.batch_id = p_batch_id) >= 200 then
      raise exception 'BULK_LIMIT: 200 members per bulk send at most' using errcode = '22023';
    end if;
    if exists (select 1 from member_contact_log l where l.batch_id = p_batch_id and l.sent_by is distinct from auth.uid()) then
      raise exception 'NOT_AUTHORIZED: this queue belongs to someone else' using errcode = '42501';
    end if;
  end if;

  insert into member_contact_log (member_id, branch_id, channel, template_key, message_text, batch_id, sent_by)
  values (p_member_id, v_member.branch_id, p_channel, nullif(btrim(coalesce(p_template_key, '')), ''), p_message_text,
          p_batch_id, auth.uid())
  returning id into v_id;

  select l.id into v_lead from leads l where l.converted_member_id = p_member_id order by l.converted_at desc nulls last limit 1;
  if v_lead is not null then
    select p.full_name into v_actor from profiles p where p.id = auth.uid();
    insert into lead_activities (lead_id, branch_id, actor_id, actor_name, kind, note, detail)
    values (v_lead, v_member.branch_id, auth.uid(), v_actor, p_channel, left(p_message_text, 500),
            jsonb_build_object('member_id', p_member_id, 'template_key', p_template_key, 'contact_log_id', v_id,
                               'batch_id', p_batch_id));
  end if;

  perform log_audit_event('member_contact', 'member_contact_log', v_id, null,
    jsonb_build_object('member_id', p_member_id, 'channel', p_channel, 'template_key', p_template_key),
    jsonb_build_object('batch_id', p_batch_id, 'lead_id', v_lead));
  return v_id;
end;
$$;

-- Members of the given list the caller may message, and how many of them have the app with an active push token.
create or replace function public.member_push_reach(p_member_ids uuid[])
returns table (total integer, reachable integer)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not can_message_members_in_bulk() then
    raise exception 'NOT_AUTHORIZED: notifications are for managers and sales' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_member_ids), 0) = 0 or cardinality(p_member_ids) > 200 then
    raise exception 'BULK_LIMIT: choose 1 to 200 members' using errcode = '22023';
  end if;
  return query
  select count(*)::int,
         count(*) filter (where exists (
           select 1 from push_tokens t where t.profile_id = m.linked_profile_id and t.is_active))::int
    from members m
   where m.id = any (p_member_ids) and is_branch_staff(m.branch_id);
end;
$$;

create or replace function public.notify_members(p_member_ids uuid[], p_title text, p_body text)
returns table (total integer, reached integer)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total int;
  v_reached int := 0;
  v_title text := nullif(btrim(coalesce(p_title, '')), '');
  v_body text := nullif(btrim(coalesce(p_body, '')), '');
  r record;
begin
  if not can_message_members_in_bulk() then
    raise exception 'NOT_AUTHORIZED: notifications are for managers and sales' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_member_ids), 0) = 0 or cardinality(p_member_ids) > 200 then
    raise exception 'BULK_LIMIT: choose 1 to 200 members' using errcode = '22023';
  end if;
  if v_title is null or v_body is null or char_length(v_title) > 80 or char_length(v_body) > 500 then
    raise exception 'INVALID_MESSAGE: write a title (80) and a message (500)' using errcode = '22023';
  end if;
  if exists (select 1 from unnest(p_member_ids) x(id) left join members m on m.id = x.id
              where m.id is null or not is_branch_staff(m.branch_id)) then
    raise exception 'NOT_AUTHORIZED: every member must be in your branch' using errcode = '42501';
  end if;

  select count(distinct x.id) into v_total from unnest(p_member_ids) x(id);
  for r in
    select distinct m.id, m.branch_id, m.linked_profile_id
      from members m
     where m.id = any (p_member_ids)
       and exists (select 1 from push_tokens t where t.profile_id = m.linked_profile_id and t.is_active)
  loop
    insert into notifications (profile_id, type, title, body, data)
    values (r.linked_profile_id, 'system', v_title, v_body, jsonb_build_object('member_id', r.id, 'source', 'members_list'));
    insert into member_contact_log (member_id, branch_id, channel, template_key, message_text, sent_by)
    values (r.id, r.branch_id, 'push', 'notification', v_title || E'\n' || v_body, auth.uid());
    v_reached := v_reached + 1;
  end loop;

  perform log_audit_event('notify_members', 'member_contact_log', null, null,
    jsonb_build_object('total', v_total, 'reached', v_reached, 'title', v_title),
    jsonb_build_object('member_ids', to_jsonb(p_member_ids)));
  return query select v_total, v_reached;
end;
$$;

create or replace function public.save_member_segment(p_name text, p_filters jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_role text := auth_role();
  v_branch uuid;
  v_id uuid;
begin
  if v_role is null or v_role not in ('branch_manager', 'super_admin', 'sales_employee', 'reception') then
    raise exception 'NOT_AUTHORIZED: staff only' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_name, '')), '') is null or char_length(btrim(p_name)) > 80 then
    raise exception 'INVALID_SEGMENT: name it (up to 80 characters)' using errcode = '22023';
  end if;
  if p_filters is null or jsonb_typeof(p_filters) <> 'object' or pg_column_size(p_filters) >= 4000 then
    raise exception 'INVALID_SEGMENT: the filters are not valid' using errcode = '22023';
  end if;
  select p.branch_id into v_branch from profiles p where p.id = auth.uid();
  insert into saved_member_segments (branch_id, owner_id, name, filters)
  values (v_branch, auth.uid(), btrim(p_name), p_filters)
  on conflict (owner_id, name) do update set filters = excluded.filters
  returning id into v_id;
  perform log_audit_event('save_member_segment', 'saved_member_segments', v_id, null,
    jsonb_build_object('name', btrim(p_name), 'filters', p_filters), '{}'::jsonb);
  return v_id;
end;
$$;

create or replace function public.delete_member_segment(p_segment_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_seg saved_member_segments%rowtype;
begin
  select * into v_seg from saved_member_segments where id = p_segment_id;
  if not found then
    raise exception 'SEGMENT_NOT_FOUND: segment not found' using errcode = 'P0002';
  end if;
  if v_seg.owner_id <> auth.uid() and not is_super_admin()
     and not (auth_role() = 'branch_manager' and is_branch_staff(v_seg.branch_id)) then
    raise exception 'NOT_AUTHORIZED: you cannot delete this segment' using errcode = '42501';
  end if;
  delete from saved_member_segments where id = p_segment_id;
  perform log_audit_event('delete_member_segment', 'saved_member_segments', p_segment_id,
    jsonb_build_object('name', v_seg.name, 'filters', v_seg.filters), null, '{}'::jsonb);
end;
$$;

revoke execute on function public.log_member_contact(uuid, text, text, text, uuid) from public, anon;
revoke execute on function public.member_push_reach(uuid[]) from public, anon;
revoke execute on function public.notify_members(uuid[], text, text) from public, anon;
revoke execute on function public.save_member_segment(text, jsonb) from public, anon;
revoke execute on function public.delete_member_segment(uuid) from public, anon;
revoke execute on function public.can_message_members_in_bulk() from public, anon;
grant execute on function public.log_member_contact(uuid, text, text, text, uuid) to authenticated, service_role;
grant execute on function public.member_push_reach(uuid[]) to authenticated, service_role;
grant execute on function public.notify_members(uuid[], text, text) to authenticated, service_role;
grant execute on function public.save_member_segment(text, jsonb) to authenticated, service_role;
grant execute on function public.delete_member_segment(uuid) to authenticated, service_role;
grant execute on function public.can_message_members_in_bulk() to authenticated, service_role;
grant select on public.member_contact_log, public.saved_member_segments to authenticated;
