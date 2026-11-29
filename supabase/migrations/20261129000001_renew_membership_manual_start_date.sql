-- Renew / Upgrade: optional manual start date (requested 2026-11-28: "any date, no warnings").
--
-- renew_membership() gains p_start_date date default null:
--   null  -> unchanged rule: start = greatest(current active end date, today)
--   given -> start = p_start_date (any date; no check, as requested)
--   end   = start + membership_types.duration_days (unchanged)
-- Everything else is identical to the current Production body: the current active membership is closed (expired), the
-- new one inserted, the payment recorded, the audit event written (now also says whether the date was entered by hand).
--
-- Production currently has TWO overloads: the 11-argument one (with p_sold_by, used by the app) and a leftover
-- 10-argument one from 20260916000001 that 20260917000001 meant to replace. Adding a third with a default argument
-- would make calls ambiguous for PostgREST, so both are dropped and ONE function takes their place. Every existing call
-- shape (10 or 11 named arguments) still resolves to it through the defaults, so the app currently deployed and the
-- mobile app keep working before and after the web app is updated.
-- Rollback: supabase/rollback/renew_membership_manual_start_date_rollback.sql (restores both overloads exactly).
drop function if exists public.renew_membership(uuid, uuid, text, numeric, numeric, membership_payment_method, text, uuid, integer, program_type);
drop function if exists public.renew_membership(uuid, uuid, text, numeric, numeric, membership_payment_method, text, uuid, integer, program_type, uuid);

create function public.renew_membership(
  p_member_id uuid,
  p_membership_type_id uuid,
  p_receipt_number text,
  p_price numeric,
  p_discount numeric,
  p_payment_method membership_payment_method,
  p_notes text,
  p_coach_id uuid default null,
  p_session_count integer default null,
  p_program_type program_type default null,
  p_sold_by uuid default null,
  p_start_date date default null
)
returns table (membership_id uuid, membership_number text, start_date date, end_date date)
language plpgsql
security invoker
as $$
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
$$;

-- same execute grants as the two functions it replaces
grant execute on function public.renew_membership(uuid, uuid, text, numeric, numeric, membership_payment_method, text, uuid, integer, program_type, uuid, date)
  to anon, authenticated, service_role;
