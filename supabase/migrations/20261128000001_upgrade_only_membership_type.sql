-- Adds an Upgrade-only membership package: "2 months" (60 days).
--
-- membership_types.upgrade_only (new, default false): when true, the package is offered ONLY in the Upgrade Membership
-- screen; New Member registration, Renew, Add Package, the Memberships catalogue and Sales lead forms hide it
-- (filtered by ListMembershipTypesUseCase). Every existing row keeps upgrade_only = false, so nothing changes for them.
--
-- Dates are not touched here: an upgrade still goes through renew_membership(), which computes
-- start = greatest(current end date, today) and end = start + duration_days (60 for this package).
-- price stays 0 (no prefill): the Upgrade screen always takes the price typed by Reception.
-- Rollback: supabase/rollback/upgrade_only_membership_type_rollback.sql
alter table public.membership_types
  add column upgrade_only boolean not null default false;

comment on column public.membership_types.upgrade_only is
  'true = offered only in the Upgrade Membership screen (hidden from registration, renew, add package and sales forms).';

insert into public.membership_types (name, duration_days, price, is_active, upgrade_only)
values ('2 months', 60, 0, true, true);
