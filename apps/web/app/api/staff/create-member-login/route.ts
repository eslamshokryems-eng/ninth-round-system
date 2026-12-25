import { createClient } from "@supabase/supabase-js";
import type { Database } from "@9thround/database-types";
import { MEMBER_PASSWORD_MIN_LENGTH, memberLoginEmailFromPhone, normalizeEgyptianMobile } from "@9thround/identity";
import { env } from "../../../../src/lib/env";
import { errorResponse, verifyStaffAdmin } from "../../../../src/lib/verify-staff-admin";

/**
 * "Member login" for the Challenges pilot.
 *
 * Members have no way to create a login yet (there is no web sign-up, and
 * the gym's `members` records are not linked to any auth account). This
 * route lets a branch_manager or super_admin create one in a single step:
 * name + mobile number + a password the manager types and hands to the
 * member. The member then signs in on /login with their mobile number and
 * that password, and lands on /my-challenges.
 *
 * The account is an ordinary `member` profile (handle_new_user() inserts
 * it with the default role). Challenges identifies participants by
 * profiles.id directly (20261222000004), so nothing else needs linking.
 * Behind the mobile number sits a synthetic, non-deliverable email
 * (packages/identity/domain/member-login.ts), the same pattern Add
 * Employee uses for staff; no new database function or migration.
 *
 * Password resets reuse /api/staff/set-password.
 *
 * The member's branch is set here too (profiles.branch_id), because a member
 * may enter a BRANCH or MULTI_BRANCH competition only for their own branch
 * (20261222000018). A Branch Manager's members always get the manager's own
 * branch; a Super Admin picks the branch. The member cannot change it.
 */
export async function POST(request: Request) {
  const verified = await verifyStaffAdmin(request);
  if (verified instanceof Response) return verified;
  const { actingRole, callerId, serviceRoleKey } = verified;

  let body: { fullName?: unknown; phone?: unknown; password?: unknown; branchId?: unknown; dateOfBirth?: unknown };
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_INPUT", "Malformed request body.", 400);
  }

  const fullName = typeof body.fullName === "string" ? body.fullName.trim() : "";
  const rawPhone = typeof body.phone === "string" ? body.phone : "";
  const password = typeof body.password === "string" ? body.password : "";
  const requestedBranchId = typeof body.branchId === "string" ? body.branchId.trim() : "";
  const dateOfBirth = typeof body.dateOfBirth === "string" ? body.dateOfBirth.trim() : "";

  if (!fullName) {
    return errorResponse("FULL_NAME_REQUIRED", "Enter the member's full name.", 400);
  }
  const phone = normalizeEgyptianMobile(rawPhone);
  const loginEmail = memberLoginEmailFromPhone(rawPhone);
  if (!phone || !loginEmail) {
    return errorResponse("INVALID_MOBILE", "Enter a valid Egyptian mobile number (01XXXXXXXXX).", 400);
  }
  if (password.length < MEMBER_PASSWORD_MIN_LENGTH) {
    return errorResponse("INVALID_PASSWORD", "Password must be at least 6 characters.", 400);
  }

  // Optional, but a competition with an age limit refuses a member without one.
  if (dateOfBirth && !isValidDateOfBirth(dateOfBirth)) {
    return errorResponse("INVALID_DATE_OF_BIRTH", "Enter a valid date of birth.", 400);
  }

  const adminClient = createClient<Database>(env.supabaseUrl ?? "", serviceRoleKey);

  // Which branch the member belongs to: a Branch Manager's own branch, or the
  // branch a Super Admin chose (which must exist).
  let branchId: string | null = null;
  if (actingRole.isSuperAdmin()) {
    if (requestedBranchId) {
      const { data: branch } = await adminClient.from("branches").select("id").eq("id", requestedBranchId).maybeSingle();
      branchId = branch?.id ?? null;
    }
  } else {
    const { data: caller } = await adminClient.from("profiles").select("branch_id").eq("id", callerId).maybeSingle();
    branchId = caller?.branch_id ?? null;
  }
  if (!branchId) {
    return errorResponse("BRANCH_REQUIRED", "Choose the member's branch.", 400);
  }

  const { data: created, error: createError } = await adminClient.auth.admin.createUser({
    email: loginEmail,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName },
  });
  if (createError || !created.user) {
    const message = createError?.message ?? "";
    if (/already\s+(been\s+)?registered|already exists|email_exists/i.test(message) || createError?.status === 422) {
      return errorResponse("MEMBER_LOGIN_EXISTS", "A member login already exists for this mobile number.", 409);
    }
    return errorResponse("ACCOUNT_CREATE_FAILED", message || "Could not create the account.", 500);
  }

  // handle_new_user() inserted the `member` profile; add the phone and the
  // branch here, in the same trusted server-side context. Role is left untouched.
  const { error: updateError } = await adminClient
    .from("profiles")
    .update({ phone, branch_id: branchId, ...(dateOfBirth ? { date_of_birth: dateOfBirth } : {}) })
    .eq("id", created.user.id);
  if (updateError) {
    // Don't leave a half-made login behind: remove it so the manager can retry.
    await adminClient.auth.admin.deleteUser(created.user.id);
    return errorResponse("ACCOUNT_CREATE_FAILED", updateError.message, 500);
  }

  await adminClient.rpc("log_audit_event_as", {
    p_actor_id: callerId,
    p_action: "create_member_login",
    p_entity_type: "member_login",
    p_entity_id: created.user.id,
    p_new_value: { full_name: fullName, phone, branch_id: branchId },
  });

  return Response.json({ profileId: created.user.id, phone });
}

/** A real calendar date (YYYY-MM-DD), after 1900 and before today. */
function isValidDateOfBirth(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value &&
    value > "1900-01-01" &&
    parsed.getTime() < Date.now()
  );
}
