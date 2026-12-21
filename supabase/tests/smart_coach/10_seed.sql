-- Smart Coach harness cast. Two branches (A, B). Accounts go through auth.users -> handle_new_user, then are promoted
-- with the service-role claim, exactly like /api/staff/create-account.
\set ON_ERROR_STOP on

insert into branches (id, name) values
  ('a0000000-0000-4000-8000-00000000000a', 'Branch A'),
  ('b0000000-0000-4000-8000-00000000000b', 'Branch B');

insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values
  ('10000000-0000-4000-8000-000000000001', 'reception.a@t.local', 'x', '{"full_name":"Rana Reception"}'),
  ('10000000-0000-4000-8000-000000000002', 'coach1.a@t.local', 'x', '{"full_name":"Karim Coach"}'),
  ('10000000-0000-4000-8000-000000000003', 'coach2.a@t.local', 'x', '{"full_name":"Nour Coach"}'),
  ('10000000-0000-4000-8000-000000000004', 'manager.a@t.local', 'x', '{"full_name":"Mona Manager"}'),
  ('10000000-0000-4000-8000-000000000005', 'sales.a@t.local', 'x', '{"full_name":"Sara Sales"}'),
  ('10000000-0000-4000-8000-000000000006', 'coach.b@t.local', 'x', '{"full_name":"Bassem Coach B"}'),
  ('10000000-0000-4000-8000-000000000007', 'headcoach.a@t.local', 'x', '{"full_name":"Hady Head Coach"}'),
  ('10000000-0000-4000-8000-000000000008', 'inactive.a@t.local', 'x', '{"full_name":"Ola Inactive Coach"}');

set request.jwt.claim.role = 'service_role';
update profiles set role = 'reception',      branch_id = 'a0000000-0000-4000-8000-00000000000a' where id = '10000000-0000-4000-8000-000000000001';
update profiles set role = 'coach',          branch_id = 'a0000000-0000-4000-8000-00000000000a' where id = '10000000-0000-4000-8000-000000000002';
update profiles set role = 'coach',          branch_id = 'a0000000-0000-4000-8000-00000000000a' where id = '10000000-0000-4000-8000-000000000003';
update profiles set role = 'branch_manager', branch_id = 'a0000000-0000-4000-8000-00000000000a' where id = '10000000-0000-4000-8000-000000000004';
update profiles set role = 'sales_employee', branch_id = 'a0000000-0000-4000-8000-00000000000a' where id = '10000000-0000-4000-8000-000000000005';
update profiles set role = 'coach',          branch_id = 'b0000000-0000-4000-8000-00000000000b' where id = '10000000-0000-4000-8000-000000000006';
update profiles set role = 'coach',          branch_id = 'a0000000-0000-4000-8000-00000000000a' where id = '10000000-0000-4000-8000-000000000007';
update profiles set role = 'coach',          branch_id = 'a0000000-0000-4000-8000-00000000000a', is_active = false where id = '10000000-0000-4000-8000-000000000008';
reset request.jwt.claim.role;

-- Head Coach = a coach with overrides (no new role).
insert into user_permission_overrides (profile_id, permission_key, granted) values
  ('10000000-0000-4000-8000-000000000007', 'smart_coach.shifts.manage', true),
  ('10000000-0000-4000-8000-000000000007', 'smart_coach.reports.view', true),
  ('10000000-0000-4000-8000-000000000007', 'smart_coach.notes.manage', true);

insert into members (id, branch_id, full_name, phone, national_id, member_code) values
  ('20000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', 'Ahmed Active',  '01011112222', '29001011234567', 'M-0001'),
  ('20000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', 'Eman Expired',  '01033334444', null, 'M-0002'),
  ('20000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-00000000000b', 'Badr BranchB',  '01055556666', null, 'M-0003'),
  ('20000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-00000000000a', 'Hoda History',  '01077778888', null, 'M-0004');

insert into memberships (member_id, branch_id, start_date, end_date, price, discount, receipt_number, payment_method, membership_type_id, status) values
  ('20000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', current_date - 60, current_date - 31, 1200, 0, 'R-1', 'cash', (select id from membership_types limit 1), 'expired'),
  ('20000000-0000-4000-8000-000000000001', 'a0000000-0000-4000-8000-00000000000a', current_date - 30, current_date + 30, 1500, 100, 'R-2', 'cash', (select id from membership_types limit 1), 'active'),
  ('20000000-0000-4000-8000-000000000002', 'a0000000-0000-4000-8000-00000000000a', current_date - 90, current_date - 1, 1500, 0, 'R-3', 'cash', (select id from membership_types limit 1), 'active'),
  ('20000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-00000000000b', current_date - 10, current_date + 20, 1500, 0, 'R-4', 'visa', (select id from membership_types limit 1), 'active'),
  ('20000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-00000000000a', current_date - 10, current_date + 20, 1500, 0, 'R-5', 'visa', (select id from membership_types limit 1), 'active');

-- History for Hoda: 4 old check-ins on 3 different days (one same-day duplicate, as production has), pre-migration
-- shape (operating_day null).
insert into check_ins (member_id, branch_id, checked_in_by, checked_in_at, operating_day) values
  ('20000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000001', now() - interval '9 days', null),
  ('20000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000001', now() - interval '9 days' + interval '20 minutes', null),
  ('20000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000001', now() - interval '5 days', null),
  ('20000000-0000-4000-8000-000000000004', 'a0000000-0000-4000-8000-00000000000a', '10000000-0000-4000-8000-000000000001', now() - interval '2 days', null);
