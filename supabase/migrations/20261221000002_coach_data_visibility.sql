-- Smart Coach, Phase 1 (2 of 5): coaches no longer read member contact, identity or financial data.
--
-- Approved by Eslam on 2026-12-21 (decision 3): hide phone numbers, national IDs, membership prices and financial
-- information from coaches. Until now every active staff member of the branch, coaches included, could read whole
-- rows of members (phone, national_id, address, emergency contact) and memberships (price, discount, final_price)
-- straight from the API; the screens just didn't show them. Coaches now get exactly what Smart Coach needs through
-- the sc_* functions (name, member code, photo, membership dates and status — never price, phone or ID).
--
-- Roles other than coach keep exactly the access they had: each policy below is recreated with the same condition
-- plus "and the caller is not a coach".
--
-- Also fixed here because it exposed revenue: the reception_dashboard_stats view ran with its owner's rights
-- (SECURITY DEFINER view) and was granted to anon, so the public anon key could read today's and this month's
-- revenue. It now runs with the caller's rights (security_invoker), so revenue is computed only from the payments
-- the caller may already read (reception, sales, branch manager, super admin — never coach), and anon loses access.
-- Reception, sales and managers see the same numbers as before: they could already read every row it counts.
--
-- Rollback: supabase/rollbacks/smart_coach_rollback.sql, section 2.

-- members -------------------------------------------------------------------
drop policy if exists "branch staff read members" on public.members;
create policy "branch staff (not coach) read members" on public.members
  for select using (public.is_branch_staff(branch_id) and public.auth_role() is distinct from 'coach');

-- memberships ---------------------------------------------------------------
drop policy if exists "branch staff read memberships" on public.memberships;
create policy "branch staff (not coach) read memberships" on public.memberships
  for select using (public.is_branch_staff(branch_id) and public.auth_role() is distinct from 'coach');

-- membership_alerts (expiry alerts, joined to memberships) -------------------
drop policy if exists "branch staff read alerts" on public.membership_alerts;
create policy "branch staff (not coach) read alerts" on public.membership_alerts
  for select using (
    public.auth_role() is distinct from 'coach'
    and exists (select 1 from public.memberships ms
                where ms.id = membership_alerts.membership_id and public.is_branch_staff(ms.branch_id))
  );

-- UI permission matrix: coaches no longer "view members / memberships" in the general screens.
delete from public.role_permissions
where role = 'coach' and permission_key in ('members.view', 'memberships.view');

-- reception_dashboard_stats ----------------------------------------------------
alter view public.reception_dashboard_stats set (security_invoker = true);
revoke all on public.reception_dashboard_stats from anon;
revoke insert, update, delete, truncate, references, trigger on public.reception_dashboard_stats from authenticated;
grant select on public.reception_dashboard_stats to authenticated;
