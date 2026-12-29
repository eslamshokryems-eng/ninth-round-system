-- Rollback for supabase/migrations/20261229000005_check_in_analytics.sql. Read-only functions only; no data is lost.
-- idx_check_ins_branch_checked_in_at is left in place: an earlier migration owns it.
begin;
drop function if exists public.check_in_timeline(uuid, date, date, public.program_type, text, integer, integer);
drop function if exists public.check_in_stats(uuid, date, date, public.program_type);
drop function if exists public.check_in_analytics_branch(uuid, date, date);
drop function if exists public.gym_weekday(date);
commit;
