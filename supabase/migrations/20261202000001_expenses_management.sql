-- Expenses Management (Phase 1): categories, numbering, an approval workflow with financial locking, permissions,
-- private invoice/receipt attachments, a full audit trail and a summary for reports.
--
-- Financial model (see docs/expenses/01-expenses-management.md):
--   * There is NO cashbox / ledger table in this system. Money in = membership_payments (by payment_date) + other_sales
--     (existing definitions, unchanged). Money out = expenses with status 'paid'. Nothing else is a source of truth.
--   * "Paid from" is derived from the payment method (cash -> branch cash drawer, card / bank transfer -> bank account,
--     InstaPay / Vodafone Cash -> mobile wallet). It is stored with the expense for history but never edited on its own.
--   * Only status 'paid' affects totals. pending / approved = committed but not spent; rejected / cancelled = no effect.
--     A paid expense that is cancelled ("voided") stops counting from that moment; the row and its history stay.
--   * Every transition is a security-definer RPC that locks the row (FOR UPDATE) and checks the current status, so a
--     second "pay" (double click, two tabs, two people) finds status 'paid' and fails: an expense is paid exactly once.
--   * Rows are never deleted (no DELETE policy, trigger blocks DELETE); direct UPDATE from the API is not allowed.
--   * Branch isolation: every read / write requires is_branch_staff(branch) (super_admin: all branches).
--   * Revenue and refund calculations are not touched. Production has 0 expense rows when this is written.
-- Rollback: supabase/rollback/expenses_management_rollback.sql

-- ---------------------------------------------------------------------------
-- 1. permissions (existing permissions / role_permissions / has_permission() system)
-- ---------------------------------------------------------------------------
insert into public.permissions (key, category, description) values
  ('expenses.view', 'expenses', 'View expenses and expense reports'),
  ('expenses.create', 'expenses', 'Record a new expense (starts as pending)'),
  ('expenses.edit', 'expenses', 'Edit a pending expense and its attachment'),
  ('expenses.approve', 'expenses', 'Approve, reject and mark expenses as paid'),
  ('expenses.cancel', 'expenses', 'Cancel / void an expense with a reason'),
  ('expenses.manage_categories', 'expenses', 'Add, rename and deactivate expense categories')
on conflict (key) do nothing;

insert into public.role_permissions (role, permission_key)
select 'super_admin', key from public.permissions where category = 'expenses'
on conflict do nothing;
insert into public.role_permissions (role, permission_key) values
  ('branch_manager', 'expenses.view'), ('branch_manager', 'expenses.create'), ('branch_manager', 'expenses.edit'),
  ('branch_manager', 'expenses.approve'), ('branch_manager', 'expenses.cancel')
on conflict do nothing;
-- reception / sales_employee / coach: nothing by default (grant per user with the existing permission overrides).

-- ---------------------------------------------------------------------------
-- 2. categories (configurable; deactivating never touches historical expenses)
-- ---------------------------------------------------------------------------
create table public.expense_categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(btrim(name)) between 1 and 80),
  legacy_key  public.expense_category unique,          -- maps the old enum column (mobile app) to a category
  is_active   boolean not null default true,
  sort_order  integer not null default 100,
  created_by  uuid references public.profiles (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index uq_expense_categories_name on public.expense_categories (lower(btrim(name)));
create trigger trg_expense_categories_updated_at before update on public.expense_categories
  for each row execute function public.set_updated_at();

insert into public.expense_categories (name, legacy_key, sort_order) values
  ('Rent', 'rent', 10),
  ('Salaries', 'salaries', 20),
  ('Utilities (Electricity, Water, Internet)', 'utilities', 30),
  ('Maintenance and Repairs', 'maintenance', 40),
  ('Cleaning and Supplies', 'supplies', 50),
  ('Marketing and Advertising', 'marketing', 60),
  ('Equipment', null, 70),
  ('Transportation', null, 80),
  ('Software and Subscriptions', null, 90),
  ('Other Expenses', 'other', 1000);

alter table public.expense_categories enable row level security;
revoke all on table public.expense_categories from public, anon, authenticated;
grant select on table public.expense_categories to authenticated;
create policy "expense categories readable with expenses.view" on public.expense_categories for select
  using ((select public.has_permission('expenses.view')) or (select public.has_permission('expenses.manage_categories')));

-- ---------------------------------------------------------------------------
-- 3. expenses: additive columns (existing columns kept; 0 rows in Production)
-- ---------------------------------------------------------------------------
create sequence public.expense_number_seq;

-- payment method: expenses get their own list (bank transfer, card) without touching the membership payment enum
alter table public.expenses alter column payment_method type text using payment_method::text;
alter table public.expenses alter column category drop not null;
alter table public.expenses alter column amount type numeric(12, 2);

alter table public.expenses
  add column expense_number   text unique,
  add column category_id      uuid references public.expense_categories (id),
  add column status           text not null default 'pending'
                                check (status in ('pending', 'approved', 'paid', 'rejected', 'cancelled')),
  add column paid_from        text,
  add column vendor_name      text check (vendor_name is null or length(vendor_name) <= 120),
  add column attachment_path  text,
  add column attachment_name  text,
  add column attachment_type  text,
  add column approved_by      uuid references public.profiles (id) on delete set null,
  add column approved_at      timestamptz,
  add column rejected_by      uuid references public.profiles (id) on delete set null,
  add column rejected_at      timestamptz,
  add column rejection_reason text,
  add column paid_by          uuid references public.profiles (id) on delete set null,
  add column paid_at          timestamptz,
  add column cancelled_by     uuid references public.profiles (id) on delete set null,
  add column cancelled_at     timestamptz,
  add column cancel_reason    text,
  add column cancelled_from_status text;

alter table public.expenses add constraint expenses_payment_method_check
  check (payment_method in ('cash', 'card', 'bank_transfer', 'instapay', 'vodafone_cash'));
alter table public.expenses add constraint expenses_paid_from_check
  check (paid_from in ('cash_drawer', 'bank_account', 'mobile_wallet'));
alter table public.expenses add constraint expenses_status_fields_check check (
  (status <> 'paid' or (paid_at is not null and paid_by is not null)) and
  (status <> 'rejected' or (rejected_at is not null and length(btrim(coalesce(rejection_reason, ''))) > 0)) and
  (status <> 'cancelled' or (cancelled_at is not null and length(btrim(coalesce(cancel_reason, ''))) > 0))
);

create index idx_expenses_branch_date on public.expenses (branch_id, expense_date desc);
create index idx_expenses_status on public.expenses (branch_id, status);
create index idx_expenses_category on public.expenses (category_id);

comment on column public.expenses.status is 'pending -> approved -> paid; pending -> rejected; pending/approved/paid -> cancelled. Only paid counts as money out.';
comment on column public.expenses.paid_from is 'Derived from payment_method: cash -> cash_drawer, card/bank_transfer -> bank_account, instapay/vodafone_cash -> mobile_wallet.';

create or replace function public.expense_paid_from(p_method text)
returns text language sql immutable set search_path = '' as $$
  select case p_method when 'cash' then 'cash_drawer' when 'card' then 'bank_account' when 'bank_transfer' then 'bank_account'
                       when 'instapay' then 'mobile_wallet' when 'vodafone_cash' then 'mobile_wallet' end;
$$;

-- BEFORE INSERT: number, category link, derived fields; anything inserted directly through the API starts as pending
create or replace function public.trg_expenses_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.payment_method = 'visa' then new.payment_method := 'card'; end if;    -- old mobile app value
  new.expense_number := 'EXP-' || lpad(nextval('public.expense_number_seq')::text, 6, '0');
  if new.category_id is null and new.category is not null then
    select id into new.category_id from public.expense_categories where legacy_key = new.category;
  end if;
  if new.category_id is null then raise exception 'An expense category is required.' using errcode = '23502'; end if;
  if new.category is null then
    select coalesce(legacy_key, 'other') into new.category from public.expense_categories where id = new.category_id;
  end if;
  new.paid_from := public.expense_paid_from(new.payment_method);
  if not public.expense_rpc_context() then
    -- a direct API insert (old mobile app): always pending, recorded by the caller, no workflow fields
    new.status := 'pending'; new.created_by := auth.uid();
    new.approved_by := null; new.approved_at := null; new.paid_by := null; new.paid_at := null;
    new.rejected_by := null; new.rejected_at := null; new.rejection_reason := null;
    new.cancelled_by := null; new.cancelled_at := null; new.cancel_reason := null; new.cancelled_from_status := null;
    new.attachment_path := null; new.attachment_name := null; new.attachment_type := null;
  end if;
  return new;
end $$;

-- marks writes coming from the workflow RPCs below (transaction-local setting, not settable through the API's SQL)
create or replace function public.expense_rpc_context()
returns boolean language sql stable set search_path = '' as $$
  select coalesce(current_setting('app.expense_rpc', true), '') = 'on';
$$;

create trigger trg_expenses_before_insert before insert on public.expenses
  for each row execute function public.trg_expenses_before_insert();

-- never delete a financial record
create or replace function public.trg_expenses_no_delete()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'Expenses are never deleted. Cancel the expense with a reason instead.' using errcode = '42501';
end $$;
create trigger trg_expenses_no_delete before delete on public.expenses
  for each row execute function public.trg_expenses_no_delete();

-- direct API inserts are audited too (RPCs write their own, richer entries)
create or replace function public.trg_expenses_after_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not public.expense_rpc_context() then
    perform public.log_audit_event('expense_created', 'expense', new.id, null, to_jsonb(new), jsonb_build_object('via', 'direct_insert'));
  end if;
  return null;
end $$;
create trigger trg_expenses_after_insert after insert on public.expenses
  for each row execute function public.trg_expenses_after_insert();

-- ---------------------------------------------------------------------------
-- 4. RLS: read with expenses.view in the branch; insert with expenses.create (forced pending); no direct update/delete
-- ---------------------------------------------------------------------------
drop policy if exists "branch staff (not coach) read expenses" on public.expenses;
drop policy if exists "reception/branch_manager/sales insert expenses" on public.expenses;
drop policy if exists "reception/branch_manager/sales update expenses" on public.expenses;
drop policy if exists "branch staff read expenses" on public.expenses;
drop policy if exists "reception/branch_manager insert expenses" on public.expenses;
drop policy if exists "reception/branch_manager update expenses" on public.expenses;

create policy "expenses read: expenses.view in own branch" on public.expenses for select
  using ((select public.has_permission('expenses.view')) and public.is_branch_staff(branch_id));
create policy "expenses insert: expenses.create in own branch (always pending)" on public.expenses for insert
  with check ((select public.has_permission('expenses.create')) and public.is_branch_staff(branch_id));
revoke update, delete, truncate on table public.expenses from anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. workflow RPCs
-- ---------------------------------------------------------------------------
create or replace function public.expense_assert(p_permission text, p_branch uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.auth_role() is null then
    raise exception 'A signed-in, active staff account is required.' using errcode = '42501';
  end if;
  if not public.has_permission(p_permission) then
    raise exception 'You do not have permission to do this (%).', p_permission using errcode = '42501';
  end if;
  if p_branch is not null and not public.is_branch_staff(p_branch) then
    raise exception 'This expense belongs to another branch.' using errcode = '42501';
  end if;
end $$;

create or replace function public.expense_clean_text(p text, p_max integer)
returns text language sql immutable set search_path = '' as $$
  select nullif(left(btrim(coalesce(p, '')), p_max), '');
$$;

create or replace function public.expense_check_fields(p_category uuid, p_amount numeric, p_method text, p_date date, p_description text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 then
    raise exception 'Amount must be greater than 0.' using errcode = '22023';
  end if;
  if round(p_amount, 2) <> p_amount then raise exception 'Amount can have at most 2 decimals.' using errcode = '22023'; end if;
  if p_method is null or p_method not in ('cash', 'card', 'bank_transfer', 'instapay', 'vodafone_cash') then
    raise exception 'Choose a payment method.' using errcode = '22023';
  end if;
  if p_date is null or p_date < date '2020-01-01' or p_date > (now() at time zone 'Africa/Cairo')::date + 366 then
    raise exception 'Enter a valid expense date.' using errcode = '22023';
  end if;
  if length(btrim(coalesce(p_description, ''))) = 0 then
    raise exception 'A description is required.' using errcode = '22023';
  end if;
  if not exists (select 1 from public.expense_categories where id = p_category and is_active) then
    raise exception 'Choose an active expense category.' using errcode = '22023';
  end if;
end $$;

create or replace function public.expense_check_attachment(p_branch uuid, p_path text, p_type text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_path is null then return; end if;
  if split_part(p_path, '/', 1) <> p_branch::text or p_path like '%..%' then
    raise exception 'The attachment must be stored under this expense''s branch.' using errcode = '22023';
  end if;
  if p_type is null or p_type not in ('image/jpeg', 'image/png', 'image/webp', 'application/pdf') then
    raise exception 'Attachments must be a JPG, PNG, WEBP image or a PDF.' using errcode = '22023';
  end if;
end $$;

-- create: pending; p_mark_paid = true records an already-paid expense in one step (requires expenses.approve too)
create or replace function public.create_expense(
  p_branch_id uuid, p_category_id uuid, p_expense_date date, p_description text, p_amount numeric, p_payment_method text,
  p_vendor_name text default null, p_notes text default null,
  p_attachment_path text default null, p_attachment_name text default null, p_attachment_type text default null,
  p_mark_paid boolean default false)
returns public.expenses language plpgsql security definer set search_path = '' as $$
declare r public.expenses%rowtype;
begin
  perform public.expense_assert('expenses.create', p_branch_id);
  if p_mark_paid then perform public.expense_assert('expenses.approve', p_branch_id); end if;
  perform public.expense_check_fields(p_category_id, p_amount, p_payment_method, p_expense_date, p_description);
  perform public.expense_check_attachment(p_branch_id, p_attachment_path, p_attachment_type);
  perform set_config('app.expense_rpc', 'on', true);
  insert into public.expenses (branch_id, category_id, expense_date, description, amount, payment_method, vendor_name, notes,
                               attachment_path, attachment_name, attachment_type, status, created_by,
                               approved_by, approved_at, paid_by, paid_at)
  values (p_branch_id, p_category_id, p_expense_date, btrim(p_description), p_amount, p_payment_method,
          public.expense_clean_text(p_vendor_name, 120), public.expense_clean_text(p_notes, 2000),
          p_attachment_path, public.expense_clean_text(p_attachment_name, 200), p_attachment_type,
          case when p_mark_paid then 'paid' else 'pending' end, auth.uid(),
          case when p_mark_paid then auth.uid() end, case when p_mark_paid then now() end,
          case when p_mark_paid then auth.uid() end, case when p_mark_paid then now() end)
  returning * into r;
  perform set_config('app.expense_rpc', '', true);
  perform public.log_audit_event('expense_created', 'expense', r.id, null, to_jsonb(r), jsonb_build_object('status', r.status));
  if p_mark_paid then
    perform public.log_audit_event('expense_paid', 'expense', r.id, null, jsonb_build_object('amount', r.amount, 'paid_from', r.paid_from),
                                   jsonb_build_object('recorded_as_paid', true));
  end if;
  return r;
end $$;

-- edit: pending only (approved / paid / rejected / cancelled are locked); optimistic check on updated_at
create or replace function public.update_expense(
  p_expense_id uuid, p_expected_updated_at timestamptz,
  p_category_id uuid, p_expense_date date, p_description text, p_amount numeric, p_payment_method text,
  p_vendor_name text default null, p_notes text default null, p_branch_id uuid default null)
returns public.expenses language plpgsql security definer set search_path = '' as $$
declare old public.expenses%rowtype; r public.expenses%rowtype; v_branch uuid; v_changed text[];
begin
  select * into old from public.expenses where id = p_expense_id for update;
  if old.id is null then raise exception 'Expense not found.' using errcode = 'P0002'; end if;
  perform public.expense_assert('expenses.edit', old.branch_id);
  v_branch := coalesce(p_branch_id, old.branch_id);
  if v_branch <> old.branch_id then perform public.expense_assert('expenses.edit', v_branch); end if;
  if old.status <> 'pending' then
    raise exception 'Only pending expenses can be edited. This expense is %.', old.status using errcode = '55000';
  end if;
  if p_expected_updated_at is not null and old.updated_at <> p_expected_updated_at then
    raise exception 'This expense was changed by someone else. Reload it and try again.' using errcode = '40001';
  end if;
  perform public.expense_check_fields(p_category_id, p_amount, p_payment_method, p_expense_date, p_description);
  if old.attachment_path is not null and v_branch <> old.branch_id then
    raise exception 'Remove the attachment before moving the expense to another branch.' using errcode = '22023';
  end if;
  update public.expenses set
    branch_id = v_branch, category_id = p_category_id,
    category = coalesce((select legacy_key from public.expense_categories where id = p_category_id), 'other'),
    expense_date = p_expense_date, description = btrim(p_description), amount = p_amount, payment_method = p_payment_method,
    paid_from = public.expense_paid_from(p_payment_method),
    vendor_name = public.expense_clean_text(p_vendor_name, 120), notes = public.expense_clean_text(p_notes, 2000)
  where id = p_expense_id returning * into r;
  select array_agg(k) into v_changed from (values ('amount', old.amount is distinct from r.amount), ('category', old.category_id is distinct from r.category_id),
      ('branch', old.branch_id is distinct from r.branch_id), ('payment_method', old.payment_method is distinct from r.payment_method),
      ('expense_date', old.expense_date is distinct from r.expense_date), ('description', old.description is distinct from r.description),
      ('vendor_name', old.vendor_name is distinct from r.vendor_name), ('notes', old.notes is distinct from r.notes)) v(k, changed) where changed;
  if v_changed is not null then
    perform public.log_audit_event('expense_edited', 'expense', r.id, to_jsonb(old), to_jsonb(r), jsonb_build_object('changed', v_changed));
  end if;
  return r;
end $$;

create or replace function public.expense_transition(p_expense_id uuid, p_permission text, p_from text[], p_action text)
returns public.expenses language plpgsql security definer set search_path = '' as $$
declare r public.expenses%rowtype;
begin
  select * into r from public.expenses where id = p_expense_id for update;
  if r.id is null then raise exception 'Expense not found.' using errcode = 'P0002'; end if;
  perform public.expense_assert(p_permission, r.branch_id);
  if not (r.status = any (p_from)) then
    raise exception 'Cannot % an expense that is %.', p_action, r.status using errcode = '55000';
  end if;
  return r;
end $$;

create or replace function public.approve_expense(p_expense_id uuid)
returns public.expenses language plpgsql security definer set search_path = '' as $$
declare old public.expenses%rowtype; r public.expenses%rowtype;
begin
  old := public.expense_transition(p_expense_id, 'expenses.approve', array['pending'], 'approve');
  update public.expenses set status = 'approved', approved_by = auth.uid(), approved_at = now() where id = p_expense_id returning * into r;
  perform public.log_audit_event('expense_approved', 'expense', r.id, jsonb_build_object('status', old.status), jsonb_build_object('status', r.status), '{}'::jsonb);
  return r;
end $$;

create or replace function public.reject_expense(p_expense_id uuid, p_reason text)
returns public.expenses language plpgsql security definer set search_path = '' as $$
declare old public.expenses%rowtype; r public.expenses%rowtype;
begin
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Write the reason for rejecting this expense.' using errcode = '22023'; end if;
  old := public.expense_transition(p_expense_id, 'expenses.approve', array['pending'], 'reject');
  update public.expenses set status = 'rejected', rejected_by = auth.uid(), rejected_at = now(), rejection_reason = left(btrim(p_reason), 500)
   where id = p_expense_id returning * into r;
  perform public.log_audit_event('expense_rejected', 'expense', r.id, jsonb_build_object('status', old.status),
                                 jsonb_build_object('status', r.status, 'reason', r.rejection_reason), '{}'::jsonb);
  return r;
end $$;

-- the ONLY transition that makes an expense count as money out; row lock + status check = exactly once
create or replace function public.mark_expense_paid(p_expense_id uuid)
returns public.expenses language plpgsql security definer set search_path = '' as $$
declare old public.expenses%rowtype; r public.expenses%rowtype;
begin
  old := public.expense_transition(p_expense_id, 'expenses.approve', array['approved'], 'pay');
  update public.expenses set status = 'paid', paid_by = auth.uid(), paid_at = now() where id = p_expense_id returning * into r;
  perform public.log_audit_event('expense_paid', 'expense', r.id, jsonb_build_object('status', old.status),
                                 jsonb_build_object('status', r.status, 'amount', r.amount, 'paid_from', r.paid_from), '{}'::jsonb);
  return r;
end $$;

-- cancel / void with a reason; a paid expense stops counting from now on (history kept)
create or replace function public.cancel_expense(p_expense_id uuid, p_reason text)
returns public.expenses language plpgsql security definer set search_path = '' as $$
declare old public.expenses%rowtype; r public.expenses%rowtype;
begin
  if length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'Write the reason for cancelling this expense.' using errcode = '22023'; end if;
  old := public.expense_transition(p_expense_id, 'expenses.cancel', array['pending', 'approved', 'paid'], 'cancel');
  update public.expenses set status = 'cancelled', cancelled_by = auth.uid(), cancelled_at = now(), cancel_reason = left(btrim(p_reason), 500),
                             cancelled_from_status = old.status
   where id = p_expense_id returning * into r;
  perform public.log_audit_event('expense_cancelled', 'expense', r.id, jsonb_build_object('status', old.status, 'amount', old.amount),
                                 jsonb_build_object('status', r.status, 'reason', r.cancel_reason),
                                 jsonb_build_object('voided_paid_expense', old.status = 'paid'));
  return r;
end $$;

-- attach / replace the invoice or receipt (also after payment: receipts often arrive later); not on rejected / cancelled
create or replace function public.set_expense_attachment(p_expense_id uuid, p_path text, p_name text, p_type text)
returns public.expenses language plpgsql security definer set search_path = '' as $$
declare old public.expenses%rowtype; r public.expenses%rowtype;
begin
  old := public.expense_transition(p_expense_id, 'expenses.edit', array['pending', 'approved', 'paid'], 'attach a file to');
  perform public.expense_check_attachment(old.branch_id, p_path, p_type);
  update public.expenses set attachment_path = p_path, attachment_name = public.expense_clean_text(p_name, 200),
                             attachment_type = case when p_path is null then null else p_type end
   where id = p_expense_id returning * into r;
  perform public.log_audit_event('expense_attachment_changed', 'expense', r.id, jsonb_build_object('attachment', old.attachment_name),
                                 jsonb_build_object('attachment', r.attachment_name), '{}'::jsonb);
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- 6. categories RPCs
-- ---------------------------------------------------------------------------
create or replace function public.save_expense_category(p_id uuid, p_name text, p_sort_order integer default null)
returns public.expense_categories language plpgsql security definer set search_path = '' as $$
declare old public.expense_categories%rowtype; r public.expense_categories%rowtype;
begin
  perform public.expense_assert('expenses.manage_categories', null);
  if length(btrim(coalesce(p_name, ''))) = 0 then raise exception 'Enter a category name.' using errcode = '22023'; end if;
  if exists (select 1 from public.expense_categories where lower(btrim(name)) = lower(btrim(p_name)) and id is distinct from p_id) then
    raise exception 'A category with this name already exists.' using errcode = '23505';
  end if;
  if p_id is null then
    insert into public.expense_categories (name, sort_order, created_by) values (btrim(p_name), coalesce(p_sort_order, 500), auth.uid()) returning * into r;
    perform public.log_audit_event('expense_category_created', 'expense_category', r.id, null, to_jsonb(r), '{}'::jsonb);
  else
    select * into old from public.expense_categories where id = p_id for update;
    if old.id is null then raise exception 'Category not found.' using errcode = 'P0002'; end if;
    update public.expense_categories set name = btrim(p_name), sort_order = coalesce(p_sort_order, sort_order) where id = p_id returning * into r;
    perform public.log_audit_event('expense_category_renamed', 'expense_category', r.id, to_jsonb(old), to_jsonb(r), '{}'::jsonb);
  end if;
  return r;
end $$;

create or replace function public.set_expense_category_active(p_id uuid, p_active boolean)
returns public.expense_categories language plpgsql security definer set search_path = '' as $$
declare old public.expense_categories%rowtype; r public.expense_categories%rowtype;
begin
  perform public.expense_assert('expenses.manage_categories', null);
  select * into old from public.expense_categories where id = p_id for update;
  if old.id is null then raise exception 'Category not found.' using errcode = 'P0002'; end if;
  if not p_active and (select count(*) from public.expense_categories where is_active and id <> p_id) = 0 then
    raise exception 'At least one category must stay active.' using errcode = '22023';
  end if;
  update public.expense_categories set is_active = p_active where id = p_id returning * into r;
  perform public.log_audit_event(case when p_active then 'expense_category_activated' else 'expense_category_deactivated' end,
                                 'expense_category', r.id, to_jsonb(old), to_jsonb(r), '{}'::jsonb);
  return r;
end $$;

-- ---------------------------------------------------------------------------
-- 7. summary for the dashboard / reports (paid expenses only; revenue = the existing definitions, unchanged)
-- ---------------------------------------------------------------------------
create or replace function public.expense_summary(p_branch_id uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v jsonb; v_rev jsonb; v_show_revenue boolean;
begin
  perform public.expense_assert('expenses.view', p_branch_id);
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 1100 then
    raise exception 'Choose a valid date range (up to 3 years).' using errcode = '22023';
  end if;
  v_show_revenue := public.has_permission('reports.view');

  with e as (
    select x.*, c.name as category_name from public.expenses x join public.expense_categories c on c.id = x.category_id
    where x.branch_id = p_branch_id and x.expense_date between p_from and p_to
  ), paid as (select * from e where status = 'paid')
  select jsonb_build_object(
    'paid_total', coalesce((select sum(amount) from paid), 0),
    'paid_count', (select count(*) from paid),
    'pending_total', coalesce((select sum(amount) from e where status = 'pending'), 0),
    'pending_count', (select count(*) from e where status = 'pending'),
    'approved_total', coalesce((select sum(amount) from e where status = 'approved'), 0),
    'approved_count', (select count(*) from e where status = 'approved'),
    'rejected_count', (select count(*) from e where status = 'rejected'),
    'cancelled_count', (select count(*) from e where status = 'cancelled'),
    'by_category', coalesce((select jsonb_agg(jsonb_build_object('label', category_name, 'total', t, 'count', n) order by t desc)
                             from (select category_name, sum(amount) t, count(*) n from paid group by category_name) s), '[]'::jsonb),
    'by_method', coalesce((select jsonb_agg(jsonb_build_object('label', payment_method, 'total', t, 'count', n) order by t desc)
                           from (select payment_method, sum(amount) t, count(*) n from paid group by payment_method) s), '[]'::jsonb),
    'by_paid_from', coalesce((select jsonb_agg(jsonb_build_object('label', paid_from, 'total', t, 'count', n) order by t desc)
                              from (select paid_from, sum(amount) t, count(*) n from paid group by paid_from) s), '[]'::jsonb),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('date', d, 'total', t) order by d)
                       from (select expense_date d, sum(amount) t from paid group by expense_date) s), '[]'::jsonb),
    'weekly', coalesce((select jsonb_agg(jsonb_build_object('week_start', w, 'total', t) order by w)
                        from (select date_trunc('week', expense_date)::date w, sum(amount) t from paid group by 1) s), '[]'::jsonb),
    'monthly', coalesce((select jsonb_agg(jsonb_build_object('month', m, 'total', t) order by m)
                         from (select to_char(expense_date, 'YYYY-MM') m, sum(amount) t from paid group by 1) s), '[]'::jsonb)
  ) into v;

  if v_show_revenue then
    with pay as (
      select mp.amount, mp.payment_method::text pm, mp.payment_date d from public.membership_payments mp
      join public.memberships m on m.id = mp.membership_id
      where m.branch_id = p_branch_id and mp.payment_date between p_from and p_to
    ), os as (
      select total_price amount, payment_method::text pm, (created_at at time zone 'Africa/Cairo')::date d from public.other_sales
      where branch_id = p_branch_id and (created_at at time zone 'Africa/Cairo')::date between p_from and p_to
    )
    select jsonb_build_object(
      'membership_revenue', coalesce((select sum(amount) from pay), 0),
      'other_sales_revenue', coalesce((select sum(amount) from os), 0),
      'revenue_by_method', coalesce((select jsonb_agg(jsonb_build_object('label', pm, 'total', t))
                                     from (select pm, sum(amount) t from (select * from pay union all select * from os) u group by pm) s), '[]'::jsonb),
      'monthly_revenue', coalesce((select jsonb_agg(jsonb_build_object('month', m, 'total', t) order by m)
                                   from (select to_char(d, 'YYYY-MM') m, sum(amount) t from (select * from pay union all select * from os) u group by 1) s), '[]'::jsonb)
    ) into v_rev;
    v := v || v_rev || jsonb_build_object(
      'revenue_total', (v_rev->>'membership_revenue')::numeric + (v_rev->>'other_sales_revenue')::numeric,
      'net_operating', (v_rev->>'membership_revenue')::numeric + (v_rev->>'other_sales_revenue')::numeric - (v->>'paid_total')::numeric);
  end if;
  return v || jsonb_build_object('revenue_visible', v_show_revenue, 'from', p_from, 'to', p_to);
end $$;

-- ---------------------------------------------------------------------------
-- 8. grants: helpers private, RPCs to signed-in staff (each RPC checks its own permission)
-- ---------------------------------------------------------------------------
revoke all on function public.expense_paid_from(text), public.trg_expenses_before_insert(), public.expense_rpc_context(),
  public.trg_expenses_no_delete(), public.trg_expenses_after_insert(), public.expense_assert(text, uuid),
  public.expense_clean_text(text, integer), public.expense_check_fields(uuid, numeric, text, date, text),
  public.expense_check_attachment(uuid, text, text), public.expense_transition(uuid, text, text[], text)
  from public, anon, authenticated;
grant execute on function public.expense_paid_from(text), public.expense_rpc_context() to authenticated;  -- used inside trigger context

do $$
declare f text;
begin
  foreach f in array array[
    'public.create_expense(uuid, uuid, date, text, numeric, text, text, text, text, text, text, boolean)',
    'public.update_expense(uuid, timestamptz, uuid, date, text, numeric, text, text, text, uuid)',
    'public.approve_expense(uuid)', 'public.reject_expense(uuid, text)', 'public.mark_expense_paid(uuid)',
    'public.cancel_expense(uuid, text)', 'public.set_expense_attachment(uuid, text, text, text)',
    'public.save_expense_category(uuid, text, integer)', 'public.set_expense_category_active(uuid, boolean)',
    'public.expense_summary(uuid, date, date)']
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 9. private storage for invoices / receipts: <branch_id>/<file>, branch-scoped, no update / delete
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public) values ('expense-attachments', 'expense-attachments', false)
on conflict (id) do nothing;
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'storage' and table_name = 'buckets' and column_name = 'file_size_limit') then
    execute $q$update storage.buckets set file_size_limit = 10485760,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] where id = 'expense-attachments'$q$;
  end if;
end $$;

create or replace function public.expense_attachment_branch(p_name text)
returns uuid language plpgsql immutable set search_path = '' as $$
begin
  return split_part(p_name, '/', 1)::uuid;
exception when others then return null;
end $$;
grant execute on function public.expense_attachment_branch(text) to authenticated;

create policy "expense attachments read: expenses.view in branch" on storage.objects for select
  using (bucket_id = 'expense-attachments' and public.has_permission('expenses.view')
         and public.is_branch_staff(public.expense_attachment_branch(name)));
create policy "expense attachments upload: create/edit in branch" on storage.objects for insert
  with check (bucket_id = 'expense-attachments'
              and (public.has_permission('expenses.create') or public.has_permission('expenses.edit'))
              and public.is_branch_staff(public.expense_attachment_branch(name)));
