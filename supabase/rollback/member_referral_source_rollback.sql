-- Rollback for supabase/migrations/20261229000004_member_referral_source.sql
-- Restores register_membership() exactly as 20261229000003 left it (the body was moved, not rewritten) and drops the rest.
-- The source values written on members are lost.
begin;

drop function if exists public.members_by_source_report(date, date, uuid, public.program_type);
drop function if exists public.set_member_referral_source(uuid, text, text, uuid);
drop trigger if exists trg_copy_lead_referral_source on public.leads;
drop function if exists public.trg_copy_lead_referral_source();
drop function if exists public.lead_referral_source(public.lead_source);

-- convert_lead_to_member as 20261229000003 left it.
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

  select * into v_result from register_membership(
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
$function$;

drop function public.register_membership(uuid, text, text, public.gender, date, text, uuid, text, numeric, numeric, date,
  public.membership_payment_method, text, text, text, text, text, uuid, integer, public.program_type, uuid,
  jsonb, integer, integer, integer, integer, text, numeric, text, text, text, text, uuid);
alter function ninth_private.register_membership_core(uuid, text, text, public.gender, date, text, uuid, text, numeric,
  numeric, date, public.membership_payment_method, text, text, text, text, text, uuid, integer, public.program_type, uuid,
  jsonb, integer, integer, integer, integer, text, numeric, text, text)
  set schema public;
alter function public.register_membership_core(uuid, text, text, public.gender, date, text, uuid, text, numeric, numeric,
  date, public.membership_payment_method, text, text, text, text, text, uuid, integer, public.program_type, uuid,
  jsonb, integer, integer, integer, integer, text, numeric, text, text)
  rename to register_membership;

drop function if exists ninth_private.set_new_member_referral(uuid, text, text, uuid);
drop function if exists public.clean_referral_detail(text, text);

drop index if exists public.members_referral_source_idx;
alter table public.members
  drop constraint if exists members_referred_by_not_self,
  drop column if exists referred_by_member_id,
  drop column if exists referral_detail,
  drop column if exists referral_source;

commit;
