-- Rollback for 20261229000003_flexible_sale_form.sql. Run on its own; it is one transaction.
-- Restores register_membership, renew_membership, sell_additional_membership, convert_lead_to_member and the two sales
-- guards exactly as they were before (definitions copied from the database built from the migrations before this one),
-- then drops the new helpers, the balances view, the settings / receipt counter tables and the new columns.
-- DATA NOTE: memberships, split payment rows and balance payments already recorded stay (they are real money).
-- bonus_days / discount_type / discount_value / tracks_balance / receipt_number_auto and members.phone_2 are dropped:
-- export them first if they are still needed. End dates already include any bonus time and stay as they are.
begin;

drop view if exists public.membership_balances;
drop function if exists public.collect_membership_balance(uuid, jsonb);

drop function if exists public.register_membership(uuid, text, text, public.gender, date, text, uuid, text, numeric, numeric, date, public.membership_payment_method, text, text, text, text, text, uuid, integer, public.program_type, uuid, jsonb, integer, integer, integer, integer, text, numeric, text, text);
drop function if exists public.renew_membership(uuid, uuid, text, numeric, numeric, public.membership_payment_method, text, uuid, integer, public.program_type, uuid, date, jsonb, integer, integer, integer, integer, text, numeric, text);
drop function if exists public.sell_additional_membership(uuid, uuid, text, numeric, numeric, date, public.membership_payment_method, text, uuid, integer, public.program_type, uuid, jsonb, integer, integer, integer, integer, text, numeric, text);
drop function if exists public.convert_lead_to_member(uuid, uuid, text, numeric, numeric, date, public.membership_payment_method, text, text, date, text, text, text, text, uuid, integer, public.program_type, uuid, jsonb, integer, integer, integer, integer, text, numeric, text, text);

CREATE OR REPLACE FUNCTION public.register_membership(p_branch_id uuid, p_full_name text, p_phone text, p_gender gender, p_date_of_birth date, p_national_id text, p_membership_type_id uuid, p_receipt_number text, p_price numeric, p_discount numeric, p_start_date date, p_payment_method membership_payment_method, p_notes text, p_address text DEFAULT NULL::text, p_emergency_contact_name text DEFAULT NULL::text, p_emergency_contact_phone text DEFAULT NULL::text, p_photo_url text DEFAULT NULL::text, p_coach_id uuid DEFAULT NULL::uuid, p_session_count integer DEFAULT NULL::integer, p_program_type program_type DEFAULT NULL::program_type, p_sold_by uuid DEFAULT NULL::uuid)
 RETURNS TABLE(member_id uuid, membership_id uuid, membership_number text, member_qr_code text)
 LANGUAGE plpgsql
AS $function$
declare
  v_member_id uuid;
  v_membership_id uuid;
  v_membership_number text;
  v_qr_code text;
  v_duration_days int;
  v_end_date date;
begin
  select duration_days into v_duration_days
  from membership_types where id = p_membership_type_id and is_active;

  if v_duration_days is null then
    raise exception 'Unknown or inactive membership type: %', p_membership_type_id;
  end if;

  v_end_date := p_start_date + v_duration_days;

  insert into members (
    branch_id, full_name, phone, gender, date_of_birth, national_id,
    address, emergency_contact_name, emergency_contact_phone, profile_image_url, created_by
  )
  values (
    p_branch_id, p_full_name, p_phone, p_gender, p_date_of_birth, p_national_id,
    p_address, p_emergency_contact_name, p_emergency_contact_phone, p_photo_url, auth.uid()
  )
  returning id, members.qr_code into v_member_id, v_qr_code;

  insert into memberships (
    member_id, branch_id, membership_type_id, receipt_number, price, discount,
    start_date, end_date, payment_method, notes, coach_id, session_count, program_type, sold_by, created_by
  )
  values (
    v_member_id, p_branch_id, p_membership_type_id, p_receipt_number, p_price, p_discount,
    p_start_date, v_end_date, p_payment_method, p_notes, p_coach_id, p_session_count, p_program_type, p_sold_by, auth.uid()
  )
  returning id, memberships.membership_number into v_membership_id, v_membership_number;

  insert into membership_payments (membership_id, amount, payment_method, received_by)
  values (v_membership_id, greatest(p_price - p_discount, 0), p_payment_method, auth.uid());

  perform log_audit_event(
    'create_membership', 'membership', v_membership_id, null,
    jsonb_build_object(
      'member_id', v_member_id, 'membership_number', v_membership_number,
      'coach_id', p_coach_id, 'session_count', p_session_count,
      'price', p_price, 'discount', p_discount, 'start_date', p_start_date, 'end_date', v_end_date
    ),
    '{}'::jsonb
  );

  return query select v_member_id, v_membership_id, v_membership_number, v_qr_code;
end;
$function$;

CREATE OR REPLACE FUNCTION public.renew_membership(p_member_id uuid, p_membership_type_id uuid, p_receipt_number text, p_price numeric, p_discount numeric, p_payment_method membership_payment_method, p_notes text, p_coach_id uuid DEFAULT NULL::uuid, p_session_count integer DEFAULT NULL::integer, p_program_type program_type DEFAULT NULL::program_type, p_sold_by uuid DEFAULT NULL::uuid, p_start_date date DEFAULT NULL::date)
 RETURNS TABLE(membership_id uuid, membership_number text, start_date date, end_date date)
 LANGUAGE plpgsql
AS $function$
declare
  v_branch_id uuid;
  v_duration_days int;
  v_current_end_date date;
  v_start_date date;
  v_end_date date;
  v_membership_id uuid;
  v_membership_number text;
begin
  select branch_id into v_branch_id from members where id = p_member_id;
  if v_branch_id is null then
    raise exception 'Unknown member: %', p_member_id;
  end if;

  select duration_days into v_duration_days
  from membership_types where id = p_membership_type_id and is_active;

  if v_duration_days is null then
    raise exception 'Unknown or inactive membership type: %', p_membership_type_id;
  end if;

  select memberships.end_date into v_current_end_date
  from memberships where member_id = p_member_id and status = 'active';

  v_start_date := coalesce(p_start_date, greatest(coalesce(v_current_end_date, current_date), current_date));
  v_end_date := v_start_date + v_duration_days;

  update memberships set status = 'expired'
  where member_id = p_member_id and status = 'active';

  insert into memberships (
    member_id, branch_id, membership_type_id, receipt_number, price, discount,
    start_date, end_date, payment_method, notes, coach_id, session_count, program_type, sold_by, created_by
  )
  values (
    p_member_id, v_branch_id, p_membership_type_id, p_receipt_number, p_price, p_discount,
    v_start_date, v_end_date, p_payment_method, p_notes, p_coach_id, p_session_count, p_program_type, p_sold_by, auth.uid()
  )
  returning id, memberships.membership_number into v_membership_id, v_membership_number;

  insert into membership_payments (membership_id, amount, payment_method, received_by)
  values (v_membership_id, greatest(p_price - p_discount, 0), p_payment_method, auth.uid());

  perform log_audit_event(
    'renew_membership', 'membership', v_membership_id,
    jsonb_build_object('previous_end_date', v_current_end_date),
    jsonb_build_object(
      'member_id', p_member_id, 'membership_number', v_membership_number,
      'coach_id', p_coach_id, 'session_count', p_session_count,
      'price', p_price, 'discount', p_discount, 'start_date', v_start_date, 'end_date', v_end_date,
      'manual_start_date', p_start_date is not null
    ),
    '{}'::jsonb
  );

  return query select v_membership_id, v_membership_number, v_start_date, v_end_date;
end;
$function$;

CREATE OR REPLACE FUNCTION public.sell_additional_membership(p_member_id uuid, p_membership_type_id uuid, p_receipt_number text, p_price numeric, p_discount numeric, p_start_date date, p_payment_method membership_payment_method, p_notes text, p_coach_id uuid DEFAULT NULL::uuid, p_session_count integer DEFAULT NULL::integer, p_program_type program_type DEFAULT NULL::program_type, p_sold_by uuid DEFAULT NULL::uuid)
 RETURNS TABLE(membership_id uuid, membership_number text, start_date date, end_date date)
 LANGUAGE plpgsql
AS $function$
declare
  v_branch_id uuid;
  v_duration_days int;
  v_end_date date;
  v_membership_id uuid;
  v_membership_number text;
begin
  select branch_id into v_branch_id from members where id = p_member_id;
  if v_branch_id is null then
    raise exception 'Unknown member: %', p_member_id;
  end if;

  select duration_days into v_duration_days
  from membership_types where id = p_membership_type_id and is_active;

  if v_duration_days is null then
    raise exception 'Unknown or inactive membership type: %', p_membership_type_id;
  end if;

  v_end_date := p_start_date + v_duration_days;

  insert into memberships (
    member_id, branch_id, membership_type_id, receipt_number, price, discount,
    start_date, end_date, payment_method, notes, coach_id, session_count, program_type, sold_by, created_by
  )
  values (
    p_member_id, v_branch_id, p_membership_type_id, p_receipt_number, p_price, p_discount,
    p_start_date, v_end_date, p_payment_method, p_notes, p_coach_id, p_session_count, p_program_type, p_sold_by, auth.uid()
  )
  returning id, memberships.membership_number into v_membership_id, v_membership_number;

  insert into membership_payments (membership_id, amount, payment_method, received_by)
  values (v_membership_id, greatest(p_price - p_discount, 0), p_payment_method, auth.uid());

  return query select v_membership_id, v_membership_number, p_start_date, v_end_date;
end;
$function$;

CREATE OR REPLACE FUNCTION public.convert_lead_to_member(p_lead_id uuid, p_membership_type_id uuid, p_receipt_number text, p_price numeric, p_discount numeric, p_start_date date, p_payment_method membership_payment_method, p_notes text, p_national_id text DEFAULT NULL::text, p_date_of_birth date DEFAULT NULL::date, p_address text DEFAULT NULL::text, p_emergency_contact_name text DEFAULT NULL::text, p_emergency_contact_phone text DEFAULT NULL::text, p_photo_url text DEFAULT NULL::text, p_coach_id uuid DEFAULT NULL::uuid, p_session_count integer DEFAULT NULL::integer)
 RETURNS TABLE(member_id uuid, membership_id uuid, membership_number text, member_qr_code text)
 LANGUAGE plpgsql
AS $function$
declare
  v_lead leads%rowtype;
  v_result record;
begin
  -- RLS on `leads` (select) is enforced here exactly as for any other
  -- select by this caller: a sales_employee who is not assigned to this
  -- lead simply finds no row, which is treated as "not found" below —
  -- there is no separate authorization check to bypass or forget.
  select * into v_lead from leads where id = p_lead_id;

  if v_lead.id is null then
    raise exception 'Lead not found: %', p_lead_id;
  end if;

  if v_lead.status = 'converted' or v_lead.converted_member_id is not null then
    raise exception 'Lead already converted to a member';
  end if;

  select * into v_result from register_membership(
    v_lead.branch_id, v_lead.full_name, v_lead.phone, v_lead.gender, p_date_of_birth,
    p_national_id, p_membership_type_id, p_receipt_number, p_price, p_discount,
    p_start_date, p_payment_method, p_notes, p_address, p_emergency_contact_name,
    p_emergency_contact_phone, p_photo_url, p_coach_id, p_session_count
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
$function$;

grant execute on function public.register_membership(uuid, text, text, public.gender, date, text, uuid, text, numeric, numeric, date, public.membership_payment_method, text, text, text, text, text, uuid, integer, public.program_type, uuid) to public, anon, authenticated, service_role;
grant execute on function public.renew_membership(uuid, uuid, text, numeric, numeric, public.membership_payment_method, text, uuid, integer, public.program_type, uuid, date) to public, anon, authenticated, service_role;
grant execute on function public.sell_additional_membership(uuid, uuid, text, numeric, numeric, date, public.membership_payment_method, text, uuid, integer, public.program_type, uuid) to public, anon, authenticated, service_role;
grant execute on function public.convert_lead_to_member(uuid, uuid, text, numeric, numeric, date, public.membership_payment_method, text, text, date, text, text, text, text, uuid, integer) to public, anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.guard_sales_membership_write()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if (select public.auth_role()) is distinct from 'sales_employee' then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.sold_by := auth.uid();
    new.created_by := auth.uid();
    return new;
  end if;

  if (new.member_id, new.branch_id, new.membership_type_id, new.membership_number, new.receipt_number,
      new.price, new.discount, new.payment_method, new.payment_status, new.start_date, new.end_date,
      new.notes, new.sold_by, new.created_by)
     is distinct from
     (old.member_id, old.branch_id, old.membership_type_id, old.membership_number, old.receipt_number,
      old.price, old.discount, old.payment_method, old.payment_status, old.start_date, old.end_date,
      old.notes, old.sold_by, old.created_by) then
    raise exception 'A sales account cannot change a saved receipt. Ask a branch manager to correct it.'
      using errcode = '42501';
  end if;

  if new.status is distinct from old.status and not (old.status = 'active' and new.status = 'expired') then
    raise exception 'A sales account cannot change a membership''s status.' using errcode = '42501';
  end if;

  return new;
end;
$function$

;
CREATE OR REPLACE FUNCTION public.guard_sales_payment_insert()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if (select public.auth_role()) is distinct from 'sales_employee' then
    return new;
  end if;

  new.received_by := auth.uid();

  if not exists (
    select 1 from public.memberships ms
    where ms.id = new.membership_id and ms.created_by = auth.uid()
  ) then
    raise exception 'A sales account can only record the payment of a receipt it entered.' using errcode = '42501';
  end if;

  if exists (select 1 from public.membership_payments p where p.membership_id = new.membership_id) then
    raise exception 'This receipt already has its payment. Ask a branch manager to add another one.' using errcode = '42501';
  end if;

  return new;
end;
$function$

;

drop function if exists ninth_private.sale_insert_payments(uuid, jsonb);
drop schema if exists ninth_private;
drop function if exists public.sale_receipt_number(uuid, text, boolean, text);
drop function if exists public.payment_status_for(numeric, numeric);
drop function if exists public.sale_main_method(jsonb, public.membership_payment_method);
drop function if exists public.sale_payments_total(jsonb, numeric);
drop function if exists public.sale_terms(uuid, uuid, date, numeric, numeric, integer, integer, integer, integer, text, numeric, boolean);
drop function if exists public.next_receipt_number(uuid);
drop table if exists public.branch_receipt_counters;
drop table if exists public.branch_sale_settings;

alter table public.members drop column if exists phone_2;
alter table public.memberships
  drop column if exists bonus_days,
  drop column if exists discount_type,
  drop column if exists discount_value,
  drop column if exists tracks_balance,
  drop column if exists receipt_number_auto;

commit;
