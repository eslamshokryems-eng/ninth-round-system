-- Member photos: only staff of the photo's own branch may read the private `member-photos` bucket.
--
-- DRAFT FOR REVIEW. Not applied to any database. Applying it to production needs the owner's separate approval.
--
-- Problem (confirmed on production 2026-12-17, read-only): the SELECT policy created by 20260806000008,
--     "staff read member photos"  using (bucket_id = 'member-photos' and auth_role() is not null)
-- lets ANY signed-in account with an active profile list and download every member photo of every branch, because
-- auth_role() is non-null for the `member` role too (profiles.role defaults to 'member'). Challenges gives members
-- real accounts, so this must be closed before the pilot. Challenges itself never reads photos.
--
-- New rule: a photo is readable only by
--   * reception, sales_employee, branch_manager (of the branch that owns the photo), or super_admin (any branch);
--   * never member, coach, nutritionist, anon, or a deactivated profile (auth_role() is NULL when is_active = false).
-- These are exactly the roles that may already upload (INSERT/UPDATE policies, unchanged below), and the uploader needs
-- SELECT because the app calls createSignedUrl() on the object it has just uploaded.
--
-- Branch scoping: the application writes every photo as `<branchId>/<timestamp>-<random>.<ext>` (unchanged since
-- 2026-08-07), so the first path segment is the owning branch. public.expense_attachment_branch(name) turns it into a
-- uuid, or NULL when it is not one (it never raises). is_branch_staff(NULL) is true only for a super admin, so a photo
-- whose path does not start with a branch id fails closed: only a super admin can read it.
--
-- Path shape: the approved key format is exactly `<branch-id>/<filename>`. Branch staff may read an object only when
-- its name has exactly two non-empty segments (name ~ '^[^/]+/[^/]+$'). A bare branch id, a branch id followed by `/`
-- with no filename, a doubled slash, a leading slash and a nested sub-folder are therefore NOT readable by branch
-- staff. The super admin is exempt from this shape rule and keeps access to every object in the bucket, as before.
-- Production check on 2026-12-17: the bucket holds 1 object and its first segment is an existing branch id (0
-- non-conforming); that check covered the first segment only, so confirm the two-segment shape of existing objects
-- (a read-only count) before this migration is applied.
--
-- What does NOT change:
--   * The INSERT ("reception/branch_manager/sales upload member photos") and UPDATE ("... replace member photos")
--     policies are left exactly as they are.
--   * Photos already shown in the apps keep working: they are displayed from the signed URL stored in
--     members.profile_image_url, which does not consult this policy. Existing signed URLs are not rotated or revoked.
--   * Side effect to know about: an INSERT ... RETURNING into another branch's folder by branch-scoped staff is now
--     rejected by RLS (the new row is not readable by them). The app only uploads into the uploader's own branch.
--
-- Rollback (one statement, restores the previous behaviour):
--   drop policy if exists "staff read member photos" on storage.objects;
--   create policy "staff read member photos" on storage.objects for select
--     using (bucket_id = 'member-photos' and auth_role() is not null);
--
-- Depends on three functions that production already has (checked read-only on 2026-12-17); none of them comes from
-- the Challenges chain, so this migration can be applied before or after 20261222000001..16:
--   * public.auth_role()                      20260815000002_permissions_and_staff_status: returns NULL for a
--                                             deactivated profile (is_active = false), so such a profile reads nothing.
--   * public.is_branch_staff(uuid)            20260914000001_fix_is_branch_staff_rls_recursion: super admin, or an
--                                             active branch_manager/reception/coach/sales_employee of that branch.
--   * public.expense_attachment_branch(text)  20261202000001_expenses_management: first path segment as a uuid, or
--                                             NULL when it is not one (never raises).
-- Null handling: with the null-safe is_super_admin() from 20261210152640_null_safe_admin_authorization,
-- is_branch_staff(NULL) is false for everyone except a super admin. Even if a version ever returned NULL instead,
-- RLS treats NULL as "not readable", so the policy fails closed either way. The Challenges version of is_branch_staff
-- (20261222000005) behaves the same for this policy; this migration does not need it.
-- Functions are schema-qualified because the Storage API does not guarantee `public` on its search_path.

drop policy if exists "staff read member photos" on storage.objects;

create policy "staff read member photos" on storage.objects for select
using (
  bucket_id = 'member-photos'
  and public.auth_role() in ('reception', 'sales_employee', 'branch_manager', 'super_admin')
  and public.is_branch_staff(public.expense_attachment_branch(name))
  and (name ~ '^[^/]+/[^/]+$' or public.auth_role() = 'super_admin')
);
