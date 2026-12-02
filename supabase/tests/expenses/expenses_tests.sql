-- LOCAL ONLY. Expenses Management (20261202000001): permissions, branch isolation, workflow, exactly-once payment,
-- cancellation, locking, categories, direct-API safety, attachments policy, audit trail and summary math.
-- Accounts come from tools/local-dev-stack seed + supabase/tests/sales_crm/browser_setup.sql.
\set ON_ERROR_STOP on
\pset tuples_only on
\set su      'reset role; select set_config(''request.jwt.claims'','''',false);'
\set admin   'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"aea7db27-3aaa-4701-aed2-f1b49127bdda"}'',false); set role authenticated;'
\set mgrN    'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"aaaa0001-0000-4000-8000-000000000001"}'',false); set role authenticated;'
\set mgrM    'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"aaaa0010-0000-4000-8000-000000000010"}'',false); set role authenticated;'
\set recN    'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"aaaa0031-0000-4000-8000-000000000031"}'',false); set role authenticated;'
\set salesN  'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"aaaa0021-0000-4000-8000-000000000021"}'',false); set role authenticated;'
\set coachN  'select set_config(''request.jwt.claims'',''{"role":"authenticated","sub":"aaaa0002-0000-4000-8000-000000000002"}'',false); set role authenticated;'
:su
create schema if not exists xt;
grant usage on schema xt to authenticated;
create table if not exists xt.ctx (k text primary key, v text);
grant all on xt.ctx to authenticated;
create or replace function xt.eq(id text, label text, got text, want text) returns text language sql as
  $$ select case when got is not distinct from want then 'PASS  ' else 'FAIL  ' end || id || ' ' || label
            || case when got is distinct from want then ' (got ' || coalesce(got,'NULL') || ', want ' || coalesce(want,'NULL') || ')' else '' end $$;
-- runs a statement as the CURRENT role; returns 'ok' or the error message (so permission failures are assertable)
create or replace function xt.try(q text) returns text language plpgsql as $$
begin execute q; return 'ok'; exception when others then return 'ERR: ' || sqlerrm; end $$;
grant execute on all functions in schema xt to authenticated;
create or replace function xt.put(k text, v text) returns void language sql as $$ insert into xt.ctx values (k, v) on conflict (k) do update set v = excluded.v $$;
create or replace function xt.get(k text) returns text language sql as $$ select v from xt.ctx where k = $1 $$;
grant execute on all functions in schema xt to authenticated;
truncate xt.ctx;
select xt.put('cat_rent', (select id::text from public.expense_categories where name = 'Rent'));
select xt.put('cat_util', (select id::text from public.expense_categories where legacy_key = 'utilities'));
select xt.put('N', '11111111-1111-1111-1111-111111111111');
select xt.put('M', '22222222-2222-2222-2222-222222222222');

-- ---------------------------------------------------------------- catalogue / permissions
select xt.eq('X01', 'six expense permissions; manager has 5 (not manage_categories); reception / sales / coach have none',
  (select count(*) from permissions where category = 'expenses')::text || '/' ||
  (select string_agg(role::text || '=' || n, ',' order by role::text) from (select r.role, count(rp.permission_key) n from (values ('branch_manager'::user_role), ('reception'), ('sales_employee'), ('coach')) r(role)
     left join role_permissions rp on rp.role = r.role and rp.permission_key like 'expenses.%' group by r.role) s),
  '6/branch_manager=5,coach=0,reception=0,sales_employee=0');
select xt.eq('X02', '10 default categories seeded, all active', (select count(*) || '/' || count(*) filter (where is_active) from expense_categories), '10/10');

-- ---------------------------------------------------------------- create + branch isolation
:mgrN
select xt.put('e1', (select id::text from public.create_expense((select xt.get('N'))::uuid, (select xt.get('cat_rent'))::uuid, date '2026-11-10', 'November rent', 15000, 'bank_transfer', 'Landlord', 'paid by transfer')));
:su
select xt.eq('X03', 'manager creates in own branch: numbered EXP-000001, pending, paid_from derived (bank transfer -> bank_account), created_by set',
  (select expense_number || '/' || status || '/' || paid_from || '/' || (created_by = 'aaaa0001-0000-4000-8000-000000000001') from expenses where id = xt.get('e1')::uuid),
  'EXP-000001/pending/bank_account/true');
:mgrN
select xt.eq('X04', 'manager cannot create in another branch', xt.try($q$select public.create_expense('22222222-2222-2222-2222-222222222222', (select id from public.expense_categories where name='Rent'), date '2026-11-10', 'x', 10, 'cash')$q$),
  'ERR: This expense belongs to another branch.');
:admin
select xt.put('eM', (select id::text from public.create_expense((select xt.get('M'))::uuid, (select xt.get('cat_util'))::uuid, date '2026-11-12', 'Maadi electricity', 900, 'cash', null, null, null, null, null, true)));
:mgrN
select xt.eq('X05', 'branch isolation: Nasr manager sees only Nasr expenses (not Maadi)', (select string_agg(description, ',') from public.expenses), 'November rent');
select xt.eq('X06', 'Nasr manager cannot approve / pay / cancel a Maadi expense',
  xt.try(format('select public.cancel_expense(%L, %L)', xt.get('eM'), 'not mine')), 'ERR: This expense belongs to another branch.');
:admin
select xt.eq('X07', 'super admin sees all branches; recording as paid in one step works', (select count(*) || '/' || (select status from public.expenses where id = xt.get('eM')::uuid) from public.expenses), '2/paid');

-- ---------------------------------------------------------------- roles without access
:recN
select xt.eq('X08', 'reception: reads nothing, cannot create', (select count(*)::text from public.expenses) || '/' ||
  xt.try($q$select public.create_expense('11111111-1111-1111-1111-111111111111', (select id from public.expense_categories limit 1), current_date, 'x', 10, 'cash')$q$),
  '0/ERR: You do not have permission to do this (expenses.create).');
select xt.eq('X09', 'reception cannot read categories either', (select count(*)::text from public.expense_categories), '0');
:salesN
select xt.eq('X10', 'sales employee: reads nothing', (select count(*)::text from public.expenses), '0');
:coachN
select xt.eq('X11', 'coach: reads nothing, cannot approve', (select count(*)::text from public.expenses) || '/' || xt.try(format('select public.approve_expense(%L)', xt.get('e1'))),
  '0/ERR: You do not have permission to do this (expenses.approve).');
:su
insert into user_permission_overrides (profile_id, permission_key, granted) values ('aaaa0031-0000-4000-8000-000000000031', 'expenses.view', true);
:recN
select xt.eq('X12', 'reception with an explicit expenses.view override reads own-branch expenses (still cannot create)',
  (select count(*)::text from public.expenses) || '/' || left(xt.try($q$select public.create_expense('11111111-1111-1111-1111-111111111111', (select id from public.expense_categories limit 1), current_date, 'x', 10, 'cash')$q$), 25),
  '1/ERR: You do not have perm');
:su
delete from user_permission_overrides where profile_id = 'aaaa0031-0000-4000-8000-000000000031';

-- ---------------------------------------------------------------- edit (pending only) + audit of changes
:mgrN
select xt.eq('X13', 'edit a pending expense (amount + method) works', xt.try(format(
  'select public.update_expense(%L, null, %L, date ''2026-11-10'', ''November rent'', 16000, ''cash'', ''Landlord'', null)', xt.get('e1'), xt.get('cat_rent'))), 'ok');
:su
select xt.eq('X14', 'edit audited with the changed fields; paid_from follows the new method',
  (select (metadata->'changed')::text from admin_audit_log where action = 'expense_edited' and target_id = xt.get('e1')::uuid) || '/' ||
  (select paid_from || '/' || amount from expenses where id = xt.get('e1')::uuid),
  '["amount", "payment_method", "notes"]/cash_drawer/16000.00');
:mgrN
select xt.eq('X15', 'stale edit (someone changed it meanwhile) is refused', left(xt.try(format(
  'select public.update_expense(%L, %L::timestamptz, %L, date ''2026-11-10'', ''x'', 1, ''cash'')', xt.get('e1'), '2000-01-01', xt.get('cat_rent'))), 40),
  'ERR: This expense was changed by someone');

-- ---------------------------------------------------------------- workflow: approve -> pay exactly once
select xt.eq('X16', 'pay before approval is refused', xt.try(format('select public.mark_expense_paid(%L)', xt.get('e1'))), 'ERR: Cannot pay an expense that is pending.');
select xt.eq('X17', 'approve', xt.try(format('select public.approve_expense(%L)', xt.get('e1'))), 'ok');
select xt.eq('X18', 'approved expense is locked for editing', left(xt.try(format(
  'select public.update_expense(%L, null, %L, date ''2026-11-10'', ''x'', 1, ''cash'')', xt.get('e1'), xt.get('cat_rent'))), 50),
  'ERR: Only pending expenses can be edited. This exp');
select xt.eq('X19', 'pay', xt.try(format('select public.mark_expense_paid(%L)', xt.get('e1'))), 'ok');
select xt.eq('X20', 'paying again is refused (exactly once)', xt.try(format('select public.mark_expense_paid(%L)', xt.get('e1'))), 'ERR: Cannot pay an expense that is paid.');
select xt.eq('X21', 'summary counts the paid expense once', (select (public.expense_summary((select xt.get('N'))::uuid, date '2026-11-01', date '2026-11-30')->>'paid_total')), '16000.00');

-- ---------------------------------------------------------------- reject / cancel / void
select xt.put('e2', (select id::text from public.create_expense((select xt.get('N'))::uuid, (select xt.get('cat_util'))::uuid, date '2026-11-15', 'Water bill', 450, 'cash')));
select xt.put('e3', (select id::text from public.create_expense((select xt.get('N'))::uuid, (select xt.get('cat_util'))::uuid, date '2026-11-16', 'Internet', 700, 'vodafone_cash')));
select xt.eq('X22', 'reject needs a reason', xt.try(format('select public.reject_expense(%L, %L)', xt.get('e2'), ' ')), 'ERR: Write the reason for rejecting this expense.');
select xt.eq('X23', 'reject with reason; a rejected expense cannot be approved or paid',
  xt.try(format('select public.reject_expense(%L, %L)', xt.get('e2'), 'duplicate bill')) || '/' || xt.try(format('select public.approve_expense(%L)', xt.get('e2'))),
  'ok/ERR: Cannot approve an expense that is rejected.');
select xt.eq('X24', 'cancel needs a reason', xt.try(format('select public.cancel_expense(%L, %L)', xt.get('e1'), '')), 'ERR: Write the reason for cancelling this expense.');
select xt.put('x25', xt.try(format('select public.cancel_expense(%L, %L)', xt.get('e1'), 'paid twice by mistake')));
select xt.eq('X25', 'void a PAID expense with a reason: it stops counting, history kept',
  xt.get('x25') || '/' ||
  (select status || ':' || cancelled_from_status || ':' || (paid_at is not null) from public.expenses where id = xt.get('e1')::uuid) || '/' ||
  (public.expense_summary((select xt.get('N'))::uuid, date '2026-11-01', date '2026-11-30')->>'paid_total'),
  'ok/cancelled:paid:true/0');
select xt.eq('X26', 'a cancelled expense cannot be cancelled again or paid', xt.try(format('select public.cancel_expense(%L, %L)', xt.get('e1'), 'again')),
  'ERR: Cannot cancel an expense that is cancelled.');

-- ---------------------------------------------------------------- direct API writes (old mobile app path)
select xt.eq('X27', 'direct insert through the API is forced to pending, numbered, mapped (visa -> card, legacy category -> category)',
  xt.try($q$insert into public.expenses (branch_id, category, description, amount, payment_method, status, paid_at, paid_by)
            values ('11111111-1111-1111-1111-111111111111', 'marketing', 'Flyers', 300, 'visa', 'paid', now(), 'aaaa0001-0000-4000-8000-000000000001')$q$),
  'ok');
:su
select xt.eq('X28', '... stored as pending / card / Marketing and Advertising / no payment fields',
  (select status || '/' || payment_method || '/' || c.name || '/' || (paid_at is null) || '/' || expense_number from expenses e join expense_categories c on c.id = e.category_id where description = 'Flyers'),
  'pending/card/Marketing and Advertising/true/EXP-000005');
:mgrN
select xt.eq('X29', 'direct UPDATE through the API is not allowed (only the workflow functions change expenses)',
  xt.try($q$update public.expenses set amount = 1 where description = 'Flyers'$q$), 'ERR: permission denied for table expenses');
select xt.eq('X30', 'direct DELETE through the API is not allowed', xt.try($q$delete from public.expenses where description = 'Flyers'$q$), 'ERR: permission denied for table expenses');
:su
select xt.eq('X31', 'even the database owner cannot delete an expense (trigger)', xt.try($q$delete from public.expenses where description = 'Flyers'$q$),
  'ERR: Expenses are never deleted. Cancel the expense with a reason instead.');
select xt.eq('X32', 'database constraint: a paid status without paid_at is impossible',
  left(xt.try($q$update public.expenses set status = 'paid' where description = 'Flyers'$q$), 60), 'ERR: new row for relation "expenses" violates check constrai');

-- ---------------------------------------------------------------- categories
:mgrN
select xt.eq('X33', 'manager cannot manage categories', xt.try($q$select public.save_expense_category(null, 'Snacks')$q$),
  'ERR: You do not have permission to do this (expenses.manage_categories).');
:admin
select xt.eq('X34', 'super admin adds a category; duplicate names refused',
  xt.try($q$select public.save_expense_category(null, 'Security Guard')$q$) || '/' || xt.try($q$select public.save_expense_category(null, ' security guard ')$q$),
  'ok/ERR: A category with this name already exists.');
select xt.eq('X35', 'deactivate Utilities: existing expenses keep it; new expenses with it are refused',
  xt.try(format('select public.set_expense_category_active(%L, false)', xt.get('cat_util'))) || '/' ||
  (select count(*)::text from public.expenses where category_id = xt.get('cat_util')::uuid) || '/' ||
  xt.try(format('select public.create_expense(%L, %L, current_date, ''x'', 5, ''cash'')', xt.get('N'), xt.get('cat_util'))),
  'ok/3/ERR: Choose an active expense category.');
select xt.put('x36', xt.try(format('select public.save_expense_category(%L, ''Rent (premises)'')', xt.get('cat_rent'))));
select xt.eq('X36', 'rename keeps history linked', xt.get('x36') || '/' ||
  (select c.name from public.expenses e join public.expense_categories c on c.id = e.category_id where e.id = xt.get('e1')::uuid), 'ok/Rent (premises)');
select public.set_expense_category_active(xt.get('cat_util')::uuid, true) \g /dev/null

-- ---------------------------------------------------------------- attachments (storage policy + path rule)
:mgrN
select xt.eq('X37', 'upload into own branch folder allowed; another branch folder refused',
  xt.try($q$insert into storage.objects (bucket_id, name) values ('expense-attachments', '11111111-1111-1111-1111-111111111111/inv-1.pdf')$q$) || '/' ||
  left(xt.try($q$insert into storage.objects (bucket_id, name) values ('expense-attachments', '22222222-2222-2222-2222-222222222222/inv-2.pdf')$q$), 30),
  'ok/ERR: new row violates row-leve');
select xt.eq('X38', 'link the file to a pending expense; a path from another branch or a non-PDF/image type is refused',
  xt.try(format('select public.set_expense_attachment(%L, %L, %L, %L)', xt.get('e3'), '11111111-1111-1111-1111-111111111111/inv-1.pdf', 'invoice.pdf', 'application/pdf')) || '/' ||
  xt.try(format('select public.set_expense_attachment(%L, %L, %L, %L)', xt.get('e3'), '22222222-2222-2222-2222-222222222222/x.pdf', 'x.pdf', 'application/pdf')) || '/' ||
  xt.try(format('select public.set_expense_attachment(%L, %L, %L, %L)', xt.get('e3'), '11111111-1111-1111-1111-111111111111/x.exe', 'x.exe', 'application/x-msdownload')),
  'ok/ERR: The attachment must be stored under this expense''s branch./ERR: Attachments must be a JPG, PNG, WEBP image or a PDF.');
:recN
select xt.eq('X39', 'reception cannot upload or read expense attachments',
  left(xt.try($q$insert into storage.objects (bucket_id, name) values ('expense-attachments', '11111111-1111-1111-1111-111111111111/r.pdf')$q$), 30) || '/' ||
  (select count(*)::text from storage.objects where bucket_id = 'expense-attachments'), 'ERR: new row violates row-leve/0');

-- ---------------------------------------------------------------- audit trail
:su
select xt.eq('X40', 'audit trail: every action recorded',
  (select string_agg(action || '=' || n, ',' order by action) from (select action, count(*) n from admin_audit_log where target_table = 'expense' group by action) s),
  'expense_approved=1,expense_attachment_changed=1,expense_cancelled=1,expense_created=5,expense_edited=1,expense_paid=2,expense_rejected=1');
select xt.eq('X41', 'cancelling a paid expense is flagged as a void in the audit log, with the actor',
  (select (metadata->>'voided_paid_expense') || '/' || actor_role from admin_audit_log where action = 'expense_cancelled'), 'true/branch_manager');

-- ---------------------------------------------------------------- summary math vs the existing revenue definition
:mgrN
select xt.put('e4', (select id::text from public.create_expense((select xt.get('N'))::uuid, (select xt.get('cat_rent'))::uuid, date '2026-11-20', 'Cleaning crew', 1200, 'cash', null, null, null, null, null, true)));
:su
select xt.put('rev', (select (coalesce((select sum(mp.amount) from membership_payments mp join memberships m on m.id = mp.membership_id
                                         where m.branch_id = xt.get('N')::uuid and mp.payment_date between '2026-11-01' and '2026-11-30'), 0)
                       + coalesce((select sum(total_price) from other_sales where branch_id = xt.get('N')::uuid
                                     and (created_at at time zone 'Africa/Cairo')::date between '2026-11-01' and '2026-11-30'), 0))::text));
:mgrN
select xt.eq('X42', 'summary: paid only (1,200), pending/approved shown separately, revenue = existing definition, net = revenue - paid',
  (select (s->>'paid_total') || '|' || (s->>'pending_count') || '|' || ((s->>'revenue_total')::numeric = xt.get('rev')::numeric) || '|' ||
          ((s->>'net_operating')::numeric = xt.get('rev')::numeric - 1200)
   from (select public.expense_summary((select xt.get('N'))::uuid, date '2026-11-01', date '2026-11-30') s) q),
  '1200.00|1|true|true');
select xt.eq('X43', 'summary of another branch is refused', left(xt.try(format('select public.expense_summary(%L, date ''2026-11-01'', date ''2026-11-30'')', xt.get('M'))), 40),
  'ERR: This expense belongs to another bra');
:su
insert into user_permission_overrides (profile_id, permission_key, granted) values ('aaaa0001-0000-4000-8000-000000000001', 'reports.view', false);
:mgrN
select xt.eq('X44', 'without reports.view the summary hides revenue and net (expenses only)',
  (select (s->>'revenue_visible') || '/' || (s ? 'net_operating') from (select public.expense_summary((select xt.get('N'))::uuid, date '2026-11-01', date '2026-11-30') s) q), 'false/false');
:su
delete from user_permission_overrides where profile_id = 'aaaa0001-0000-4000-8000-000000000001';
select xt.eq('X45', 'existing revenue functions untouched (no reference to expenses)',
  (select count(*)::text from pg_proc where proname in ('reception_dashboard_stats', 'get_sales_dashboard', 'renew_membership', 'register_membership') and prosrc ilike '%expenses%'), '0');
