-- Member photo storage checks (LOCAL ONLY — run by run.sh against a throwaway database built from the real migrations).
-- Covers 20261222000017_member_photos_staff_read_only.sql: only reception, sales_employee, branch_manager (own branch)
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
-- 3b. Sales and branch-manager uploads (G1): the same upload + read-back as reception. Own folder works; another
--     branch's folder is refused (the new row would not be readable by the uploader). Object counts continue from 3.
-- ---------------------------------------------------------------------------------------------------------------
set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :SALES1, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P18) sales branch 1 uploads into its own branch folder= ' || pg_temp.try(
  'insert into storage.objects (bucket_id, name) values (''member-photos'', ''11111111-1111-1111-1111-111111111111/sales-new.jpg'') returning id');
select 'CONFIRM: (P18b) sales branch 1 reads back after uploading= ' || count(*)
  || ' b1=' || count(*) filter (where name like (:B1 || '/%'))
  || ' b2=' || count(*) filter (where name like (:B2 || '/%'))
from storage.objects where bucket_id = 'member-photos';
select 'CONFIRM: (P18c) sales branch 1 uploads into branch 2 folder (RETURNING)= ' || pg_temp.try(
  'insert into storage.objects (bucket_id, name) values (''member-photos'', ''22222222-2222-2222-2222-222222222222/x-sales.jpg'') returning id');

select set_config('request.jwt.claims', json_build_object('sub', :MGR, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P19) branch manager branch 1 uploads into its own branch folder= ' || pg_temp.try(
  'insert into storage.objects (bucket_id, name) values (''member-photos'', ''11111111-1111-1111-1111-111111111111/mgr-new.jpg'') returning id');
select 'CONFIRM: (P19b) branch manager branch 1 reads back after uploading= ' || count(*)
  || ' b1=' || count(*) filter (where name like (:B1 || '/%'))
  || ' b2=' || count(*) filter (where name like (:B2 || '/%'))
from storage.objects where bucket_id = 'member-photos';
select 'CONFIRM: (P19c) branch manager branch 1 uploads into branch 2 folder (RETURNING)= ' || pg_temp.try(
  'insert into storage.objects (bucket_id, name) values (''member-photos'', ''22222222-2222-2222-2222-222222222222/x-mgr.jpg'') returning id');
reset role;

-- ---------------------------------------------------------------------------------------------------------------
-- 3c. Odd object paths (G2). The approved key format is exactly `<branch-id>/<filename>`. The policy attributes an object
--     to the branch named by its FIRST path segment AND requires branch staff's keys to have exactly two non-empty
--     segments. So:
--       * a first segment that is not a uuid, is empty (leading slash) or names a branch that does not exist can be read
--         by a super admin only (fails closed for everyone else);
--       * a uuid is a uuid whatever its letter case, so an UPPERCASE branch id resolves to the same branch, and
--         `<branch-id>/<filename>` is readable by that branch's allowed staff;
--       * a bare branch id, a branch id followed by `/` with no filename, a doubled slash and a nested sub-folder are NOT
--         readable by branch staff (only by a super admin), and never by other branches, members, coaches,
--         nutritionists or anon.
--     The six odd objects carry metadata {"odd":"true"} and the two bad shapes {"shape":"bad"} so they can be counted
--     together. Branch 3 has hex letters in its id (the demo branches are all digits), which is what makes the
--     uppercase case meaningful.
-- ---------------------------------------------------------------------------------------------------------------
\set B3 '''abcdef01-2345-4678-89ab-cdef01234567'''
\set REC3 '''dddd0106-0000-4000-8000-000000000006'''
insert into branches (id, name) values (:B3, 'Photo Test Branch 3') on conflict (id) do nothing;
insert into auth.users (id, email, encrypted_password, raw_user_meta_data)
values (:REC3, 'photo.rec3@t.local', 'x', '{"full_name":"Photo Reception B3"}')
on conflict (id) do nothing;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
update profiles set role = 'reception', branch_id = :B3 where id = :REC3;
select set_config('request.jwt.claims', '', false);
insert into storage.objects (bucket_id, name, metadata) values
  ('member-photos', '/11111111-1111-1111-1111-111111111111/leading-slash.jpg',   '{"odd":"true"}'),
  ('member-photos', 'f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0/ghost-branch.jpg',      '{"odd":"true"}'),
  ('member-photos', 'abcdef01-2345-4678-89ab-cdef01234567/lower.jpg',             '{"odd":"true"}'),
  ('member-photos', 'ABCDEF01-2345-4678-89AB-CDEF01234567/UPPER.jpg',             '{"odd":"true"}'),
  ('member-photos', '11111111-1111-1111-1111-111111111111',                       '{"odd":"true"}'),
  ('member-photos', '11111111-1111-1111-1111-111111111111/',                      '{"odd":"true"}');
insert into storage.objects (bucket_id, name, metadata) values
  ('member-photos', '11111111-1111-1111-1111-111111111111/valid-file.jpg',         '{"shape":"valid"}'),
  ('member-photos', '11111111-1111-1111-1111-111111111111/sub/nested.jpg',         '{"shape":"bad"}'),
  ('member-photos', '11111111-1111-1111-1111-111111111111//double-slash.jpg',      '{"shape":"bad"}');

set role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', :REC1, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P20) leading-slash path visible to reception branch 1= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and name like '/%';
select 'CONFIRM: (P21) nonexistent-branch uuid visible to reception branch 1= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and name like 'f0f0f0f0-%';
select 'CONFIRM: (P22b) uppercase and lowercase branch 3 uuid visible to reception branch 1= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and name ilike 'abcdef01-%';
select 'CONFIRM: (P23) bare branch 1 uuid with no filename visible to reception branch 1= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and name = :B1;
select 'CONFIRM: (P24) branch 1 uuid with an empty filename visible to reception branch 1= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and name = (:B1 || '/');
select 'CONFIRM: (P27) valid branch 1 uuid plus filename visible to reception branch 1= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and name = (:B1 || '/valid-file.jpg');
select 'CONFIRM: (P28) nested folder and doubled slash paths visible to reception branch 1= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and metadata ->> 'shape' = 'bad';

select set_config('request.jwt.claims', json_build_object('sub', :MGR, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P21b) nonexistent-branch uuid visible to branch manager branch 1= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and name like 'f0f0f0f0-%';

select set_config('request.jwt.claims', json_build_object('sub', :REC2, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P23b) bare branch 1 uuid with no filename visible to reception branch 2= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and name = :B1;
select 'CONFIRM: (P24b) branch 1 uuid with an empty filename visible to reception branch 2= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and name = (:B1 || '/');
select 'CONFIRM: (P27b) valid branch 1 uuid plus filename visible to reception branch 2= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and name = (:B1 || '/valid-file.jpg');

select set_config('request.jwt.claims', json_build_object('sub', :REC3, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P22) uppercase and lowercase branch 3 uuid visible to reception branch 3= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and name ilike 'abcdef01-%';

select set_config('request.jwt.claims', json_build_object('sub', :SUPER, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P25) all six odd paths visible to super admin= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and metadata ->> 'odd' = 'true';
select 'CONFIRM: (P27c) valid branch 1 uuid plus filename visible to super admin= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and name = (:B1 || '/valid-file.jpg');
select 'CONFIRM: (P28b) nested folder and doubled slash paths visible to super admin= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and metadata ->> 'shape' = 'bad';

select set_config('request.jwt.claims', json_build_object('sub', :MEMBER, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P26) odd paths visible to member= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and metadata ->> 'odd' = 'true';
select set_config('request.jwt.claims', json_build_object('sub', :COACH, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P26b) odd paths visible to coach branch 1= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and metadata ->> 'odd' = 'true';
select set_config('request.jwt.claims', json_build_object('sub', :NUTR, 'role', 'authenticated')::text, false);
select 'CONFIRM: (P26c) odd paths visible to nutritionist= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and metadata ->> 'odd' = 'true';
reset role;

set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select 'CONFIRM: (P26d) odd paths visible to anon= ' || count(*)
from storage.objects where bucket_id = 'member-photos' and metadata ->> 'odd' = 'true';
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
