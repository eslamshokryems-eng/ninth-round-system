-- Rollback for supabase/migrations/20261229000007_membership_transfer.sql.
-- Transferred memberships keep their history: status 'transferred' becomes 'cancelled' (the closest old status) and
-- the receivers' memberships stay as normal memberships. The enum value 'transferred' itself stays, because
-- PostgreSQL cannot drop an enum value; nothing uses it after this script.
begin;
update public.memberships set status = 'cancelled' where status::text = 'transferred';

drop function if exists public.set_membership_transfer_settings(uuid, boolean, integer, numeric);
drop function if exists public.reject_membership_transfer(uuid, text);
drop function if exists public.approve_membership_transfer(uuid, numeric, jsonb);
drop function if exists public.request_membership_transfer(uuid, uuid, jsonb, boolean, text);
drop function if exists public.transfer_membership(uuid, uuid, jsonb, boolean, numeric, jsonb, text);
drop function if exists ninth_private.run_membership_transfer(uuid, uuid, jsonb, boolean, numeric, jsonb, text, uuid);
drop function if exists public.preview_membership_transfer(uuid, boolean);
drop function if exists public.transfer_settings_for(uuid);
drop table if exists public.membership_transfer_requests;
drop table if exists public.membership_transfer_settings;
alter table public.memberships
  drop column if exists transferred_to_member_id,
  drop column if exists transferred_from_membership_id,
  drop column if exists transferred_to_membership_id;
commit;
