-- ROLLBACK of the SHARED objects changed by the Challenges release. NOT a migration: it is never applied
-- automatically. Run it only if the release must be undone at database level, as one transaction.
--
-- Rewritten 2026-12-15 for the port onto the live branch. It restores production's CURRENT definitions,
-- including the 2026-12-10 hardening, which this file must never undo:
--   * is_admin(), is_super_admin()   -> 20261210152640_null_safe_admin_authorization (R1b), verbatim
--                                       (Challenges adds `or is_service_role()` and a pinned search_path)
--   * is_branch_staff()              -> 20260914000001_fix_is_branch_staff_rls_recursion, as inspected on
--                                       production 2026-11-11 (no 2026-12-10 migration touches it)
--   * enforce_lead_assignment_rules() -> production's lead-assignment guard, as inspected 2026-11-11
--                                       (no 2026-12-10 migration touches it)
-- Deliberately NOT touched, because after the port the Challenges release leaves them exactly as production has them:
--   * protect_privileged_profile_columns() and the profiles policies (R1, 20261210133458): Challenges no longer
--     redefines the trigger;
--   * EXECUTE on log_audit_event / log_audit_event_as (R1c) and prepare_staff_deletion (R1b): the Challenges
--     migrations set the same grants production already has.
-- Challenges' own tables and functions (including is_service_role()) are isolated and may stay in place; the
-- pre-Challenges application code does not call them.
--
-- Tested locally (2026-12-15): build every migration, run this file, and every public function definition, its
-- EXECUTE grants and every RLS policy match a database built without the Challenges migrations, except objects
-- that only Challenges creates.
begin;
create or replace function public.is_super_admin()
returns boolean language sql stable
as $$ select coalesce(public.auth_role() = 'super_admin', false); $$;

create or replace function public.is_admin()
returns boolean language sql stable
as $$ select coalesce(public.auth_role() in ('branch_manager', 'super_admin'), false); $$;

CREATE OR REPLACE FUNCTION public.is_branch_staff(target_branch_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select
    public.is_super_admin()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.branch_id = target_branch_id
        and p.is_active
        and p.role in ('branch_manager', 'reception', 'coach', 'sales_employee')
    );
$function$
;
CREATE OR REPLACE FUNCTION public.enforce_lead_assignment_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  v_target_branch_id uuid;
begin
  if new.assigned_to is distinct from old.assigned_to then
    if not (public.auth_role() in ('branch_manager', 'super_admin')) then
      if not (old.assigned_to is null and new.assigned_to = auth.uid()) then
        raise exception 'Only a branch manager or super admin can reassign a lead. A sales employee may only claim an unassigned lead for themselves.';
      end if;
    end if;

    if new.assigned_to is not null then
      select branch_id into v_target_branch_id from public.profiles where id = new.assigned_to;
      if v_target_branch_id is distinct from new.branch_id then
        raise exception 'Cannot assign a lead to a staff member from a different branch.';
      end if;
    end if;
  end if;

  return new;
end;
$function$
;
commit;
