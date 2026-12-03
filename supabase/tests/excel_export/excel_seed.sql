-- LOCAL ONLY (throw-away test database, never Production). Sample data for the Export to Excel browser test,
-- created through the app's own RPCs: more members than the Members list shows (200), more expiring memberships than the
-- Expiring page shows (100), Arabic names/descriptions, and records in a second branch that a Nasr City user must never get.
select set_config('request.jwt.claims','{"role":"authenticated","sub":"aea7db27-3aaa-4701-aed2-f1b49127bdda"}',false);  -- local Super Admin

-- 105 Nasr City memberships ending within the next 7 days (One Month started 27 days ago)
select public.register_membership('11111111-1111-1111-1111-111111111111', 'XL Expiring ' || lpad(g::text, 3, '0'), '0103' || lpad(g::text, 7, '0'),
  (case when g % 2 = 0 then 'female' else 'male' end)::gender, null, null, (select id from membership_types where name = 'One Month'),
  'XLE-' || g, 1200, 0, current_date - 27, 'cash'::membership_payment_method, null, null, null, null, null, null, null, null, null)
from generate_series(1, 105) g;

-- 30 Nasr City memberships that already ended (One Month started 60 days ago)
select public.register_membership('11111111-1111-1111-1111-111111111111', 'XL Expired ' || lpad(g::text, 3, '0'), '0104' || lpad(g::text, 7, '0'),
  'male'::gender, null, null, (select id from membership_types where name = 'One Month'),
  'XLX-' || g, 1200, 0, current_date - 60, 'cash'::membership_payment_method, null, null, null, null, null, null, null, null, null)
from generate_series(1, 30) g;

-- 130 long Nasr City memberships (Annual started 10 days ago) — pushes the member count past the list's 200 rows
select public.register_membership('11111111-1111-1111-1111-111111111111', 'XL Active ' || lpad(g::text, 3, '0'), '0105' || lpad(g::text, 7, '0'),
  'female'::gender, null, null, (select id from membership_types where name = 'Annual'),
  'XLA-' || g, 9900, 0, current_date - 10, 'visa'::membership_payment_method, null, null, null, null, null, null, null, null, null)
from generate_series(1, 130) g;

-- Arabic name, expiring, Nasr City
select public.register_membership('11111111-1111-1111-1111-111111111111', 'محمد أحمد علي', '01099990001', 'male'::gender, null, null,
  (select id from membership_types where name = 'One Month'), 'XLAR-1', 1200, 0, current_date - 26, 'cash'::membership_payment_method,
  null, null, null, null, null, null, null, null, null);

-- 3 expiring memberships in Maadi: a Nasr City user must never export these
select public.register_membership('22222222-2222-2222-2222-222222222222', 'XL Maadi Expiring ' || g, '0106' || lpad(g::text, 7, '0'),
  'male'::gender, null, null, (select id from membership_types where name = 'One Month'),
  'XLM-' || g, 1200, 0, current_date - 27, 'cash'::membership_payment_method, null, null, null, null, null, null, null, null, null)
from generate_series(1, 3) g;

-- Expenses: an Arabic description in Nasr City (as the Nasr manager) and one in Maadi (as the Maadi manager)
select set_config('request.jwt.claims','{"role":"authenticated","sub":"aaaa0001-0000-4000-8000-000000000001"}',false);
select public.create_expense('11111111-1111-1111-1111-111111111111', (select id from public.expense_categories where name = 'Utilities (Electricity, Water, Internet)'),
  current_date, 'فاتورة كهرباء — نوفمبر', 1234.56, 'instapay', 'شركة الكهرباء');
select set_config('request.jwt.claims','{"role":"authenticated","sub":"aaaa0010-0000-4000-8000-000000000010"}',false);
select public.create_expense('22222222-2222-2222-2222-222222222222', (select id from public.expense_categories where name = 'Rent'),
  current_date, 'XL Maadi only rent', 5000, 'bank_transfer', 'Maadi Landlord');
select set_config('request.jwt.claims','',false);
