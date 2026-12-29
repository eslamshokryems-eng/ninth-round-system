-- Rollback for 20261229000002_guest_passes.sql. Run on its own; it is one transaction.
-- Drops guest check-in, the guest tables and the new columns. Nothing that existed before is replaced by that migration,
-- so nothing needs restoring. DATA NOTE: leads created from guest visits stay (they are real leads); the visit history
-- (guest_visits) and the pass counters are dropped, so export them first if they are still needed.
begin;

drop function if exists public.guest_top_hosts(uuid, date, date);
drop function if exists public.guest_visit_report(uuid, date, date);
drop function if exists public.set_membership_guest_passes(uuid, integer, text);
drop function if exists public.check_in_guest(uuid, text, text, text, uuid, text);
drop trigger if exists trg_guard_membership_guest_fields on public.memberships;
drop function if exists public.guard_membership_guest_fields();
drop table if exists public.guest_visits;
drop table if exists public.guest_branch_settings;
drop function if exists public.normalize_eg_mobile(text);

drop index if exists public.idx_leads_referred_by;
alter table public.leads drop column if exists referred_by_member_id;
alter table public.memberships drop column if exists guest_passes_total, drop column if exists guest_passes_used;
alter table public.membership_types drop column if exists guest_passes_included;

commit;
