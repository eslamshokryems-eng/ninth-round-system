-- Where every member came from: referral source on members + "Members by source" report.
--
--   * members.referral_source / referral_detail / referred_by_member_id. Old members stay null ("Unknown").
--   * register_membership() gains p_referral_source, p_referral_detail, p_referred_by_member_id. The sale form
--     (any call with sale terms) must give a source, and social media must name the platform. Calls without sale
--     terms keep working as before. The previous body moves unchanged to ninth_private.register_membership_core.
--   * A converted lead hands its source to the new member (trigger on leads.converted_member_id); a lead that came
--     from a guest visit becomes 'guest_visit' with the host member as referrer.
--   * set_member_referral_source(): staff of the member's branch (not coaches) set or correct it later.
--   * members_by_source_report(): per month and source, new members, memberships sold, sold value, average price,
--     money collected (same rows and dates as Payments / Receipts) and renewals after the first membership.
--     super_admin: any or all branches; branch_manager: own branch; sales_employee: own branch, own sales only.
--   * Every write is logged with log_audit_event().
-- Rollback: supabase/rollback/member_referral_source_rollback.sql

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
alter table public.members
  add column referral_source text
    constraint members_referral_source_check
    check (referral_source in ('social_media', 'friend', 'walk_in', 'phone_call', 'website', 'guest_visit', 'other')),
  add column referral_detail text
    constraint members_referral_detail_length check (char_length(referral_detail) <= 120),
  add column referred_by_member_id uuid references public.members (id) on delete set null,
  add constraint members_referred_by_not_self check (referred_by_member_id is distinct from id);

create index members_referral_source_idx on public.members (branch_id, referral_source);

-- ---------------------------------------------------------------------------
-- Validation (shared by register and set)
-- ---------------------------------------------------------------------------
create or replace function public.clean_referral_detail(p_source text, p_detail text)
returns text
language plpgsql
immutable
set search_path = public
as $$
declare
  v_detail text := nullif(btrim(coalesce(p_detail, '')), '');
begin
  if p_source is null then
    raise exception 'REFERRAL_SOURCE_REQUIRED: choose how the member heard about us' using errcode = '22023';
  end if;
  if p_source not in ('social_media', 'friend', 'walk_in', 'phone_call', 'website', 'guest_visit', 'other') then
    raise exception 'INVALID_REFERRAL_SOURCE: unknown source %', p_source using errcode = '22023';
  end if;
  if p_source = 'social_media' then
    if v_detail is null then
      raise exception 'REFERRAL_PLATFORM_REQUIRED: choose which platform' using errcode = '22023';
    end if;
    v_detail := lower(v_detail);
  end if;
  if char_length(v_detail) > 120 then
    raise exception 'INVALID_REFERRAL_SOURCE: the detail is too long' using errcode = '22023';
  end if;
  return v_detail;
end;
$$;

-- Writes the source on a member this transaction just created. Not exposed through the API (schema ninth_private).
create or replace function ninth_private.set_new_member_referral(
  p_member_id uuid, p_source text, p_detail text, p_referred_by uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_referred_by is not null and not exists (
    select 1 from members r join members m on m.id = p_member_id where r.id = p_referred_by and r.branch_id = m.branch_id
  ) then
    raise exception 'INVALID_REFERRER: the referring member is not in this branch' using errcode = '22023';
  end if;
  update members
     set referral_source = p_source, referral_detail = p_detail, referred_by_member_id = p_referred_by
   where id = p_member_id and created_at = now() and referral_source is null;
end;
$$;
revoke execute on function ninth_private.set_new_member_referral(uuid, text, text, uuid) from public, anon;
grant execute on function ninth_private.set_new_member_referral(uuid, text, text, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- register_membership: keep the body, add the source
-- ---------------------------------------------------------------------------
alter function public.register_membership(uuid, text, text, public.gender, date, text, uuid, text, numeric, numeric, date,
  public.membership_payment_method, text, text, text, text, text, uuid, integer, public.program_type, uuid,
  jsonb, integer, integer, integer, integer, text, numeric, text, text)
  rename to register_membership_core;
alter function public.register_membership_core(uuid, text, text, public.gender, date, text, uuid, text, numeric, numeric,
  date, public.membership_payment_method, text, text, text, text, text, uuid, integer, public.program_type, uuid,
  jsonb, integer, integer, integer, integer, text, numeric, text, text)
  set schema ninth_private;

create function public.register_membership(
  p_branch_id uuid, p_full_name text, p_phone text, p_gender public.gender, p_date_of_birth date, p_national_id text,
  p_membership_type_id uuid, p_receipt_number text, p_price numeric, p_discount numeric, p_start_date date,
  p_payment_method public.membership_payment_method, p_notes text,
  p_address text default null, p_emergency_contact_name text default null, p_emergency_contact_phone text default null,
  p_photo_url text default null, p_coach_id uuid default null, p_session_count integer default null,
  p_program_type public.program_type default null, p_sold_by uuid default null,
  p_payments jsonb default null, p_duration_months integer default null, p_extra_days integer default null,
  p_bonus_months integer default null, p_bonus_days integer default null, p_discount_type text default null,
  p_discount_value numeric default null, p_receipt_reason text default null, p_phone_2 text default null,
  p_referral_source text default null, p_referral_detail text default null, p_referred_by_member_id uuid default null
)
returns table (member_id uuid, membership_id uuid, membership_number text, member_qr_code text)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_new boolean := p_payments is not null or p_duration_months is not null or p_extra_days is not null
                   or p_bonus_months is not null or p_bonus_days is not null or p_discount_type is not null;
  v_detail text;
  v_row record;
begin
  if v_new or p_referral_source is not null then
    v_detail := clean_referral_detail(p_referral_source, p_referral_detail);
  end if;

  select * into v_row from ninth_private.register_membership_core(
    p_branch_id, p_full_name, p_phone, p_gender, p_date_of_birth, p_national_id, p_membership_type_id, p_receipt_number,
    p_price, p_discount, p_start_date, p_payment_method, p_notes, p_address, p_emergency_contact_name,
    p_emergency_contact_phone, p_photo_url, p_coach_id, p_session_count, p_program_type, p_sold_by,
    p_payments, p_duration_months, p_extra_days, p_bonus_months, p_bonus_days, p_discount_type, p_discount_value,
    p_receipt_reason, p_phone_2);

  if p_referral_source is not null then
    perform ninth_private.set_new_member_referral(v_row.member_id, p_referral_source, v_detail, p_referred_by_member_id);
    perform log_audit_event('member_referral_source', 'member', v_row.member_id, null,
      jsonb_build_object('referral_source', p_referral_source, 'referral_detail', v_detail,
                         'referred_by_member_id', p_referred_by_member_id),
      jsonb_build_object('via', 'register_membership'));
  end if;

  return query select v_row.member_id, v_row.membership_id, v_row.membership_number, v_row.member_qr_code;
end;
$$;
revoke execute on function public.register_membership(uuid, text, text, public.gender, date, text, uuid, text, numeric,
  numeric, date, public.membership_payment_method, text, text, text, text, text, uuid, integer, public.program_type, uuid,
  jsonb, integer, integer, integer, integer, text, numeric, text, text, text, text, uuid) from public, anon;
grant execute on function public.register_membership(uuid, text, text, public.gender, date, text, uuid, text, numeric,
  numeric, date, public.membership_payment_method, text, text, text, text, text, uuid, integer, public.program_type, uuid,
  jsonb, integer, integer, integer, integer, text, numeric, text, text, text, text, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Converted lead -> member keeps the lead's source
-- ---------------------------------------------------------------------------
create or replace function public.lead_referral_source(p_source public.lead_source)
returns table (referral_source text, referral_detail text)
language sql
immutable
set search_path = public
as $$
  select case p_source
           when 'walk_in' then 'walk_in'
           when 'phone' then 'phone_call'
           when 'facebook' then 'social_media'
           when 'instagram' then 'social_media'
           when 'referral' then 'friend'
           when 'website' then 'website'
           else 'other'
         end,
         case p_source when 'facebook' then 'facebook' when 'instagram' then 'instagram' else null end;
$$;

create or replace function public.trg_copy_lead_referral_source()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_source text;
  v_detail text;
  v_referrer uuid := new.referred_by_member_id;
begin
  if new.converted_member_id is null or old.converted_member_id is not distinct from new.converted_member_id then
    return new;
  end if;

  if v_referrer is null then
    select gv.host_member_id into v_referrer
      from guest_visits gv where gv.lead_id = new.id and gv.host_member_id is not null
     order by gv.visited_at desc limit 1;
  end if;

  if v_referrer is not null or exists (select 1 from guest_visits gv where gv.lead_id = new.id) then
    v_source := 'guest_visit';
    v_detail := null;
  else
    select l.referral_source, l.referral_detail into v_source, v_detail from lead_referral_source(new.source) l;
  end if;

  update members
     set referral_source = v_source, referral_detail = v_detail,
         referred_by_member_id = case when v_referrer = new.converted_member_id then null else v_referrer end
   where id = new.converted_member_id and referral_source is null;

  if found then
    perform log_audit_event('member_referral_source', 'member', new.converted_member_id, null,
      jsonb_build_object('referral_source', v_source, 'referral_detail', v_detail, 'referred_by_member_id', v_referrer),
      jsonb_build_object('via', 'convert_lead', 'lead_id', new.id, 'lead_source', new.source));
  end if;
  return new;
end;
$$;

create trigger trg_copy_lead_referral_source
  after update of converted_member_id on public.leads
  for each row execute function public.trg_copy_lead_referral_source();

-- ---------------------------------------------------------------------------
-- Set or correct a member's source later
-- ---------------------------------------------------------------------------
create or replace function public.set_member_referral_source(
  p_member_id uuid, p_referral_source text, p_referral_detail text default null, p_referred_by_member_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_member members%rowtype;
  v_detail text;
begin
  select * into v_member from members where id = p_member_id;
  if not found then
    raise exception 'MEMBER_NOT_FOUND: member not found' using errcode = 'P0002';
  end if;
  if not is_branch_staff(v_member.branch_id) or auth_role() = 'coach' then
    raise exception 'NOT_AUTHORIZED: you cannot change this member' using errcode = '42501';
  end if;
  v_detail := clean_referral_detail(p_referral_source, p_referral_detail);
  if p_referred_by_member_id = p_member_id then
    raise exception 'INVALID_REFERRER: a member cannot refer themselves' using errcode = '22023';
  end if;
  if p_referred_by_member_id is not null and not exists (
    select 1 from members r where r.id = p_referred_by_member_id and r.branch_id = v_member.branch_id
  ) then
    raise exception 'INVALID_REFERRER: the referring member is not in this branch' using errcode = '22023';
  end if;

  update members
     set referral_source = p_referral_source, referral_detail = v_detail, referred_by_member_id = p_referred_by_member_id
   where id = p_member_id;

  perform log_audit_event('member_referral_source', 'member', p_member_id,
    jsonb_build_object('referral_source', v_member.referral_source, 'referral_detail', v_member.referral_detail,
                       'referred_by_member_id', v_member.referred_by_member_id),
    jsonb_build_object('referral_source', p_referral_source, 'referral_detail', v_detail,
                       'referred_by_member_id', p_referred_by_member_id),
    jsonb_build_object('via', 'set_member_referral_source'));
end;
$$;
revoke execute on function public.set_member_referral_source(uuid, text, text, uuid) from public, anon;
grant execute on function public.set_member_referral_source(uuid, text, text, uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Report: members by source, per month
-- ---------------------------------------------------------------------------
create or replace function public.members_by_source_report(
  p_from date, p_to date, p_branch_id uuid default null, p_program_type public.program_type default null
)
returns table (
  month date, referral_source text, new_members integer, memberships_sold integer, sold_value numeric,
  average_price numeric, collected numeric, renewed integer, renewal_rate numeric
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_role text := auth_role();
  v_branch uuid;
  v_seller uuid;
begin
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 731 then
    raise exception 'INVALID_RANGE: choose a date range of up to two years' using errcode = '22023';
  end if;

  if v_role = 'super_admin' then
    v_branch := p_branch_id;
  elsif v_role in ('branch_manager', 'sales_employee') then
    select p.branch_id into v_branch from profiles p where p.id = auth.uid() and p.is_active;
    if v_branch is null or (p_branch_id is not null and p_branch_id <> v_branch) then
      raise exception 'NOT_AUTHORIZED: you can only see your own branch' using errcode = '42501';
    end if;
    if v_role = 'sales_employee' then
      v_seller := auth.uid();
    end if;
  else
    raise exception 'NOT_AUTHORIZED: this report is for managers and sales' using errcode = '42501';
  end if;

  return query
  with scoped as (
    select ms.id, ms.member_id, ms.final_price,
           (ms.created_at at time zone 'Africa/Cairo')::date as sold_day,
           coalesce(mb.referral_source, 'unknown') as src
      from memberships ms
      join members mb on mb.id = ms.member_id
     where (v_branch is null or ms.branch_id = v_branch)
       and (p_program_type is null or ms.program_type = p_program_type)
       and (v_seller is null or ms.sold_by = v_seller)
  ),
  firsts as (
    select distinct on (ms.member_id) ms.member_id, (ms.created_at at time zone 'Africa/Cairo')::date as first_day
      from memberships ms
      join members mb on mb.id = ms.member_id
     where (v_branch is null or mb.branch_id = v_branch)
     order by ms.member_id, ms.created_at, ms.id
  ),
  sold as (
    select date_trunc('month', s.sold_day)::date as m, s.src, count(*)::int as n, sum(s.final_price) as value
      from scoped s where s.sold_day between p_from and p_to
     group by 1, 2
  ),
  newm as (
    select date_trunc('month', f.first_day)::date as m, s.src,
           count(distinct f.member_id)::int as n,
           count(distinct f.member_id) filter (
             where (select count(*) from memberships x where x.member_id = f.member_id) > 1)::int as renewed
      from firsts f
      join scoped s on s.member_id = f.member_id and s.sold_day = f.first_day
     where f.first_day between p_from and p_to
     group by 1, 2
  ),
  paid as (
    select date_trunc('month', mp.payment_date)::date as m, s.src, sum(mp.amount) as amount
      from membership_payments mp
      join scoped s on s.id = mp.membership_id
     where mp.payment_date between p_from and p_to
     group by 1, 2
  ),
  keys as (
    select m, src from sold union select m, src from newm union select m, src from paid
  )
  select k.m, k.src,
         coalesce(nm.n, 0), coalesce(so.n, 0), coalesce(so.value, 0),
         case when coalesce(so.n, 0) > 0 then round(so.value / so.n, 2) else 0 end,
         coalesce(pd.amount, 0),
         coalesce(nm.renewed, 0),
         case when coalesce(nm.n, 0) > 0 then round(100.0 * nm.renewed / nm.n, 1) else 0 end
    from keys k
    left join sold so on so.m = k.m and so.src = k.src
    left join newm nm on nm.m = k.m and nm.src = k.src
    left join paid pd on pd.m = k.m and pd.src = k.src
   order by k.m, k.src;
end;
$$;
revoke execute on function public.members_by_source_report(date, date, uuid, public.program_type) from public, anon;
grant execute on function public.members_by_source_report(date, date, uuid, public.program_type) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- convert_lead_to_member: same body as 20261229000003, now calling the moved core (the lead's source is copied by
-- trg_copy_lead_referral_source, so the conversion does not ask for one).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.convert_lead_to_member(p_lead_id uuid, p_membership_type_id uuid, p_receipt_number text, p_price numeric, p_discount numeric, p_start_date date, p_payment_method membership_payment_method, p_notes text, p_national_id text DEFAULT NULL::text, p_date_of_birth date DEFAULT NULL::date, p_address text DEFAULT NULL::text, p_emergency_contact_name text DEFAULT NULL::text, p_emergency_contact_phone text DEFAULT NULL::text, p_photo_url text DEFAULT NULL::text, p_coach_id uuid DEFAULT NULL::uuid, p_session_count integer DEFAULT NULL::integer, p_program_type program_type DEFAULT NULL::program_type, p_sold_by uuid DEFAULT NULL::uuid, p_payments jsonb DEFAULT NULL::jsonb, p_duration_months integer DEFAULT NULL::integer, p_extra_days integer DEFAULT NULL::integer, p_bonus_months integer DEFAULT NULL::integer, p_bonus_days integer DEFAULT NULL::integer, p_discount_type text DEFAULT NULL::text, p_discount_value numeric DEFAULT NULL::numeric, p_receipt_reason text DEFAULT NULL::text, p_phone_2 text DEFAULT NULL::text)
 RETURNS TABLE(member_id uuid, membership_id uuid, membership_number text, member_qr_code text)
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_lead leads%rowtype;
  v_result record;
begin
  -- RLS on `leads` (select) is enforced here exactly as for any other select by this caller: a sales_employee who is
  -- not assigned to this lead simply finds no row, which is treated as "not found" below.
  select * into v_lead from leads where id = p_lead_id;

  if v_lead.id is null then
    raise exception 'Lead not found: %', p_lead_id;
  end if;

  if v_lead.status = 'converted' or v_lead.converted_member_id is not null then
    raise exception 'Lead already converted to a member';
  end if;

  select * into v_result from ninth_private.register_membership_core(
    v_lead.branch_id, v_lead.full_name, v_lead.phone, v_lead.gender, p_date_of_birth,
    p_national_id, p_membership_type_id, p_receipt_number, p_price, p_discount,
    p_start_date, p_payment_method, p_notes, p_address, p_emergency_contact_name,
    p_emergency_contact_phone, p_photo_url, p_coach_id, p_session_count, p_program_type, p_sold_by,
    p_payments, p_duration_months, p_extra_days, p_bonus_months, p_bonus_days, p_discount_type, p_discount_value,
    p_receipt_reason, p_phone_2
  );

  update leads
  set status = 'converted', converted_member_id = v_result.member_id, converted_at = now()
  where id = p_lead_id;

  perform log_audit_event(
    'convert_lead', 'lead', p_lead_id, null,
    jsonb_build_object('member_id', v_result.member_id, 'membership_id', v_result.membership_id),
    jsonb_build_object('membership_number', v_result.membership_number)
  );

  member_id := v_result.member_id;
  membership_id := v_result.membership_id;
  membership_number := v_result.membership_number;
  member_qr_code := v_result.member_qr_code;
  return next;
end;
$function$

;
