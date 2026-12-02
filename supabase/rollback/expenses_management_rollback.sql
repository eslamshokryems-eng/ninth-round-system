-- Rollback for 20261202000001_expenses_management.sql.
-- SAFETY: refuses to run if any expense row exists (rolling back would drop status / number / approval / attachment
-- columns and lose financial history). With rows present, keep the module and fix forward instead.
-- Restores the three expense RLS policies exactly as they were in Production on 02/12/2026.
begin;

do $$ begin
  if exists (select 1 from public.expenses) then
    raise exception 'Rollback refused: % expense row(s) exist. Rolling back would lose expense history.', (select count(*) from public.expenses);
  end if;
  if exists (select 1 from storage.objects where bucket_id = 'expense-attachments') then
    raise exception 'Rollback refused: expense attachments exist in storage.';
  end if;
end $$;

drop policy if exists "expense attachments read: expenses.view in branch" on storage.objects;
drop policy if exists "expense attachments upload: create/edit in branch" on storage.objects;
delete from storage.buckets where id = 'expense-attachments';
drop function if exists public.expense_attachment_branch(text);

drop function if exists public.expense_summary(uuid, date, date);
drop function if exists public.set_expense_category_active(uuid, boolean);
drop function if exists public.save_expense_category(uuid, text, integer);
drop function if exists public.set_expense_attachment(uuid, text, text, text);
drop function if exists public.cancel_expense(uuid, text);
drop function if exists public.mark_expense_paid(uuid);
drop function if exists public.reject_expense(uuid, text);
drop function if exists public.approve_expense(uuid);
drop function if exists public.expense_transition(uuid, text, text[], text);
drop function if exists public.update_expense(uuid, timestamptz, uuid, date, text, numeric, text, text, text, uuid);
drop function if exists public.create_expense(uuid, uuid, date, text, numeric, text, text, text, text, text, text, boolean);
drop function if exists public.expense_check_attachment(uuid, text, text);
drop function if exists public.expense_check_fields(uuid, numeric, text, date, text);
drop function if exists public.expense_clean_text(text, integer);
drop function if exists public.expense_assert(text, uuid);

drop policy if exists "expenses read: expenses.view in own branch" on public.expenses;
drop policy if exists "expenses insert: expenses.create in own branch (always pending)" on public.expenses;
drop trigger if exists trg_expenses_after_insert on public.expenses;
drop trigger if exists trg_expenses_no_delete on public.expenses;
drop trigger if exists trg_expenses_before_insert on public.expenses;
drop function if exists public.trg_expenses_after_insert();
drop function if exists public.trg_expenses_no_delete();
drop function if exists public.trg_expenses_before_insert();
drop function if exists public.expense_rpc_context();

drop index if exists public.idx_expenses_branch_date;
drop index if exists public.idx_expenses_status;
drop index if exists public.idx_expenses_category;
alter table public.expenses drop constraint if exists expenses_status_fields_check;
alter table public.expenses drop constraint if exists expenses_paid_from_check;
alter table public.expenses drop constraint if exists expenses_payment_method_check;
alter table public.expenses
  drop column if exists expense_number, drop column if exists category_id, drop column if exists status,
  drop column if exists paid_from, drop column if exists vendor_name, drop column if exists attachment_path,
  drop column if exists attachment_name, drop column if exists attachment_type, drop column if exists approved_by,
  drop column if exists approved_at, drop column if exists rejected_by, drop column if exists rejected_at,
  drop column if exists rejection_reason, drop column if exists paid_by, drop column if exists paid_at,
  drop column if exists cancelled_by, drop column if exists cancelled_at, drop column if exists cancel_reason,
  drop column if exists cancelled_from_status;
drop function if exists public.expense_paid_from(text);
alter table public.expenses alter column amount type numeric(10, 2);
alter table public.expenses alter column category set not null;
alter table public.expenses alter column payment_method type public.membership_payment_method using payment_method::public.membership_payment_method;
drop sequence if exists public.expense_number_seq;
drop table if exists public.expense_categories;

grant update, delete, truncate on table public.expenses to anon, authenticated;
create policy "branch staff (not coach) read expenses" on public.expenses for select
  using ((auth_role() = any (array['reception', 'sales_employee', 'branch_manager', 'super_admin'])) and is_branch_staff(branch_id));
create policy "reception/branch_manager/sales insert expenses" on public.expenses for insert
  with check (is_branch_staff(branch_id) and (auth_role() = any (array['reception', 'sales_employee', 'branch_manager', 'super_admin'])));
create policy "reception/branch_manager/sales update expenses" on public.expenses for update
  using (is_branch_staff(branch_id) and (auth_role() = any (array['reception', 'sales_employee', 'branch_manager', 'super_admin'])));

delete from public.role_permissions where permission_key like 'expenses.%';
delete from public.user_permission_overrides where permission_key like 'expenses.%';
delete from public.permissions where key like 'expenses.%';
commit;
