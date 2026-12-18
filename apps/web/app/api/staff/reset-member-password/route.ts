import { createClient } from "@supabase/supabase-js";
import type { Database } from "@9thround/database-types";
import {
  MEMBER_PASSWORD_MIN_LENGTH,
  isMemberLoginEmail,
  memberLoginEmailFromPhone,
  normalizeEgyptianMobile,
} from "@9thround/identity";
import { env } from "../../../../src/lib/env";
import { errorResponse, verifyStaffAdmin } from "../../../../src/lib/verify-staff-admin";

/**
 * Resets the password of a member login made by /api/staff/create-member-login,
 * found by mobile number. branch_manager/super_admin only.
 *
 * Deliberately narrower than /api/staff/set-password: it only ever touches
 * an account whose auth email is that number's synthetic member email and
 * whose profile role is still `member`, so it can never be used to change
 * a staff password.
 */
export async function POST(request: Request) {
  const verified = await verifyStaffAdmin(request);
  if (verified instanceof Response) return verified;
  const { callerId, serviceRoleKey } = verified;

  let body: { phone?: unknown; password?: unknown };
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_INPUT", "Malformed request body.", 400);
  }

  const rawPhone = typeof body.phone === "string" ? body.phone : "";
  const password = typeof body.password === "string" ? body.password : "";
  const phone = normalizeEgyptianMobile(rawPhone);
  const loginEmail = memberLoginEmailFromPhone(rawPhone);
  if (!phone || !loginEmail) {
    return errorResponse("INVALID_MOBILE", "Enter a valid Egyptian mobile number (01XXXXXXXXX).", 400);
  }
  if (password.length < MEMBER_PASSWORD_MIN_LENGTH) {
    return errorResponse("INVALID_PASSWORD", "Password must be at least 6 characters.", 400);
  }

  const adminClient = createClient<Database>(env.supabaseUrl ?? "", serviceRoleKey);

  const { data: candidates, error: lookupError } = await adminClient
    .from("profiles")
    .select("id, role")
    .eq("phone", phone)
    .eq("role", "member");
  if (lookupError) {
    return errorResponse("ACCOUNT_CREATE_FAILED", lookupError.message, 500);
  }

  let targetId: string | null = null;
  for (const candidate of candidates ?? []) {
    const { data: userData } = await adminClient.auth.admin.getUserById(candidate.id);
    if (userData.user && isMemberLoginEmail(userData.user.email) && userData.user.email === loginEmail) {
      targetId = candidate.id;
      break;
    }
  }
  if (!targetId) {
    return errorResponse("MEMBER_LOGIN_NOT_FOUND", "No member login exists for this mobile number.", 404);
  }

  const { error } = await adminClient.auth.admin.updateUserById(targetId, { password });
  if (error) {
    return errorResponse("ACCOUNT_CREATE_FAILED", error.message, 500);
  }

  await adminClient.rpc("log_audit_event_as", {
    p_actor_id: callerId,
    p_action: "password_reset",
    p_entity_type: "member_login",
    p_entity_id: targetId,
  });

  return Response.json({ ok: true });
}
