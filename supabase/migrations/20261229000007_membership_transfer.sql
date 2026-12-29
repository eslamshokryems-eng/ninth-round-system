-- Transfer a membership to another person: the remaining days move to the receiver, for a fee, with an audit trail.
--
--   * membership_status gains 'transferred'. memberships gains transferred_to_membership_id, transferred_from_membership_id
--     and transferred_to_member_id (so the members list can link the receiver without a second lookup).
--   * membership_transfer_settings per branch: allowed (default yes), minimum days left (default 14), standard fee (default 0).
--   * preview_membership_transfer(): days left, paid days left, bonus days left, the receiver's end date, the fee, and
--     the reason a transfer is not possible right now (if any). Staff of the branch, not coaches.
--   * transfer_membership(): branch_manager / super_admin run a transfer at once. The old membership ends today with
--     status 'transferred'; the receiver (an existing member, or a new one created here) gets a new membership of the
--     same package and program starting today with exactly the days left (paid days only unless bonus is included).
--     Freeze and guest-pass allowances are not carried. The fee is the new membership's price and is paid in full now
--     (split payments allowed), so it shows on Payments / Receipts and in the day's totals.
--   * Reception (and sales) start a request with request_membership_transfer(); a branch manager or super admin
--     approves it (which runs the transfer) or rejects it.
--   * Every write is logged with log_audit_event().
-- Rollback: supabase/rollback/membership_transfer_rollback.sql

alter type public.membership_status add value if not exists 'transferred';

alter table public.memberships
  add column transferred_to_membership_id uuid references public.memberships (id) on delete set null,
  add column transferred_from_membership_id uuid references public.memberships (id) on delete set null,
  add column transferred_to_member_id uuid references public.members (id) on delete set null;

create table public.membership_transfer_settings (
  branch_id uuid primary key references public.branches (id) on delete cascade,
  allowed boolean not null default true,
  min_days_left integer not null default 14 check (min_days_left between 0 and 365),
  fee numeric(10, 2) not null default 0 check (fee >= 0),
  updated_by uuid references public.profiles (id),
  updated_at timestamptz not null default now()
);
alter table public.membership_transfer_settings enable row level security;
create policy "branch staff read transfer settings" on public.membership_transfer_settings
  for select using (public.is_branch_staff(branch_id));

create table public.membership_transfer_requests (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references public.branches (id),
  from_membership_id uuid not null references public.memberships (id) on delete cascade,
  to_member_id uuid references public.members (id) on delete set null,
  new_member jsonb,
  include_bonus boolean not null default false,
  reason text not null check (char_length(btrim(reason)) between 3 and 500),
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_by uuid not null references public.profiles (id) default auth.uid(),
  requested_at timestamptz not null default now(),
  decided_by uuid references public.profiles (id),
  decided_at timestamptz,
  decision_note text,
  result_membership_id uuid references public.memberships (id) on delete set null,
  check (to_member_id is not null or new_member is not null)
);
create unique index membership_transfer_one_pending on public.membership_transfer_requests (from_membership_id) where status = 'pending';
alter table public.membership_transfer_requests enable row level security;
create policy "branch staff read transfer requests" on public.membership_transfer_requests
  for select using (public.is_branch_staff(branch_id) and public.auth_role() <> 'coach');

-- Settings with defaults when the branch has no row.
create or replace function public.transfer_settings_for(p_branch_id uuid)
returns table (allowed boolean, min_days_left integer, fee numeric)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  return query
  select coalesce(s.allowed, true), coalesce(s.min_days_left, 14), coalesce(s.fee, 0::numeric)
    from (select 1) one
    left join membership_transfer_settings s on s.branch_id = p_branch_id;
end;
$$;

create or replace function public.preview_membership_transfer(p_membership_id uuid, p_include_bonus boolean default false)
returns table (
  membership_id uuid, member_id uuid, member_name text, days_left integer, paid_days_left integer, bonus_days_left integer,
  transfer_days integer, new_start_date date, new_end_date date, fee numeric, allowed boolean, min_days_left integer,
  problem text
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_ms memberships%rowtype;
  v_today date := cairo_today();
  v_start date;
  v_total int;
  v_paid int;
  v_days int;
  v_set record;
  v_problem text;
  v_name text;
begin
  select * into v_ms from memberships where id = p_membership_id;
  if not found then
    raise exception 'MEMBERSHIP_NOT_FOUND: membership not found' using errcode = 'P0002';
  end if;
  if not is_branch_staff(v_ms.branch_id) or auth_role() = 'coach' then
    raise exception 'NOT_AUTHORIZED: you cannot see this membership' using errcode = '42501';
  end if;
  select * into v_set from transfer_settings_for(v_ms.branch_id);
  select full_name into v_name from members where id = v_ms.member_id;

  v_start := greatest(v_ms.start_date, v_today);
  v_total := greatest(0, v_ms.end_date - v_start);
  v_paid := greatest(0, (v_ms.end_date - coalesce(v_ms.bonus_days, 0)) - v_start);
  v_days := case when p_include_bonus then v_total else v_paid end;

  if v_ms.status::text <> 'active' then
    v_problem := 'NOT_ACTIVE: only an active membership can be transferred';
  elsif not v_set.allowed then
    v_problem := 'TRANSFERS_OFF: this branch does not allow transfers';
  elsif exists (select 1 from membership_freezes f where f.membership_id = v_ms.id and f.cancelled_at is null
                   and (f.end_date is null or f.end_date > v_today)) then
    v_problem := 'FREEZE_OPEN: end or cancel the freeze first';
  elsif v_days <= 0 then
    v_problem := 'NOTHING_LEFT: no days left to transfer';
  elsif v_days < v_set.min_days_left then
    v_problem := 'TOO_FEW_DAYS: at least ' || v_set.min_days_left || ' days must be left';
  end if;

  return query select v_ms.id, v_ms.member_id, v_name, v_total, v_paid, v_total - v_paid, v_days, v_today,
                      v_today + v_days, v_set.fee, v_set.allowed, v_set.min_days_left, v_problem;
end;
$$;

-- The transfer itself. Not exposed through the API; transfer_membership() and approve_membership_transfer() call it.
create or replace function ninth_private.run_membership_transfer(
  p_membership_id uuid, p_to_member_id uuid, p_new_member jsonb, p_include_bonus boolean, p_fee numeric,
  p_payments jsonb, p_reason text, p_request_id uuid
)
returns table (new_membership_id uuid, receiver_member_id uuid, start_date date, end_date date, transfer_days integer,
               receipt_number text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ms memberships%rowtype;
  v_pre record;
  v_receiver members%rowtype;
  v_receiver_id uuid;
  v_new_id uuid;
  v_receipt text;
  v_paid numeric;
  v_phone text;
  v_old_name text;
  v_bonus int;
begin
  if auth_role() not in ('branch_manager', 'super_admin') then
    raise exception 'NOT_AUTHORIZED: only a branch manager or super admin can transfer a membership' using errcode = '42501';
  end if;
  select * into v_ms from memberships where id = p_membership_id for update;
  if not found then
    raise exception 'MEMBERSHIP_NOT_FOUND: membership not found' using errcode = 'P0002';
  end if;
  if not is_branch_staff(v_ms.branch_id) then
    raise exception 'NOT_AUTHORIZED: this membership is in another branch' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null or char_length(btrim(p_reason)) < 3 then
    raise exception 'REASON_REQUIRED: write why the membership is transferred' using errcode = '22023';
  end if;

  select * into v_pre from preview_membership_transfer(p_membership_id, coalesce(p_include_bonus, false));
  if v_pre.problem is not null then
    raise exception '%', v_pre.problem using errcode = '22023';
  end if;

  -- fee and payments: paid in full now
  if p_fee is null or p_fee < 0 or round(p_fee, 2) <> p_fee then
    raise exception 'INVALID_FEE: the fee must be 0 or more' using errcode = '22023';
  end if;
  if p_fee = 0 then
    if p_payments is not null and jsonb_typeof(p_payments) = 'array' and jsonb_array_length(p_payments) > 0 then
      raise exception 'INVALID_PAYMENTS: no payment for a free transfer' using errcode = '22023';
    end if;
  else
    v_paid := sale_payments_total(p_payments, p_fee);
    if v_paid is null or v_paid <> p_fee then
      raise exception 'FEE_NOT_PAID: the payments must add up to the fee (%)', p_fee using errcode = '22023';
    end if;
  end if;

  -- receiver
  if p_to_member_id is not null then
    select * into v_receiver from members where id = p_to_member_id;
    if not found or v_receiver.branch_id <> v_ms.branch_id then
      raise exception 'INVALID_RECEIVER: the receiver must be a member of this branch' using errcode = '22023';
    end if;
    if v_receiver.id = v_ms.member_id then
      raise exception 'INVALID_RECEIVER: a member cannot transfer to themselves' using errcode = '22023';
    end if;
    if exists (select 1 from memberships x where x.member_id = v_receiver.id and x.status::text = 'active'
                  and x.end_date >= cairo_today()) then
      raise exception 'RECEIVER_HAS_ACTIVE: the receiver already has an active membership' using errcode = '22023';
    end if;
    v_receiver_id := v_receiver.id;
  elsif p_new_member is not null then
    if nullif(btrim(coalesce(p_new_member->>'full_name', '')), '') is null then
      raise exception 'INVALID_RECEIVER: write the new member''s name' using errcode = '22023';
    end if;
    if normalize_eg_mobile(p_new_member->>'phone') is null then
      raise exception 'INVALID_PHONE: enter an Egyptian mobile number (11 digits starting 01)' using errcode = '22023';
    end if;
    v_phone := '0' || right(normalize_eg_mobile(p_new_member->>'phone'), 10);
    if exists (select 1 from members m where m.phone = v_phone) then
      raise exception 'PHONE_ALREADY_REGISTERED: this phone number is already a member; pick them instead' using errcode = '23505';
    end if;
    insert into members (branch_id, full_name, phone, gender, created_by, referral_source, referred_by_member_id)
    values (v_ms.branch_id, btrim(p_new_member->>'full_name'), v_phone,
            coalesce(nullif(p_new_member->>'gender', ''), 'unspecified')::gender, auth.uid(), 'friend', v_ms.member_id)
    returning id into v_receiver_id;
  else
    raise exception 'INVALID_RECEIVER: choose the receiver' using errcode = '22023';
  end if;

  select full_name into v_old_name from members where id = v_ms.member_id;
  v_receipt := next_receipt_number(v_ms.branch_id);
  v_bonus := case when coalesce(p_include_bonus, false) then v_pre.bonus_days_left else 0 end;

  insert into memberships (
    member_id, branch_id, membership_type_id, receipt_number, price, discount, start_date, end_date, payment_method,
    notes, program_type, sold_by, created_by, bonus_days, receipt_number_auto, payment_status, tracks_balance,
    transferred_from_membership_id
  )
  values (
    v_receiver_id, v_ms.branch_id, v_ms.membership_type_id, v_receipt, p_fee, 0, v_pre.new_start_date, v_pre.new_end_date,
    sale_main_method(p_payments, 'cash'),
    'Transferred from ' || coalesce(v_old_name, 'member') || ' (' || v_ms.membership_number || ')',
    v_ms.program_type, auth.uid(), auth.uid(), v_bonus, true,
    case when p_fee = 0 then 'paid'::membership_payment_status else payment_status_for(v_paid, p_fee) end, false,
    v_ms.id
  )
  returning id into v_new_id;

  -- Not carried: freeze and guest-pass allowances (the insert guards copy the package's; the receiver starts at 0).
  update memberships set freeze_days_allowed = 0, freeze_times_allowed = 0, guest_passes_total = 0 where id = v_new_id;

  if p_fee > 0 then
    perform ninth_private.sale_insert_payments(v_new_id, p_payments);
  end if;

  update memberships
     set status = 'transferred', end_date = v_pre.new_start_date,
         transferred_to_membership_id = v_new_id, transferred_to_member_id = v_receiver_id
   where id = v_ms.id;

  delete from membership_alerts a where a.membership_id = v_ms.id and not a.is_acknowledged;

  perform log_audit_event('membership_transfer', 'membership', v_ms.id,
    jsonb_build_object('status', v_ms.status, 'end_date', v_ms.end_date, 'member_id', v_ms.member_id),
    jsonb_build_object('status', 'transferred', 'end_date', v_pre.new_start_date, 'new_membership_id', v_new_id,
                       'receiver_member_id', v_receiver_id, 'transfer_days', v_pre.transfer_days,
                       'new_end_date', v_pre.new_end_date, 'fee', p_fee, 'receipt_number', v_receipt,
                       'include_bonus', coalesce(p_include_bonus, false), 'new_member', p_new_member is not null),
    jsonb_build_object('reason', btrim(p_reason), 'request_id', p_request_id));

  return query select v_new_id, v_receiver_id, v_pre.new_start_date, v_pre.new_end_date, v_pre.transfer_days, v_receipt;
end;
$$;
revoke execute on function ninth_private.run_membership_transfer(uuid, uuid, jsonb, boolean, numeric, jsonb, text, uuid) from public, anon;
grant execute on function ninth_private.run_membership_transfer(uuid, uuid, jsonb, boolean, numeric, jsonb, text, uuid) to authenticated, service_role;

create or replace function public.transfer_membership(
  p_membership_id uuid, p_to_member_id uuid default null, p_new_member jsonb default null,
  p_include_bonus boolean default false, p_fee numeric default 0, p_payments jsonb default null, p_reason text default null
)
returns table (new_membership_id uuid, receiver_member_id uuid, start_date date, end_date date, transfer_days integer,
               receipt_number text)
language plpgsql
security definer
set search_path = public
as $$
begin
  if exists (select 1 from membership_transfer_requests r where r.from_membership_id = p_membership_id and r.status = 'pending') then
    raise exception 'REQUEST_PENDING: a transfer request is waiting for this membership; approve or reject it' using errcode = '22023';
  end if;
  return query select * from ninth_private.run_membership_transfer(p_membership_id, p_to_member_id, p_new_member,
    p_include_bonus, p_fee, p_payments, p_reason, null);
end;
$$;

create or replace function public.request_membership_transfer(
  p_membership_id uuid, p_to_member_id uuid default null, p_new_member jsonb default null,
  p_include_bonus boolean default false, p_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ms memberships%rowtype;
  v_pre record;
  v_id uuid;
begin
  select * into v_ms from memberships where id = p_membership_id;
  if not found then
    raise exception 'MEMBERSHIP_NOT_FOUND: membership not found' using errcode = 'P0002';
  end if;
  if not is_branch_staff(v_ms.branch_id) or auth_role() not in ('reception', 'sales_employee', 'branch_manager', 'super_admin') then
    raise exception 'NOT_AUTHORIZED: you cannot request a transfer here' using errcode = '42501';
  end if;
  if nullif(btrim(coalesce(p_reason, '')), '') is null or char_length(btrim(p_reason)) < 3 then
    raise exception 'REASON_REQUIRED: write why the membership is transferred' using errcode = '22023';
  end if;
  if p_to_member_id is null and p_new_member is null then
    raise exception 'INVALID_RECEIVER: choose the receiver' using errcode = '22023';
  end if;
  if p_to_member_id is not null and not exists (select 1 from members m where m.id = p_to_member_id and m.branch_id = v_ms.branch_id and m.id <> v_ms.member_id) then
    raise exception 'INVALID_RECEIVER: the receiver must be another member of this branch' using errcode = '22023';
  end if;
  select * into v_pre from preview_membership_transfer(p_membership_id, coalesce(p_include_bonus, false));
  if v_pre.problem is not null then
    raise exception '%', v_pre.problem using errcode = '22023';
  end if;
  if exists (select 1 from membership_transfer_requests r where r.from_membership_id = p_membership_id and r.status = 'pending') then
    raise exception 'REQUEST_PENDING: a transfer request is already waiting for this membership' using errcode = '22023';
  end if;

  insert into membership_transfer_requests (branch_id, from_membership_id, to_member_id, new_member, include_bonus, reason, requested_by)
  values (v_ms.branch_id, p_membership_id, p_to_member_id, p_new_member, coalesce(p_include_bonus, false), btrim(p_reason), auth.uid())
  returning id into v_id;

  perform log_audit_event('membership_transfer_request', 'membership_transfer_requests', v_id, null,
    jsonb_build_object('membership_id', p_membership_id, 'to_member_id', p_to_member_id,
                       'new_member', p_new_member is not null, 'transfer_days', v_pre.transfer_days),
    jsonb_build_object('reason', btrim(p_reason)));
  return v_id;
end;
$$;

create or replace function public.approve_membership_transfer(p_request_id uuid, p_fee numeric default null, p_payments jsonb default null)
returns table (new_membership_id uuid, receiver_member_id uuid, start_date date, end_date date, transfer_days integer,
               receipt_number text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req membership_transfer_requests%rowtype;
  v_result record;
  v_fee numeric;
begin
  select * into v_req from membership_transfer_requests where id = p_request_id for update;
  if not found then
    raise exception 'REQUEST_NOT_FOUND: transfer request not found' using errcode = 'P0002';
  end if;
  if auth_role() not in ('branch_manager', 'super_admin') or not is_branch_staff(v_req.branch_id) then
    raise exception 'NOT_AUTHORIZED: only a branch manager or super admin can approve a transfer' using errcode = '42501';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'REQUEST_CLOSED: this request was already %', v_req.status using errcode = '22023';
  end if;
  v_fee := coalesce(p_fee, (select s.fee from transfer_settings_for(v_req.branch_id) s));

  select * into v_result from ninth_private.run_membership_transfer(v_req.from_membership_id, v_req.to_member_id,
    v_req.new_member, v_req.include_bonus, v_fee, p_payments, v_req.reason, v_req.id);

  update membership_transfer_requests
     set status = 'approved', decided_by = auth.uid(), decided_at = now(), result_membership_id = v_result.new_membership_id
   where id = v_req.id;

  return query select v_result.new_membership_id, v_result.receiver_member_id, v_result.start_date, v_result.end_date,
                      v_result.transfer_days, v_result.receipt_number;
end;
$$;

create or replace function public.reject_membership_transfer(p_request_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req membership_transfer_requests%rowtype;
begin
  select * into v_req from membership_transfer_requests where id = p_request_id for update;
  if not found then
    raise exception 'REQUEST_NOT_FOUND: transfer request not found' using errcode = 'P0002';
  end if;
  if auth_role() not in ('branch_manager', 'super_admin') or not is_branch_staff(v_req.branch_id) then
    raise exception 'NOT_AUTHORIZED: only a branch manager or super admin can reject a transfer' using errcode = '42501';
  end if;
  if v_req.status <> 'pending' then
    raise exception 'REQUEST_CLOSED: this request was already %', v_req.status using errcode = '22023';
  end if;
  update membership_transfer_requests
     set status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = nullif(btrim(coalesce(p_note, '')), '')
   where id = p_request_id;
  perform log_audit_event('membership_transfer_reject', 'membership_transfer_requests', p_request_id,
    jsonb_build_object('status', 'pending'), jsonb_build_object('status', 'rejected'),
    jsonb_build_object('note', p_note, 'membership_id', v_req.from_membership_id));
end;
$$;

create or replace function public.set_membership_transfer_settings(
  p_branch_id uuid, p_allowed boolean, p_min_days_left integer, p_fee numeric
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_before jsonb;
begin
  if auth_role() not in ('branch_manager', 'super_admin') or not is_branch_staff(p_branch_id) then
    raise exception 'NOT_AUTHORIZED: only a branch manager or super admin can change transfer settings' using errcode = '42501';
  end if;
  if p_allowed is null or p_min_days_left is null or p_min_days_left not between 0 and 365 or p_fee is null or p_fee < 0 then
    raise exception 'INVALID_SETTINGS: check the settings' using errcode = '22023';
  end if;
  select to_jsonb(s) - 'updated_at' - 'updated_by' into v_before from membership_transfer_settings s where s.branch_id = p_branch_id;
  insert into membership_transfer_settings (branch_id, allowed, min_days_left, fee, updated_by, updated_at)
  values (p_branch_id, p_allowed, p_min_days_left, round(p_fee, 2), auth.uid(), now())
  on conflict (branch_id) do update
    set allowed = excluded.allowed, min_days_left = excluded.min_days_left, fee = excluded.fee,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  perform log_audit_event('membership_transfer_settings', 'membership_transfer_settings', p_branch_id, v_before,
    jsonb_build_object('allowed', p_allowed, 'min_days_left', p_min_days_left, 'fee', round(p_fee, 2)), '{}'::jsonb);
end;
$$;

revoke execute on function public.transfer_settings_for(uuid) from public, anon;
revoke execute on function public.preview_membership_transfer(uuid, boolean) from public, anon;
revoke execute on function public.transfer_membership(uuid, uuid, jsonb, boolean, numeric, jsonb, text) from public, anon;
revoke execute on function public.request_membership_transfer(uuid, uuid, jsonb, boolean, text) from public, anon;
revoke execute on function public.approve_membership_transfer(uuid, numeric, jsonb) from public, anon;
revoke execute on function public.reject_membership_transfer(uuid, text) from public, anon;
revoke execute on function public.set_membership_transfer_settings(uuid, boolean, integer, numeric) from public, anon;
grant execute on function public.transfer_settings_for(uuid) to authenticated, service_role;
grant execute on function public.preview_membership_transfer(uuid, boolean) to authenticated, service_role;
grant execute on function public.transfer_membership(uuid, uuid, jsonb, boolean, numeric, jsonb, text) to authenticated, service_role;
grant execute on function public.request_membership_transfer(uuid, uuid, jsonb, boolean, text) to authenticated, service_role;
grant execute on function public.approve_membership_transfer(uuid, numeric, jsonb) to authenticated, service_role;
grant execute on function public.reject_membership_transfer(uuid, text) to authenticated, service_role;
grant execute on function public.set_membership_transfer_settings(uuid, boolean, integer, numeric) to authenticated, service_role;
grant select on public.membership_transfer_settings, public.membership_transfer_requests to authenticated;
