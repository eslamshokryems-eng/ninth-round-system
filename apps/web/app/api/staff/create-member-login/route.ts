import { createClient } from "@supabase/supabase-js";
import type { Database } from "@9thround/database-types";
import { MEMBER_PASSWORD_MIN_LENGTH, memberLoginEmailFromPhone, normalizeEgyptianMobile } from "@9thround/identity";
import { createMemberAccount, isValidDateOfBirth } from "../../../../src/lib/create-member-account";
import { env } from "../../../../src/lib/env";
import { errorResponse, verifyStaffAdmin } from "../../../../src/lib/verify-staff-admin";

/**
 * "Member login" for the Challenges pilot.
 *
 * Members normally create their own login on a competition's join page
 * (/api/join/<id>). For someone who cannot, this route lets a branch_manager or super_admin create one in a single step:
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

  const account = await createMemberAccount(adminClient, { fullName, phone, loginEmail, password, branchId, dateOfBirth });
  if (account instanceof Response) return account;

  await adminClient.rpc("log_audit_event_as", {
    p_actor_id: callerId,
    p_action: "create_member_login",
    p_entity_type: "member_login",
    p_entity_id: account.profileId,
    p_new_value: { full_name: fullName, phone, branch_id: branchId },
  });

  return Response.json({ profileId: account.profileId, phone });
}
