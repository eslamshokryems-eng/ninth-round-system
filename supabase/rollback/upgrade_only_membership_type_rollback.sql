-- Rollback for 20261128000001_upgrade_only_membership_type.sql.
-- The "2 months" row is deleted if no membership was ever sold with it; otherwise it is deactivated (memberships
-- reference membership_types, so history stays intact and it disappears from every screen). Then the column is dropped.
begin;
delete from public.membership_types t
 where t.name = '2 months' and t.upgrade_only
   and not exists (select 1 from public.memberships m where m.membership_type_id = t.id);
update public.membership_types set is_active = false where name = '2 months' and upgrade_only;
alter table public.membership_types drop column upgrade_only;
commit;
