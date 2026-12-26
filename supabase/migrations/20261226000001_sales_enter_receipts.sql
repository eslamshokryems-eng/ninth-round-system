-- Sales employees enter receipts from their own account (decision 2026-12-26).
--
-- Background: RLS already lets sales_employee insert members / memberships / membership_payments (the receipt RPCs
-- register_membership, renew_membership, sell_additional_membership, convert_lead_to_member are SECURITY INVOKER and
-- already stamp created_by / received_by = auth.uid()). Until now only the web app hid those screens from Sales.
-- Opening the screens (apps/web) needs these database guards so a sales login cannot do more than enter its own sales:
--
--   1. memberships INSERT by sales_employee: sold_by and created_by are always the caller (no crediting a sale to
--      someone else, no taking someone else's credit).
--   2. memberships UPDATE by sales_employee: only what the app needs — expiring the current membership when renewing
--      (status active -> expired) and the coach / session count / program. Price, discount, receipt number, payment
--      method, dates, type, member, branch, seller and creator are locked; a mistake is fixed by a manager.
--   3. membership_payments INSERT by sales_employee: received_by is always the caller, and only for a membership the
--      caller created (i.e. the receipt they are entering right now), and only its first payment. No extra payments on
--      other people's receipts, and no second payment that would inflate a seller's own total.
--   (Deleting receipts stays branch_manager / super_admin; editing a payment date stays super_admin — unchanged.)
--
-- Every other role is untouched: the functions return immediately unless auth_role() = 'sales_employee'.
-- Rollback: supabase/rollback/sales_enter_receipts_rollback.sql (drops the two triggers and functions; no data changes).

create or replace function public.guard_sales_membership_write()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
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
$$;

comment on function public.guard_sales_membership_write() is
  'Sales employees: own every membership they insert (sold_by/created_by = caller); on update only status active->expired and coach/session/program may change.';

create trigger trg_guard_sales_membership_write
  before insert or update on public.memberships
  for each row execute function public.guard_sales_membership_write();

create or replace function public.guard_sales_payment_insert()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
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
$$;

comment on function public.guard_sales_payment_insert() is
  'Sales employees: a payment row is always received_by the caller, only for a membership the caller created, and only its first payment.';

create trigger trg_guard_sales_payment_insert
  before insert on public.membership_payments
  for each row execute function public.guard_sales_payment_insert();

revoke all on function public.guard_sales_membership_write() from public, anon;
revoke all on function public.guard_sales_payment_insert() from public, anon;
