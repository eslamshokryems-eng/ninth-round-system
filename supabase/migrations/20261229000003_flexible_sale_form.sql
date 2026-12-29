-- Flexible sale form: months + extra days, bonus period, % discount, automatic receipt number, split payments,
-- balance due. Prompt 3 of the Dec 29 build list. Builds on 20261229000001 (cairo_today) and 20261229000002
-- (normalize_eg_mobile).
--
-- What it adds
--   * memberships.bonus_days (free time, kept apart from paid time), discount_type / discount_value (what was typed:
--     an amount or a percent; memberships.discount stays the amount, so final_price is unchanged), tracks_balance
--     (true for sales made with the new form; only those show a balance due, so old rows whose payment was deleted do
--     not suddenly look unpaid), receipt_number_auto.
--   * members.phone_2 (second phone).
--   * branch_sale_settings: max_discount_percent_without_approval (default 10) and max_bonus_days_without_approval
--     (default 31, so a one-month bonus never needs a manager). Above either: branch_manager / super_admin only.
--   * branch_receipt_counters + next_receipt_number(): per-branch automatic receipt numbers "R<n>-000001", unique,
--     gap-tolerant (a number taken by hand is skipped).
--   * The four sale RPCs (register_membership, renew_membership, sell_additional_membership, convert_lead_to_member)
--     keep every existing argument and behaviour, and gain optional "terms" arguments:
--       p_payments jsonb [{method, amount, reference}]   one membership_payments row each; payment_status from the sum
--       p_duration_months / p_extra_days                  duration = months + days (default: the package's days)
--       p_bonus_months / p_bonus_days                     free time added after the paid end date
--       p_discount_type / p_discount_value                'amount' or 'percent'
--       p_receipt_reason                                  super admin typing a receipt number by hand
--       p_phone_2 (register / convert)
--     When any terms argument is given ("new form"), the receipt number is automatic for everyone except a super
--     admin who types one with a reason, the discount / bonus limits apply, and the phone is checked and saved as
--     01xxxxxxxxx. Without terms arguments the call behaves exactly as before (old screens keep working until the
--     new ones are deployed).
--   * collect_membership_balance(): pay the rest later (reception, branch_manager, super_admin; sales_employee for
--     their own sales), one receipt row per payment, payment_status flips to paid when the balance reaches 0.
--   * membership_balances view (security_invoker): final price, paid, balance for every tracked membership.
--   * The two sales guards from 20261226000001 let these functions record a sales employee's split payments and
--     balance payments (received_by is still forced to the caller). Everything else in them is unchanged.
--
-- Apply on its own (never `supabase db push`). Rollback: supabase/rollback/flexible_sale_form_rollback.sql.

-- ---------------------------------------------------------------------------
-- Columns
-- ---------------------------------------------------------------------------
alter table public.memberships
  add column bonus_days integer not null default 0 check (bonus_days between 0 and 400),
  add column discount_type text not null default 'amount' check (discount_type in ('amount', 'percent')),
  add column discount_value numeric(10,2) not null default 0 check (discount_value >= 0),
  add column tracks_balance boolean not null default false,
  add column receipt_number_auto boolean not null default false;

comment on column public.memberships.bonus_days is 'Free days after the paid end date (included in end_date).';
comment on column public.memberships.tracks_balance is 'Sold with the flexible sale form: balance = final_price - payments.';

alter table public.members add column phone_2 text;

-- ---------------------------------------------------------------------------
-- Settings
-- ---------------------------------------------------------------------------
create table public.branch_sale_settings (
  branch_id uuid primary key references public.branches(id) on delete cascade,
  max_discount_percent_without_approval numeric(5,2) not null default 10 check (max_discount_percent_without_approval between 0 and 100),
  max_bonus_days_without_approval integer not null default 31 check (max_bonus_days_without_approval between 0 and 400),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) on delete set null
);

alter table public.branch_sale_settings enable row level security;
create policy "branch staff read sale settings" on public.branch_sale_settings for select using (public.is_branch_staff(branch_id));
create policy "branch manager manages sale settings" on public.branch_sale_settings for all
  using (public.is_super_admin() or public.is_branch_admin(branch_id))
  with check (public.is_super_admin() or public.is_branch_admin(branch_id));
grant select, insert, update on public.branch_sale_settings to authenticated;

-- ---------------------------------------------------------------------------
-- Receipt numbers
-- ---------------------------------------------------------------------------
create table public.branch_receipt_counters (
  branch_id uuid primary key references public.branches(id) on delete cascade,
  prefix text not null unique,
  last_value bigint not null default 0
);

alter table public.branch_receipt_counters enable row level security;
revoke all on public.branch_receipt_counters from anon, authenticated;

create or replace function public.next_receipt_number(p_branch_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prefix text;
  v_value bigint;
  v_number text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('receipt_counter', 0));
  select prefix into v_prefix from public.branch_receipt_counters where branch_id = p_branch_id;
  if v_prefix is null then
    v_prefix := 'R' || (select count(*) + 1 from public.branch_receipt_counters);
    while exists (select 1 from public.branch_receipt_counters where prefix = v_prefix) loop
      v_prefix := v_prefix || 'X';
    end loop;
    insert into public.branch_receipt_counters (branch_id, prefix, last_value) values (p_branch_id, v_prefix, 0);
  end if;
  loop
    update public.branch_receipt_counters set last_value = last_value + 1 where branch_id = p_branch_id
    returning last_value into v_value;
    v_number := v_prefix || '-' || pg_catalog.lpad(v_value::text, 6, '0');
    exit when not exists (select 1 from public.memberships where receipt_number = v_number);
  end loop;
  return v_number;
end;
$$;

revoke execute on function public.next_receipt_number(uuid) from public, anon;
grant execute on function public.next_receipt_number(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Sale helpers (used by the four RPCs)
-- ---------------------------------------------------------------------------
-- Dates, discount and approvals for one sale. Raises on anything the caller may not do.
create or replace function public.sale_terms(
  p_branch_id uuid,
  p_membership_type_id uuid,
  p_start_date date,
  p_price numeric,
  p_discount numeric,
  p_duration_months integer,
  p_extra_days integer,
  p_bonus_months integer,
  p_bonus_days integer,
  p_discount_type text,
  p_discount_value numeric,
  p_new_form boolean,
  out paid_end_date date,
  out end_date date,
  out bonus_days integer,
  out discount numeric,
  out discount_type text,
  out discount_value numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_duration_days integer;
  v_role text := public.auth_role();
  v_max_pct numeric;
  v_max_bonus integer;
  v_pct numeric;
begin
  select t.duration_days into v_duration_days from public.membership_types t where t.id = p_membership_type_id and t.is_active;
  if v_duration_days is null then
    raise exception 'Unknown or inactive membership type: %', p_membership_type_id;
  end if;
  if p_start_date is null then
    raise exception 'INVALID_START_DATE' using errcode = '22023';
  end if;
  if coalesce(p_duration_months, 0) not between 0 and 24 or coalesce(p_extra_days, 0) not between 0 and 366
     or coalesce(p_bonus_months, 0) not between 0 and 12 or coalesce(p_bonus_days, 0) not between 0 and 366 then
    raise exception 'INVALID_DURATION: months 0-24, days 0-366, bonus months 0-12' using errcode = '22023';
  end if;

  if p_duration_months is null then
    paid_end_date := p_start_date + v_duration_days + coalesce(p_extra_days, 0);
  else
    paid_end_date := (p_start_date + pg_catalog.make_interval(months => p_duration_months))::date + coalesce(p_extra_days, 0);
    if paid_end_date <= p_start_date then
      raise exception 'INVALID_DURATION: choose at least one day' using errcode = '22023';
    end if;
  end if;

  end_date := (paid_end_date + pg_catalog.make_interval(months => coalesce(p_bonus_months, 0)))::date + coalesce(p_bonus_days, 0);
  bonus_days := end_date - paid_end_date;

  if p_price is null or p_price < 0 then
    raise exception 'INVALID_PRICE' using errcode = '22023';
  end if;
  if p_discount_type is null then
    discount_type := 'amount';
    discount := coalesce(p_discount, 0);
    discount_value := discount;
  elsif p_discount_type = 'amount' then
    discount_type := 'amount';
    discount := coalesce(p_discount_value, 0);
    discount_value := discount;
  elsif p_discount_type = 'percent' then
    if coalesce(p_discount_value, 0) not between 0 and 100 then
      raise exception 'INVALID_DISCOUNT: a percent discount is 0 to 100' using errcode = '22023';
    end if;
    discount_type := 'percent';
    discount_value := coalesce(p_discount_value, 0);
    discount := pg_catalog.round(p_price * discount_value / 100, 2);
  else
    raise exception 'INVALID_DISCOUNT_TYPE' using errcode = '22023';
  end if;
  if discount < 0 or discount > p_price then
    raise exception 'INVALID_DISCOUNT: the discount must be between 0 and the price' using errcode = '22023';
  end if;

  if p_new_form and v_role is distinct from 'branch_manager' and v_role is distinct from 'super_admin' then
    select coalesce(s.max_discount_percent_without_approval, 10), coalesce(s.max_bonus_days_without_approval, 31)
      into v_max_pct, v_max_bonus
    from (select 1) one left join public.branch_sale_settings s on s.branch_id = p_branch_id;
    v_pct := case when p_price > 0 then discount * 100 / p_price else 0 end;
    if v_pct > v_max_pct + 0.001 then
      raise exception 'DISCOUNT_NEEDS_APPROVAL: discounts above % percent need a branch manager', v_max_pct using errcode = '42501';
    end if;
    if bonus_days > v_max_bonus then
      raise exception 'BONUS_NEEDS_APPROVAL: bonus time above % days needs a branch manager', v_max_bonus using errcode = '42501';
    end if;
  end if;
end;
$$;

revoke execute on function public.sale_terms(uuid, uuid, date, numeric, numeric, integer, integer, integer, integer, text, numeric, boolean) from public, anon;
grant execute on function public.sale_terms(uuid, uuid, date, numeric, numeric, integer, integer, integer, integer, text, numeric, boolean) to authenticated, service_role;

-- Validates a payments array; returns its total. Raises on bad rows or when it is more than the final price.
create or replace function public.sale_payments_total(p_payments jsonb, p_final numeric)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_item jsonb;
  v_total numeric := 0;
  v_amount numeric;
begin
  if p_payments is null then
    return null;
  end if;
  if pg_catalog.jsonb_typeof(p_payments) <> 'array' or pg_catalog.jsonb_array_length(p_payments) > 6 then
    raise exception 'INVALID_PAYMENTS: send up to 6 payments' using errcode = '22023';
  end if;
  for v_item in select * from pg_catalog.jsonb_array_elements(p_payments) loop
    if coalesce(v_item->>'method', '') not in ('cash', 'visa', 'instapay', 'vodafone_cash') then
      raise exception 'INVALID_PAYMENTS: unknown payment method %', coalesce(v_item->>'method', 'null') using errcode = '22023';
    end if;
    v_amount := (v_item->>'amount')::numeric;
    if v_amount is null or v_amount <= 0 or pg_catalog.round(v_amount, 2) <> v_amount then
      raise exception 'INVALID_PAYMENTS: each amount must be more than 0 with at most 2 decimals' using errcode = '22023';
    end if;
    v_total := v_total + v_amount;
  end loop;
  if v_total > p_final then
    raise exception 'PAYMENTS_ABOVE_PRICE: payments (%) are more than the final price (%)', v_total, p_final using errcode = '22023';
  end if;
  return v_total;
end;
$$;

grant execute on function public.sale_payments_total(jsonb, numeric) to authenticated, service_role;

-- The largest payment's method (memberships.payment_method is not null), or the legacy method.
create or replace function public.sale_main_method(p_payments jsonb, p_fallback public.membership_payment_method)
returns public.membership_payment_method
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    (select (e->>'method')::public.membership_payment_method
       from pg_catalog.jsonb_array_elements(coalesce(p_payments, '[]'::jsonb)) e
      order by (e->>'amount')::numeric desc limit 1),
    p_fallback, 'cash'::public.membership_payment_method);
$$;

grant execute on function public.sale_main_method(jsonb, public.membership_payment_method) to authenticated, service_role;

create or replace function public.payment_status_for(p_paid numeric, p_final numeric)
returns public.membership_payment_status
language sql
immutable
set search_path = ''
as $$
  select case when coalesce(p_paid, 0) >= p_final then 'paid'::public.membership_payment_status
              when coalesce(p_paid, 0) > 0 then 'partial'::public.membership_payment_status
              else 'unpaid'::public.membership_payment_status end;
$$;

grant execute on function public.payment_status_for(numeric, numeric) to authenticated, service_role;

-- Inserts the payment rows (security invoker: RLS and the sales guard apply; the guard lets a sales employee record
-- several rows here because ninth.payment_rpc is on). It lives in a schema the API does not expose, so a client
-- cannot call it directly: only the sale RPCs and collect_membership_balance() (which check the sale first) can.
create schema if not exists ninth_private;
revoke all on schema ninth_private from public;
grant usage on schema ninth_private to authenticated, service_role;

create or replace function ninth_private.sale_insert_payments(p_membership_id uuid, p_payments jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_item jsonb;
begin
  perform pg_catalog.set_config('ninth.payment_rpc', 'on', true);
  for v_item in select * from pg_catalog.jsonb_array_elements(p_payments) loop
    insert into public.membership_payments (membership_id, amount, payment_method, reference_number, received_by)
    values (p_membership_id, (v_item->>'amount')::numeric, (v_item->>'method')::public.membership_payment_method,
            nullif(pg_catalog.btrim(coalesce(v_item->>'reference', '')), ''), auth.uid());
  end loop;
  perform pg_catalog.set_config('ninth.payment_rpc', 'off', true);
end;
$$;

revoke execute on function ninth_private.sale_insert_payments(uuid, jsonb) from public, anon;
grant execute on function ninth_private.sale_insert_payments(uuid, jsonb) to authenticated, service_role;

-- Receipt number for a sale. New form: automatic, except a super admin typing one with a reason.
create or replace function public.sale_receipt_number(p_branch_id uuid, p_typed text, p_new_form boolean, p_reason text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_typed text := nullif(pg_catalog.btrim(coalesce(p_typed, '')), '');
begin
  if not p_new_form then
    return coalesce(v_typed, public.next_receipt_number(p_branch_id));
  end if;
  if v_typed is not null and public.auth_role() = 'super_admin' then
    if nullif(pg_catalog.btrim(coalesce(p_reason, '')), '') is null then
      raise exception 'RECEIPT_REASON_REQUIRED: a reason is required to type a receipt number by hand' using errcode = '22023';
    end if;
    return v_typed;
  end if;
  return public.next_receipt_number(p_branch_id);
end;
$$;

revoke execute on function public.sale_receipt_number(uuid, text, boolean, text) from public, anon;
grant execute on function public.sale_receipt_number(uuid, text, boolean, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Sales guards (20261226000001): let the functions above record split / balance payments for a sales employee
-- ---------------------------------------------------------------------------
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

  -- collect_membership_balance(): only payment_status may change, and only for the caller's own sale (checked there).
  if coalesce(pg_catalog.current_setting('ninth.payment_rpc', true), '') = 'on' then
    if (new.member_id, new.branch_id, new.membership_type_id, new.membership_number, new.receipt_number,
        new.price, new.discount, new.payment_method, new.start_date, new.end_date, new.notes, new.sold_by, new.created_by)
       is not distinct from
       (old.member_id, old.branch_id, old.membership_type_id, old.membership_number, old.receipt_number,
        old.price, old.discount, old.payment_method, old.start_date, old.end_date, old.notes, old.sold_by, old.created_by) then
      return new;
    end if;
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

  -- Split payments at sale and balance payments: the calling function already checked that the sale is the caller's.
  if coalesce(pg_catalog.current_setting('ninth.payment_rpc', true), '') = 'on' then
    return new;
  end if;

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

-- ---------------------------------------------------------------------------
-- register_membership
-- ---------------------------------------------------------------------------
drop function public.register_membership(uuid, text, text, public.gender, date, text, uuid, text, numeric, numeric, date,
  public.membership_payment_method, text, text, text, text, text, uuid, integer, public.program_type, uuid);

create function public.register_membership(
  p_branch_id uuid, p_full_name text, p_phone text, p_gender public.gender, p_date_of_birth date, p_national_id text,
  p_membership_type_id uuid, p_receipt_number text, p_price numeric, p_discount numeric, p_start_date date,
  p_payment_method public.membership_payment_method, p_notes text,
  p_address text default null, p_emergency_contact_name text default null, p_emergency_contact_phone text default null,
  p_photo_url text default null, p_coach_id uuid default null, p_session_count integer default null,
  p_program_type public.program_type default null, p_sold_by uuid default null,
  -- new form (all optional)
  p_payments jsonb default null, p_duration_months integer default null, p_extra_days integer default null,
  p_bonus_months integer default null, p_bonus_days integer default null, p_discount_type text default null,
  p_discount_value numeric default null, p_receipt_reason text default null, p_phone_2 text default null
)
returns table (member_id uuid, membership_id uuid, membership_number text, member_qr_code text)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_member_id uuid;
  v_membership_id uuid;
  v_membership_number text;
  v_qr_code text;
  v_new boolean := p_payments is not null or p_duration_months is not null or p_extra_days is not null
                   or p_bonus_months is not null or p_bonus_days is not null or p_discount_type is not null;
  v_terms record;
  v_final numeric;
  v_paid numeric;
  v_receipt text;
  v_phone text := p_phone;
  v_phone_2 text := nullif(btrim(coalesce(p_phone_2, '')), '');
begin
  select * into v_terms from sale_terms(p_branch_id, p_membership_type_id, p_start_date, p_price, p_discount,
    p_duration_months, p_extra_days, p_bonus_months, p_bonus_days, p_discount_type, p_discount_value, v_new);
  v_final := greatest(p_price - v_terms.discount, 0);

  if v_new then
    v_phone := '0' || right(coalesce(normalize_eg_mobile(p_phone), ''), 10);
    if normalize_eg_mobile(p_phone) is null then
      raise exception 'INVALID_PHONE: enter an Egyptian mobile number (11 digits starting 01)' using errcode = '22023';
    end if;
    if v_phone_2 is not null then
      if normalize_eg_mobile(v_phone_2) is null then
        raise exception 'INVALID_PHONE: the second phone is not an Egyptian mobile number' using errcode = '22023';
      end if;
      v_phone_2 := '0' || right(normalize_eg_mobile(v_phone_2), 10);
    end if;
  end if;
  v_paid := coalesce(sale_payments_total(p_payments, v_final), v_final);
  v_receipt := sale_receipt_number(p_branch_id, p_receipt_number, v_new, p_receipt_reason);

  insert into members (
    branch_id, full_name, phone, phone_2, gender, date_of_birth, national_id,
    address, emergency_contact_name, emergency_contact_phone, profile_image_url, created_by
  )
  values (
    p_branch_id, p_full_name, v_phone, v_phone_2, p_gender, p_date_of_birth, p_national_id,
    p_address, p_emergency_contact_name, p_emergency_contact_phone, p_photo_url, auth.uid()
  )
  returning id, members.qr_code into v_member_id, v_qr_code;

  insert into memberships (
    member_id, branch_id, membership_type_id, receipt_number, price, discount,
    start_date, end_date, payment_method, notes, coach_id, session_count, program_type, sold_by, created_by,
    bonus_days, discount_type, discount_value, tracks_balance, receipt_number_auto, payment_status
  )
  values (
    v_member_id, p_branch_id, p_membership_type_id, v_receipt, p_price, v_terms.discount,
    p_start_date, v_terms.end_date, sale_main_method(p_payments, p_payment_method), p_notes, p_coach_id, p_session_count,
    p_program_type, p_sold_by, auth.uid(),
    v_terms.bonus_days, v_terms.discount_type, v_terms.discount_value, v_new and p_payments is not null,
    v_receipt is distinct from nullif(btrim(coalesce(p_receipt_number, '')), ''),
    case when v_new and p_payments is not null then payment_status_for(v_paid, v_final) else 'unpaid'::membership_payment_status end
  )
  returning id, memberships.membership_number into v_membership_id, v_membership_number;

  if p_payments is null then
    insert into membership_payments (membership_id, amount, payment_method, received_by)
    values (v_membership_id, v_final, p_payment_method, auth.uid());
  else
    perform ninth_private.sale_insert_payments(v_membership_id, p_payments);
  end if;

  perform log_audit_event(
    'create_membership', 'membership', v_membership_id, null,
    jsonb_build_object(
      'member_id', v_member_id, 'membership_number', v_membership_number,
      'coach_id', p_coach_id, 'session_count', p_session_count,
      'price', p_price, 'discount', v_terms.discount, 'start_date', p_start_date, 'end_date', v_terms.end_date,
      'bonus_days', v_terms.bonus_days, 'discount_type', v_terms.discount_type, 'discount_value', v_terms.discount_value,
      'paid', v_paid, 'receipt_number', v_receipt
    ),
    jsonb_build_object('new_form', v_new, 'receipt_reason', p_receipt_reason)
  );

  return query select v_member_id, v_membership_id, v_membership_number, v_qr_code;
end;
$$;

-- ---------------------------------------------------------------------------
-- renew_membership (also Upgrade)
-- ---------------------------------------------------------------------------
drop function public.renew_membership(uuid, uuid, text, numeric, numeric, public.membership_payment_method, text, uuid,
  integer, public.program_type, uuid, date);

create function public.renew_membership(
  p_member_id uuid, p_membership_type_id uuid, p_receipt_number text, p_price numeric, p_discount numeric,
  p_payment_method public.membership_payment_method, p_notes text,
  p_coach_id uuid default null, p_session_count integer default null, p_program_type public.program_type default null,
  p_sold_by uuid default null, p_start_date date default null,
  p_payments jsonb default null, p_duration_months integer default null, p_extra_days integer default null,
  p_bonus_months integer default null, p_bonus_days integer default null, p_discount_type text default null,
  p_discount_value numeric default null, p_receipt_reason text default null
)
returns table (membership_id uuid, membership_number text, start_date date, end_date date)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_branch_id uuid;
  v_current_end_date date;
  v_start_date date;
  v_membership_id uuid;
  v_membership_number text;
  v_new boolean := p_payments is not null or p_duration_months is not null or p_extra_days is not null
                   or p_bonus_months is not null or p_bonus_days is not null or p_discount_type is not null;
  v_terms record;
  v_final numeric;
  v_paid numeric;
  v_receipt text;
begin
  select branch_id into v_branch_id from members where id = p_member_id;
  if v_branch_id is null then
    raise exception 'Unknown member: %', p_member_id;
  end if;

  select memberships.end_date into v_current_end_date
  from memberships where member_id = p_member_id and status = 'active'
  order by memberships.end_date desc limit 1;

  v_start_date := coalesce(p_start_date, greatest(coalesce(v_current_end_date, current_date), current_date));

  select * into v_terms from sale_terms(v_branch_id, p_membership_type_id, v_start_date, p_price, p_discount,
    p_duration_months, p_extra_days, p_bonus_months, p_bonus_days, p_discount_type, p_discount_value, v_new);
  v_final := greatest(p_price - v_terms.discount, 0);
  v_paid := coalesce(sale_payments_total(p_payments, v_final), v_final);
  v_receipt := sale_receipt_number(v_branch_id, p_receipt_number, v_new, p_receipt_reason);

  update memberships set status = 'expired'
  where member_id = p_member_id and status = 'active';

  insert into memberships (
    member_id, branch_id, membership_type_id, receipt_number, price, discount,
    start_date, end_date, payment_method, notes, coach_id, session_count, program_type, sold_by, created_by,
    bonus_days, discount_type, discount_value, tracks_balance, receipt_number_auto, payment_status
  )
  values (
    p_member_id, v_branch_id, p_membership_type_id, v_receipt, p_price, v_terms.discount,
    v_start_date, v_terms.end_date, sale_main_method(p_payments, p_payment_method), p_notes, p_coach_id, p_session_count,
    p_program_type, p_sold_by, auth.uid(),
    v_terms.bonus_days, v_terms.discount_type, v_terms.discount_value, v_new and p_payments is not null,
    v_receipt is distinct from nullif(btrim(coalesce(p_receipt_number, '')), ''),
    case when v_new and p_payments is not null then payment_status_for(v_paid, v_final) else 'unpaid'::membership_payment_status end
  )
  returning id, memberships.membership_number into v_membership_id, v_membership_number;

  if p_payments is null then
    insert into membership_payments (membership_id, amount, payment_method, received_by)
    values (v_membership_id, v_final, p_payment_method, auth.uid());
  else
    perform ninth_private.sale_insert_payments(v_membership_id, p_payments);
  end if;

  perform log_audit_event(
    'renew_membership', 'membership', v_membership_id,
    jsonb_build_object('previous_end_date', v_current_end_date),
    jsonb_build_object(
      'member_id', p_member_id, 'membership_number', v_membership_number,
      'coach_id', p_coach_id, 'session_count', p_session_count,
      'price', p_price, 'discount', v_terms.discount, 'start_date', v_start_date, 'end_date', v_terms.end_date,
      'manual_start_date', p_start_date is not null, 'bonus_days', v_terms.bonus_days,
      'discount_type', v_terms.discount_type, 'discount_value', v_terms.discount_value, 'paid', v_paid, 'receipt_number', v_receipt
    ),
    jsonb_build_object('new_form', v_new, 'receipt_reason', p_receipt_reason)
  );

  return query select v_membership_id, v_membership_number, v_start_date, v_terms.end_date;
end;
$$;

-- ---------------------------------------------------------------------------
-- sell_additional_membership (Add Package)
-- ---------------------------------------------------------------------------
drop function public.sell_additional_membership(uuid, uuid, text, numeric, numeric, date, public.membership_payment_method,
  text, uuid, integer, public.program_type, uuid);

create function public.sell_additional_membership(
  p_member_id uuid, p_membership_type_id uuid, p_receipt_number text, p_price numeric, p_discount numeric,
  p_start_date date, p_payment_method public.membership_payment_method, p_notes text,
  p_coach_id uuid default null, p_session_count integer default null, p_program_type public.program_type default null,
  p_sold_by uuid default null,
  p_payments jsonb default null, p_duration_months integer default null, p_extra_days integer default null,
  p_bonus_months integer default null, p_bonus_days integer default null, p_discount_type text default null,
  p_discount_value numeric default null, p_receipt_reason text default null
)
returns table (membership_id uuid, membership_number text, start_date date, end_date date)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_branch_id uuid;
  v_membership_id uuid;
  v_membership_number text;
  v_new boolean := p_payments is not null or p_duration_months is not null or p_extra_days is not null
                   or p_bonus_months is not null or p_bonus_days is not null or p_discount_type is not null;
  v_terms record;
  v_final numeric;
  v_paid numeric;
  v_receipt text;
begin
  select branch_id into v_branch_id from members where id = p_member_id;
  if v_branch_id is null then
    raise exception 'Unknown member: %', p_member_id;
  end if;

  select * into v_terms from sale_terms(v_branch_id, p_membership_type_id, p_start_date, p_price, p_discount,
    p_duration_months, p_extra_days, p_bonus_months, p_bonus_days, p_discount_type, p_discount_value, v_new);
  v_final := greatest(p_price - v_terms.discount, 0);
  v_paid := coalesce(sale_payments_total(p_payments, v_final), v_final);
  v_receipt := sale_receipt_number(v_branch_id, p_receipt_number, v_new, p_receipt_reason);

  insert into memberships (
    member_id, branch_id, membership_type_id, receipt_number, price, discount,
    start_date, end_date, payment_method, notes, coach_id, session_count, program_type, sold_by, created_by,
    bonus_days, discount_type, discount_value, tracks_balance, receipt_number_auto, payment_status
  )
  values (
    p_member_id, v_branch_id, p_membership_type_id, v_receipt, p_price, v_terms.discount,
    p_start_date, v_terms.end_date, sale_main_method(p_payments, p_payment_method), p_notes, p_coach_id, p_session_count,
    p_program_type, p_sold_by, auth.uid(),
    v_terms.bonus_days, v_terms.discount_type, v_terms.discount_value, v_new and p_payments is not null,
    v_receipt is distinct from nullif(btrim(coalesce(p_receipt_number, '')), ''),
    case when v_new and p_payments is not null then payment_status_for(v_paid, v_final) else 'unpaid'::membership_payment_status end
  )
  returning id, memberships.membership_number into v_membership_id, v_membership_number;

  if p_payments is null then
    insert into membership_payments (membership_id, amount, payment_method, received_by)
    values (v_membership_id, v_final, p_payment_method, auth.uid());
  else
    perform ninth_private.sale_insert_payments(v_membership_id, p_payments);
  end if;

  perform log_audit_event(
    'sell_additional_membership', 'membership', v_membership_id, null,
    jsonb_build_object('member_id', p_member_id, 'membership_number', v_membership_number, 'price', p_price,
      'discount', v_terms.discount, 'start_date', p_start_date, 'end_date', v_terms.end_date, 'bonus_days', v_terms.bonus_days,
      'paid', v_paid, 'receipt_number', v_receipt),
    jsonb_build_object('new_form', v_new, 'receipt_reason', p_receipt_reason)
  );

  return query select v_membership_id, v_membership_number, p_start_date, v_terms.end_date;
end;
$$;

-- ---------------------------------------------------------------------------
-- convert_lead_to_member (Sales): same as before, passes the new form through to register_membership
-- ---------------------------------------------------------------------------
drop function public.convert_lead_to_member(uuid, uuid, text, numeric, numeric, date, public.membership_payment_method,
  text, text, date, text, text, text, text, uuid, integer);

create function public.convert_lead_to_member(
  p_lead_id uuid, p_membership_type_id uuid, p_receipt_number text, p_price numeric, p_discount numeric,
  p_start_date date, p_payment_method public.membership_payment_method, p_notes text,
  p_national_id text default null, p_date_of_birth date default null, p_address text default null,
  p_emergency_contact_name text default null, p_emergency_contact_phone text default null, p_photo_url text default null,
  p_coach_id uuid default null, p_session_count integer default null,
  p_program_type public.program_type default null, p_sold_by uuid default null,
  p_payments jsonb default null, p_duration_months integer default null, p_extra_days integer default null,
  p_bonus_months integer default null, p_bonus_days integer default null, p_discount_type text default null,
  p_discount_value numeric default null, p_receipt_reason text default null, p_phone_2 text default null
)
returns table (member_id uuid, membership_id uuid, membership_number text, member_qr_code text)
language plpgsql
security invoker
set search_path = public
as $$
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
$$;

revoke execute on function public.register_membership(uuid, text, text, public.gender, date, text, uuid, text, numeric, numeric, date, public.membership_payment_method, text, text, text, text, text, uuid, integer, public.program_type, uuid, jsonb, integer, integer, integer, integer, text, numeric, text, text) from public, anon;
grant execute on function public.register_membership(uuid, text, text, public.gender, date, text, uuid, text, numeric, numeric, date, public.membership_payment_method, text, text, text, text, text, uuid, integer, public.program_type, uuid, jsonb, integer, integer, integer, integer, text, numeric, text, text) to authenticated, service_role;
revoke execute on function public.renew_membership(uuid, uuid, text, numeric, numeric, public.membership_payment_method, text, uuid, integer, public.program_type, uuid, date, jsonb, integer, integer, integer, integer, text, numeric, text) from public, anon;
grant execute on function public.renew_membership(uuid, uuid, text, numeric, numeric, public.membership_payment_method, text, uuid, integer, public.program_type, uuid, date, jsonb, integer, integer, integer, integer, text, numeric, text) to authenticated, service_role;
revoke execute on function public.sell_additional_membership(uuid, uuid, text, numeric, numeric, date, public.membership_payment_method, text, uuid, integer, public.program_type, uuid, jsonb, integer, integer, integer, integer, text, numeric, text) from public, anon;
grant execute on function public.sell_additional_membership(uuid, uuid, text, numeric, numeric, date, public.membership_payment_method, text, uuid, integer, public.program_type, uuid, jsonb, integer, integer, integer, integer, text, numeric, text) to authenticated, service_role;
revoke execute on function public.convert_lead_to_member(uuid, uuid, text, numeric, numeric, date, public.membership_payment_method, text, text, date, text, text, text, text, uuid, integer, public.program_type, uuid, jsonb, integer, integer, integer, integer, text, numeric, text, text) from public, anon;
grant execute on function public.convert_lead_to_member(uuid, uuid, text, numeric, numeric, date, public.membership_payment_method, text, text, date, text, text, text, text, uuid, integer, public.program_type, uuid, jsonb, integer, integer, integer, integer, text, numeric, text, text) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Balances
-- ---------------------------------------------------------------------------
create view public.membership_balances with (security_invoker = true) as
select ms.id as membership_id, ms.member_id, ms.branch_id, ms.final_price,
       coalesce(p.paid, 0) as paid,
       greatest(ms.final_price - coalesce(p.paid, 0), 0) as balance,
       ms.payment_status, ms.sold_by, ms.receipt_number, ms.start_date, ms.end_date, ms.status
from public.memberships ms
left join lateral (select sum(mp.amount) as paid from public.membership_payments mp where mp.membership_id = ms.id) p on true
where ms.tracks_balance;

comment on view public.membership_balances is 'Memberships sold with the flexible sale form: final price, paid so far, balance due. RLS of memberships / membership_payments applies (security_invoker).';
grant select on public.membership_balances to authenticated;

create or replace function public.collect_membership_balance(p_membership_id uuid, p_payments jsonb)
returns table (paid numeric, balance numeric, payment_status public.membership_payment_status)
language plpgsql
security invoker
set search_path = public
as $$
#variable_conflict use_column
declare
  v_role text := auth_role();
  v_ms memberships%rowtype;
  v_paid numeric;
  v_new_total numeric;
  v_balance numeric;
  v_status membership_payment_status;
begin
  if auth.uid() is null or v_role is null or v_role not in ('reception', 'sales_employee', 'branch_manager', 'super_admin') then
    raise exception 'NOT_AUTHORIZED: this account cannot collect payments' using errcode = '42501';
  end if;
  -- RLS: the caller must be able to see the membership (own branch).
  select * into v_ms from memberships where id = p_membership_id for update;
  if v_ms.id is null or not is_branch_staff(v_ms.branch_id) then
    raise exception 'MEMBERSHIP_NOT_FOUND' using errcode = 'P0002';
  end if;
  if v_role = 'sales_employee' and v_ms.sold_by is distinct from auth.uid() then
    raise exception 'NOT_AUTHORIZED: a sales account can only collect the balance of its own sales' using errcode = '42501';
  end if;
  if not v_ms.tracks_balance then
    raise exception 'NO_BALANCE_TRACKED: this membership was sold before balances were tracked' using errcode = '22023';
  end if;
  if p_payments is null or jsonb_typeof(p_payments) <> 'array' or jsonb_array_length(p_payments) = 0 then
    raise exception 'INVALID_PAYMENTS: add at least one payment' using errcode = '22023';
  end if;

  select coalesce(sum(mp.amount), 0) into v_paid from membership_payments mp where mp.membership_id = p_membership_id;
  v_balance := greatest(v_ms.final_price - v_paid, 0);
  if v_balance <= 0 then
    raise exception 'NOTHING_DUE: this membership is fully paid' using errcode = '22023';
  end if;
  v_new_total := sale_payments_total(p_payments, v_balance);

  perform ninth_private.sale_insert_payments(p_membership_id, p_payments);

  v_paid := v_paid + v_new_total;
  v_status := payment_status_for(v_paid, v_ms.final_price);
  perform set_config('ninth.payment_rpc', 'on', true);
  update memberships set payment_status = v_status where id = p_membership_id;
  perform set_config('ninth.payment_rpc', 'off', true);

  perform log_audit_event('collect_balance', 'membership', p_membership_id,
    jsonb_build_object('paid', v_paid - v_new_total, 'payment_status', v_ms.payment_status),
    jsonb_build_object('paid', v_paid, 'payment_status', v_status),
    jsonb_build_object('collected', v_new_total, 'payments', p_payments));

  return query select v_paid, greatest(v_ms.final_price - v_paid, 0), v_status;
end;
$$;

revoke execute on function public.collect_membership_balance(uuid, jsonb) from public, anon;
grant execute on function public.collect_membership_balance(uuid, jsonb) to authenticated, service_role;
