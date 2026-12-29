-- Rollback for supabase/migrations/20261229000006_members_list_power_ups.sql.
-- Drops the contact log and saved segments (their rows are lost). Notifications already written stay in
-- public.notifications, and lead activities already written stay on the leads (lead history is append-only).
begin;
drop function if exists public.delete_member_segment(uuid);
drop function if exists public.save_member_segment(text, jsonb);
drop function if exists public.notify_members(uuid[], text, text);
drop function if exists public.member_push_reach(uuid[]);
drop function if exists public.log_member_contact(uuid, text, text, text, uuid);
drop function if exists public.can_message_members_in_bulk();
drop table if exists public.saved_member_segments;
drop table if exists public.member_contact_log;
commit;
