-- Rollback for 20261226000001_sales_enter_receipts.sql. Removes the two Sales guards; changes no data.
-- After this, the database is back to how it was before (Sales could already insert receipts through RLS;
-- the web app decides whether they see the screens). Revert the web deploy too if Sales should lose the screens.
drop trigger if exists trg_guard_sales_payment_insert on public.membership_payments;
drop trigger if exists trg_guard_sales_membership_write on public.memberships;
drop function if exists public.guard_sales_payment_insert();
drop function if exists public.guard_sales_membership_write();
