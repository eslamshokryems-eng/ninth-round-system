-- Member photo storage checks (LOCAL ONLY — run by run.sh against a throwaway database built from the real migrations).
-- Covers 20261216000017_member_photos_staff_read_only.sql: only reception, sales_employee, branch_manager (own branch)
-- and super_admin may read the private `member-photos` bucket; member, coach, nutritionist, anon and a deactivated
-- profile may not. Every check prints one line `CONFIRM: <name>= <observed>`; run.sh compares each with its expected value.
--
-- This file creates its fixtures (extra accounts, storage.objects rows) only inside the scratch database. It never
-- touches Supabase. It runs in its own session, after 10_member_privacy.sql.
--
-- Accounts (demo seed + fixtures created below):
--   branch 1 = 1111…  branch 2 = 2222…
--   member bbbb0001 · coach aaaa0002 (branch 1) · manager aaaa0001 (branch 1) · super admin aea7db27… (no branch)
--   fixtures: reception b1 dddd0101 · reception b2 dddd0102 · sales b1 dddd0103 · nutritionist b1 dddd0104 · deactivated reception b1 dddd0105
\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned

\set B1 '''11111111-1111-1111-1111-111111111111'''
\set B2 '''22222222-2222-2222-2222-222222222222'''
\set MEMBER '''bbbb0001-0000-4000-8000-000000000001'''
\set COACH '''aaaa0002-0000-4000-8000-000000000002'''
\set MGR '''aaaa0001-0000-4000-8000-000000000001'''
\set SUPER '''aea7db27-3aaa-4701-aed2-f1b49127bdda'''
\set REC1 '''dddd0101-0000-4000-8000-000000000001'''
\set REC2 '''dddd0102-0000-4000-8000-000000000002'''
\set SALES1 '''dddd0103-0000-4000-8000-000000000003'''
\set NUTR '''dddd0104-0000-4000-8000-000000000004'''
\set RECOFF '''dddd0105-0000-4000-8000-000000000005'''

-- Runs one statement as the current role and reports OK or the SQLSTATE, so refusals are data, not aborts.
create or replace function pg_temp.try(p_sql text) returns text language plpgsql as $$
begin
  execute p_sql;
  return 'OK';
exception when others then
  return 'ERR ' || sqlstate;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Fixtures, as the database owner.
-- ---------------------------------------------------------------------------------------------------------------
insert into auth.users (id, email, encrypted_password, raw_user_meta_data) values
  (:REC1,   'photo.rec1@t.local',   'x', '{"full_name":"Photo Reception B1"}'),
  (:REC2,   'photo.rec2@t.local',   'x', '{"full_name":"Photo Reception B2"}'),
  (:SALES1, 'photo.sales1@t.local', 'x', '{"full_name":"Photo Sales B1"}'),
  (:NUTR,   'photo.nutr@t.local',   'x', '{"full_name":"Photo Nutritionist B1"}'),
  (:RECOFF, 'photo.off@t.local',    'x', '{"full_name":"Photo Reception Deactivated"}')
on conflict (id) do nothing;

select set_config('request.jwt.claims', '{"role":"service_role"}', false);
update profiles set role = 'reception',      branch_id = :B1 where id = :REC1;
update profiles set role = 'reception',      branch_id = :B2 where id = :REC2;
update profiles set role = 'sales_employee', branch_id = :B1 where id = :SALES1;
update profiles set role = 'nutritionist',   branch_id = :B1 where id = :NUTR;
update profiles set role = 'reception',      branch_id = :B1, is_active = false where id = :RECOFF;
select set_config('request.jwt.claims', '', false);

insert into storage.buckets (id, name, public) values ('member-photos', 'member-photos', false), ('expense-attachments', 'expense-attachments', false)
on conflict (id) do nothing;

insert into storage.objects (bucket_id, name) values
  ('member-photos', '11111111-1111-1111-1111-111111111111/b1-photo.jpg'),
  ('member-photos', '22222222-2222-2222-2222-222222222222/b2-photo.jpg'),
  ('member-photos', 'not-a-uuid/legacy.jpg'),
  ('member-photos', 'flat-legacy.jpg'),
  ('expense-attachments', '11111111-1111-1111-1111-111111111111/receipt.pdf');

-- ---------------------------------------------------------------------------------------------------------------
-- 1. Who must NOT read member photos.
-- ---------------------------------------------------------------------------------------------------------------
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :MEMBER, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P1) member reads member photos= ' || count(*) from storage.objects where bucket_id = 'member-photos';
select 'CONFIRM: (P12) member reads expense attachments= ' || count(*) from storage.objects where bucket_id = 'expense-attachments';
reset role;

set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select 'CONFIRM: (P2) anon reads member photos= ' || count(*) from storage.objects where bucket_id = 'member-photos';
reset role;

set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :COACH, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P3) coach reads member photos= ' || count(*) from storage.objects where bucket_id = 'member-photos';
select set_config('request.jwt.claims', json_build_object('sub', :NUTR, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P4) nutritionist reads member photos= ' || count(*) from storage.objects where bucket_id = 'member-photos';
select set_config('request.jwt.claims', json_build_object('sub', :RECOFF, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P5) deactivated reception reads member photos= ' || count(*) from storage.objects where bucket_id = 'member-photos';
reset role;

-- ---------------------------------------------------------------------------------------------------------------
-- 2. Who MUST read member photos, and only their own branch's.
-- ---------------------------------------------------------------------------------------------------------------
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :REC1, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P6) reception branch 1 reads= ' || count(*)
  || ' b1=' || count(*) filter (where name like (:B1 || '/%'))
  || ' b2=' || count(*) filter (where name like (:B2 || '/%'))
from storage.objects where bucket_id = 'member-photos';
select 'CONFIRM: (P11) reception branch 1 reads photos whose path has no branch id= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and (name = 'flat-legacy.jpg' or name like 'not-a-uuid/%');

select set_config('request.jwt.claims', json_build_object('sub', :REC2, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P7) reception branch 2 reads= ' || count(*)
  || ' b1=' || count(*) filter (where name like (:B1 || '/%'))
  || ' b2=' || count(*) filter (where name like (:B2 || '/%'))
from storage.objects where bucket_id = 'member-photos';

select set_config('request.jwt.claims', json_build_object('sub', :SALES1, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P8) sales branch 1 reads= ' || count(*)
  || ' b1=' || count(*) filter (where name like (:B1 || '/%'))
  || ' b2=' || count(*) filter (where name like (:B2 || '/%'))
from storage.objects where bucket_id = 'member-photos';

select set_config('request.jwt.claims', json_build_object('sub', :MGR, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P9) branch manager branch 1 reads= ' || count(*)
  || ' b1=' || count(*) filter (where name like (:B1 || '/%'))
  || ' b2=' || count(*) filter (where name like (:B2 || '/%'))
from storage.objects where bucket_id = 'member-photos';
select 'CONFIRM: (P12b) branch manager reads expense attachments (policy untouched)= ' || count(*)
from storage.objects where bucket_id = 'expense-attachments';

select set_config('request.jwt.claims', json_build_object('sub', :SUPER, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P10) super admin reads= ' || count(*)
  || ' b1=' || count(*) filter (where name like (:B1 || '/%'))
  || ' b2=' || count(*) filter (where name like (:B2 || '/%'))
from storage.objects where bucket_id = 'member-photos';
select 'CONFIRM: (P11b) super admin reads photos whose path has no branch id= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and (name = 'flat-legacy.jpg' or name like 'not-a-uuid/%');
reset role;

-- ---------------------------------------------------------------------------------------------------------------
-- 3. Uploads (INSERT/UPDATE policies are unchanged). An upload reads the new row back (RETURNING / createSignedUrl).
-- ---------------------------------------------------------------------------------------------------------------
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :REC1, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P13) reception branch 1 uploads into its own branch folder= ' || pg_temp.try(
  'insert into storage.objects (bucket_id, name) values (''member-photos'', ''11111111-1111-1111-1111-111111111111/new1.jpg'') returning id');
select 'CONFIRM: (P13b) reception branch 1 reads back after uploading= ' || count(*)
  || ' b1=' || count(*) filter (where name like (:B1 || '/%'))
  || ' b2=' || count(*) filter (where name like (:B2 || '/%'))
from storage.objects where bucket_id = 'member-photos';
-- Documents the side effect: branch-scoped staff cannot read back a row they put in another branch's folder, so
-- INSERT ... RETURNING is refused. The app only uploads into the uploader's own branch.
select 'CONFIRM: (P14) reception branch 1 uploads into branch 2 folder (RETURNING)= ' || pg_temp.try(
  'insert into storage.objects (bucket_id, name) values (''member-photos'', ''22222222-2222-2222-2222-222222222222/x.jpg'') returning id');
select set_config('request.jwt.claims', json_build_object('sub', :MEMBER, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P15) member uploads a photo= ' || pg_temp.try(
  'insert into storage.objects (bucket_id, name) values (''member-photos'', ''11111111-1111-1111-1111-111111111111/m.jpg'') returning id');
select set_config('request.jwt.claims', json_build_object('sub', :SUPER, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P16) super admin uploads into any branch folder= ' || pg_temp.try(
  'insert into storage.objects (bucket_id, name) values (''member-photos'', ''22222222-2222-2222-2222-222222222222/s.jpg'') returning id');
reset role;

-- ---------------------------------------------------------------------------------------------------------------
-- 4. Policy shape, as the database owner: exactly the three existing policies, INSERT/UPDATE untouched.
-- ---------------------------------------------------------------------------------------------------------------
select 'CONFIRM: (P17) member-photos policy commands= ' || string_agg(cmd, ',' order by cmd)
from pg_policies
where schemaname = 'storage' and tablename = 'objects'
  and (coalesce(qual, '') like '%member-photos%' or coalesce(with_check, '') like '%member-photos%');
select 'CONFIRM: (P17b) SELECT policy is branch-scoped and no longer any-profile= ' || bool_and(qual ~* 'is_branch_staff' and qual !~* 'IS NOT NULL')
from pg_policies
where schemaname = 'storage' and tablename = 'objects' and cmd = 'SELECT'
  and coalesce(qual, '') like '%member-photos%';
select 'CONFIRM: (P17c) INSERT and UPDATE role lists unchanged (include sales_employee, exclude coach)= '
  || bool_and(coalesce(with_check, qual) ~ 'reception' and coalesce(with_check, qual) ~ 'sales_employee'
              and coalesce(with_check, qual) ~ 'branch_manager' and coalesce(with_check, qual) ~ 'super_admin'
              and coalesce(with_check, qual) !~ 'coach')
from pg_policies
where schemaname = 'storage' and tablename = 'objects' and cmd in ('INSERT', 'UPDATE')
  and (coalesce(qual, '') like '%member-photos%' or coalesce(with_check, '') like '%member-photos%');
