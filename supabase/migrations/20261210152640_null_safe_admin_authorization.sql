-- Applied to production (9th-round-dev) on 2026-12-10 from a working copy; this file was missing from the repo.
-- Added 2026-12-15 from production's migration history (supabase_migrations.schema_migrations, read-only).
-- The SQL below is unchanged from that record. The "PROPOSAL / not in the repository" wording in its own header
-- describes the state before it was applied.

-- R1b — NULL-safe authorization for the administrative functions (security review 2026-12-09, Critical).
-- PROPOSAL for review — not in the repository, not applied anywhere except throw-away local test databases.
--
-- Live problem:
--   is_super_admin() = (auth_role() = 'super_admin') and is_admin() = (auth_role() in (...)) return NULL — not false —
--   when the caller has no active profile (anonymous caller, or a deactivated account). Five SECURITY DEFINER functions
--   guard themselves with `IF NOT public.is_super_admin() THEN RAISE …`; `NOT NULL` is NULL, the IF is skipped, and the
--   function runs. EXECUTE on them is granted to PUBLIC and anon, so anyone holding the public anon key can call them:
--     set_role_permission, set_user_permission_override, clear_user_permission_override, prepare_staff_deletion,
--     set_branch_location.
--
-- Fix, in three independent layers:
--   1. the helpers never return NULL (coalesce(..., false)) — fixes every present and future `IF NOT helper()` guard;
--   2. each of the five functions gets an explicit, NULL-proof guard (no reliance on layer 1);
--   3. EXECUTE is revoked from PUBLIC and anon on all five; prepare_staff_deletion is callable only by service_role
--      (its only caller is the /api/staff/delete-account Route Handler, which checks Super Admin itself).
-- Function bodies are otherwise unchanged (same statements, same audit entries).
-- Transaction: no BEGIN/COMMIT (repo convention — the Supabase migration runner applies the file as one transaction).
-- Rollback: r1b_rollback.sql (restores the live definitions and grants verbatim).
-- ORDER (mandatory): R1 (20261209000001_profiles_authorization_hardening.sql) must already be applied. Without it the
-- old profiles trigger (`… and not public.is_admin()`) would start refusing every trusted service-role change of role /
-- branch / employee code once is_admin() stops returning NULL. Step 0 stops this migration, changing nothing, when R1
-- is missing. Apply with the RUNBOOK (one file at a time) — never `supabase db push`.

-- 0. Precondition: R1 is applied ------------------------------------------------------------------------------------
do $$
begin
  if not exists (
       select 1 from pg_policies
       where schemaname = 'public' and tablename = 'profiles' and policyname = 'super admin manages profiles')
     or not exists (
       select 1 from pg_policies
       where schemaname = 'public' and tablename = 'profiles' and policyname = 'branch manager updates own-branch staff')
     or exists (
       select 1 from pg_policies
       where schemaname = 'public' and tablename = 'profiles' and policyname = 'admins manage all profiles')
     or not exists (
       select 1 from pg_proc
       where oid = to_regprocedure('public.protect_privileged_profile_columns()')
         and prosrc like '%service_role%' and prosrc not like '%not public.is_admin()%')
  then
    raise exception 'R1 (20261209000001_profiles_authorization_hardening) is not applied: apply R1 first. Nothing was changed.'
      using errcode = '55000';
  end if;
end;
$$;

-- 1. Helpers ------------------------------------------------------------------------------------------------------
create or replace function public.is_super_admin()
returns boolean language sql stable
as $$ select coalesce(public.auth_role() = 'super_admin', false); $$;

create or replace function public.is_admin()
returns boolean language sql stable
as $$ select coalesce(public.auth_role() in ('branch_manager', 'super_admin'), false); $$;

create or replace function public.has_permission(p_permission_key text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select coalesce(
    public.is_super_admin()
    or coalesce(
      (select granted from public.user_permission_overrides
         where profile_id = auth.uid() and permission_key = p_permission_key),
      exists (
        select 1 from public.role_permissions rp
        where rp.role::text = public.auth_role() and rp.permission_key = p_permission_key
      )
    ),
    false);
$$;

-- Trusted server context for the one function the service role must call (Delete Employee).
create or replace function public.is_service_role_request()
returns boolean language sql stable
as $$
  select coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role',
    nullif(current_setting('request.jwt.claim.role', true), '')
  ) is not distinct from 'service_role';
$$;
revoke execute on function public.is_service_role_request() from public, anon, authenticated;

-- 2. Explicit guards ----------------------------------------------------------------------------------------------
create or replace function public.set_role_permission(p_role public.user_role, p_permission_key text, p_granted boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or public.auth_role() is distinct from 'super_admin' then
    raise exception 'Only super_admin can manage role permissions.' using errcode = '42501';
  end if;

  if p_granted then
    insert into public.role_permissions (role, permission_key) values (p_role, p_permission_key)
    on conflict do nothing;
  else
    delete from public.role_permissions where role = p_role and permission_key = p_permission_key;
  end if;

  perform public.log_audit_event(
    'change_permissions', 'role_permissions', null, null,
    jsonb_build_object('role', p_role, 'permission_key', p_permission_key, 'granted', p_granted),
    '{}'::jsonb
  );
end;
$$;

create or replace function public.set_user_permission_override(p_profile_id uuid, p_permission_key text, p_granted boolean)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or public.auth_role() is distinct from 'super_admin' then
    raise exception 'Only super_admin can manage user permission overrides.' using errcode = '42501';
  end if;

  insert into public.user_permission_overrides (profile_id, permission_key, granted, granted_by)
  values (p_profile_id, p_permission_key, p_granted, auth.uid())
  on conflict (profile_id, permission_key) do update set granted = excluded.granted, granted_by = excluded.granted_by;

  perform public.log_audit_event(
    'change_permissions', 'user_permission_overrides', p_profile_id, null,
    jsonb_build_object('profile_id', p_profile_id, 'permission_key', p_permission_key, 'granted', p_granted),
    '{}'::jsonb
  );
end;
$$;

create or replace function public.clear_user_permission_override(p_profile_id uuid, p_permission_key text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or public.auth_role() is distinct from 'super_admin' then
    raise exception 'Only super_admin can manage user permission overrides.' using errcode = '42501';
  end if;

  delete from public.user_permission_overrides where profile_id = p_profile_id and permission_key = p_permission_key;

  perform public.log_audit_event(
    'change_permissions', 'user_permission_overrides', p_profile_id, null,
    jsonb_build_object('profile_id', p_profile_id, 'permission_key', p_permission_key, 'cleared', true),
    '{}'::jsonb
  );
end;
$$;

create or replace function public.set_branch_location(p_branch_id uuid, p_latitude numeric, p_longitude numeric, p_radius_meters integer default 75)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if auth.uid() is null or not (
    public.auth_role() is not distinct from 'super_admin'
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'branch_manager' and p.branch_id = p_branch_id and p.is_active
    )
  ) then
    raise exception 'Not authorized to set this branch''s location.' using errcode = '42501';
  end if;

  if p_radius_meters < 10 or p_radius_meters > 2000 then
    raise exception 'Check-in radius must be between 10 and 2000 meters.';
  end if;

  update public.branches
  set latitude = p_latitude, longitude = p_longitude, check_in_radius_meters = p_radius_meters
  where id = p_branch_id;

  perform public.log_audit_event(
    'update_branch_location', 'branch', p_branch_id, null,
    jsonb_build_object('latitude', p_latitude, 'longitude', p_longitude, 'radius_meters', p_radius_meters),
    '{}'::jsonb
  );
end;
$$;

-- Only the Delete Employee Route Handler (service role, after its own Super Admin check) calls this.
create or replace function public.prepare_staff_deletion(p_profile_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare
  v_target_role text;
begin
  if not (
    public.is_service_role_request()
    or (auth.uid() is not null and public.auth_role() is not distinct from 'super_admin')
  ) then
    raise exception 'Only Super Admin can delete a staff account.' using errcode = '42501';
  end if;

  if p_profile_id is not distinct from auth.uid() then
    raise exception 'You cannot delete your own account.';
  end if;

  select role::text into v_target_role from public.profiles where id = p_profile_id;
  if v_target_role is null then
    raise exception 'Employee not found.';
  end if;
  if v_target_role = 'member' then
    raise exception 'That account is a member, not a staff account.';
  end if;

  update public.members set created_by = null where created_by = p_profile_id;
  update public.memberships set created_by = null where created_by = p_profile_id;
  update public.memberships set coach_id = null where coach_id = p_profile_id;
  update public.membership_payments set received_by = null where received_by = p_profile_id;
  update public.check_ins set checked_in_by = null where checked_in_by = p_profile_id;
  update public.expenses set created_by = null where created_by = p_profile_id;
  update public.other_sales set created_by = null where created_by = p_profile_id;
  update public.leads set created_by = null where created_by = p_profile_id;
  update public.leads set assigned_to = null where assigned_to = p_profile_id;
  update public.lead_followups set created_by = null where created_by = p_profile_id;
  update public.leave_requests set reviewed_by = null where reviewed_by = p_profile_id;
  update public.admin_audit_log set admin_id = null where admin_id = p_profile_id;
  update public.profiles set referred_by = null where referred_by = p_profile_id;
  update public.exercises set created_by = null where created_by = p_profile_id;
  update public.programs set created_by = null where created_by = p_profile_id;
  update public.user_programs set assigned_by = null where assigned_by = p_profile_id;
  update public.nutrition_plans set assigned_by = null where assigned_by = p_profile_id;
  update public.food_items set created_by = null where created_by = p_profile_id;
  update public.user_permission_overrides set granted_by = null where granted_by = p_profile_id;

  perform public.log_audit_event(
    'delete_user', 'staff', p_profile_id,
    jsonb_build_object('role', v_target_role), null, '{}'::jsonb
  );
end;
$$;

-- 3. EXECUTE ------------------------------------------------------------------------------------------------------
revoke execute on function public.set_role_permission(public.user_role, text, boolean) from public, anon;
revoke execute on function public.set_user_permission_override(uuid, text, boolean) from public, anon;
revoke execute on function public.clear_user_permission_override(uuid, text) from public, anon;
revoke execute on function public.set_branch_location(uuid, numeric, numeric, integer) from public, anon;
grant execute on function public.set_role_permission(public.user_role, text, boolean) to authenticated, service_role;
grant execute on function public.set_user_permission_override(uuid, text, boolean) to authenticated, service_role;
grant execute on function public.clear_user_permission_override(uuid, text) to authenticated, service_role;
grant execute on function public.set_branch_location(uuid, numeric, numeric, integer) to authenticated, service_role;

revoke execute on function public.prepare_staff_deletion(uuid) from public, anon, authenticated;
grant execute on function public.prepare_staff_deletion(uuid) to service_role;
