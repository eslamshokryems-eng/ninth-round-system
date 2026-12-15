-- Applied to production (9th-round-dev) on 2026-12-10 from a working copy; this file was missing from the repo.
-- Added 2026-12-15 from production's migration history (supabase_migrations.schema_migrations, read-only).
-- The SQL below is unchanged from that record. The "PROPOSAL / not in the repository" wording in its own header
-- describes the state before it was applied.

-- R1 — profiles authorization hardening (security verification 2026-12-08, finding C-1a / C-1b).
--
-- Live problem this closes:
--   * policy "admins manage all profiles" (FOR ALL USING is_admin()) gave a branch_manager full write access to EVERY
--     profile in EVERY branch, including the Super Admin's, plus INSERT and DELETE;
--   * trigger protect_privileged_profile_columns() let any admin (branch_manager included) change role / branch /
--     employee code, so a branch manager could set their own role to super_admin;
--   * nothing stopped a user changing their own is_active.
--
-- New rules (enforced twice: RLS decides WHICH rows a caller may write, the trigger decides WHICH privileged column
-- changes are allowed on those rows):
--   * nobody can change their OWN role, branch_id, employee_code or is_active;
--   * super_admin keeps full control of every other profile;
--   * branch_manager may update only non-admin users (not branch_manager / super_admin) of their OWN branch, may not
--     move them to another branch, may not promote anyone to branch_manager / super_admin, may not change employee
--     codes, and may not insert or delete profiles;
--   * everyone else may update only the non-privileged columns of their own row;
--   * trusted server-side writes (service role: /api/staff/* routes, handle_new_user(), migrations) are unchanged.
--
-- Read access is NOT changed (branch managers keep reading profiles exactly as before, so names in Expenses,
-- Audit Log, Sales etc. keep resolving).
--
-- No recursion: the trigger is SECURITY DEFINER with an empty search_path and reads the caller's own row directly
-- (RLS does not apply inside it); policies call only existing SECURITY DEFINER helpers (is_super_admin via
-- auth_role(), is_branch_admin, is_admin) that read profiles without RLS.
--
-- Rollback: supabase/rollback/profiles_authorization_hardening_rollback.sql (restores the previous definitions verbatim).
--
-- Transaction: like every migration in this repo, no BEGIN/COMMIT here — the Supabase migration runner applies the
-- whole file in one transaction, so it is all-or-nothing. Nothing in it touches data.

-- 1. Column guard -------------------------------------------------------------------------------------------------
create or replace function public.protect_privileged_profile_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_claims text := nullif(current_setting('request.jwt.claims', true), '');
  v_jwt_role text;
  v_role text;
  v_branch uuid;
begin
  -- Only role, branch, employee code and active status are guarded; every other column is RLS's business.
  if not (
    new.role is distinct from old.role
    or new.branch_id is distinct from old.branch_id
    or new.employee_code is distinct from old.employee_code
    or new.is_active is distinct from old.is_active
  ) then
    return new;
  end if;

  -- Trusted server-side context: no end-user session. That is the service role (the /api/staff/* Route Handlers,
  -- which do their own authorization first), postgres (migrations, SQL editor) and SECURITY DEFINER internals
  -- reached without a user. An anonymous API caller is NOT trusted.
  if v_uid is null then
    v_jwt_role := case when v_claims is null then null else (v_claims::jsonb ->> 'role') end;
    if v_jwt_role is null or v_jwt_role = 'service_role' then
      return new;
    end if;
    raise exception 'Not allowed to change role, branch, employee ID or active status.' using errcode = '42501';
  end if;

  if new.id = v_uid then
    raise exception 'You cannot change your own role, branch, employee ID or active status.' using errcode = '42501';
  end if;

  select p.role::text, p.branch_id into v_role, v_branch
  from public.profiles p
  where p.id = v_uid and p.is_active;

  if v_role = 'super_admin' then
    return new;
  end if;

  if v_role = 'branch_manager'
     and v_branch is not null
     and old.role::text not in ('branch_manager', 'super_admin')
     and new.role::text not in ('branch_manager', 'super_admin')
     and old.branch_id is not distinct from v_branch
     and new.branch_id is not distinct from v_branch
     and new.employee_code is not distinct from old.employee_code
  then
    return new;
  end if;

  raise exception 'Only a super admin, or a branch manager for non-admin staff of their own branch, can change role, branch, employee ID or active status.'
    using errcode = '42501';
end;
$$;

-- 2. Row access ---------------------------------------------------------------------------------------------------
-- Replace the unscoped admin FOR ALL policy with: unchanged read access + scoped write access.
drop policy if exists "admins manage all profiles" on public.profiles;

create policy "admins read all profiles" on public.profiles
  for select using (public.is_admin());

create policy "super admin manages profiles" on public.profiles
  for all using (public.is_super_admin()) with check (public.is_super_admin());

create policy "branch manager updates own-branch staff" on public.profiles
  for update
  using (
    id <> auth.uid()
    and public.is_branch_admin(branch_id)
    and role not in ('branch_manager', 'super_admin')
  )
  with check (
    id <> auth.uid()
    and public.is_branch_admin(branch_id)
    and role not in ('branch_manager', 'super_admin')
  );

-- A row updated through "update own profile" must still be the caller's own row.
drop policy if exists "update own profile" on public.profiles;
create policy "update own profile" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- 3. Grants -------------------------------------------------------------------------------------------------------
-- Anonymous callers never write profiles; TRUNCATE bypasses RLS and is never needed by an API role.
revoke insert, update, delete, truncate on public.profiles from anon;
revoke truncate on public.profiles from authenticated;
