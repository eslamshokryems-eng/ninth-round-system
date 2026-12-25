import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@9thround/database-types";
import { errorResponse } from "./verify-staff-admin";

export interface NewMemberAccount {
  fullName: string;
  /** Normalised 01XXXXXXXXX number and the login email derived from it. */
  phone: string;
  loginEmail: string;
  password: string;
  branchId: string;
  dateOfBirth: string;
}

/**
 * Creates an ordinary `member` account that signs in with its mobile number.
 * Server only: needs the service-role client. Returns the new profile id, or
 * the error Response to send back. Shared by the staff "Member logins" page
 * and the public join page.
 */
export async function createMemberAccount(
  adminClient: SupabaseClient<Database>,
  account: NewMemberAccount,
): Promise<{ profileId: string } | Response> {
  const { data: created, error: createError } = await adminClient.auth.admin.createUser({
    email: account.loginEmail,
    password: account.password,
    email_confirm: true,
    user_metadata: { full_name: account.fullName },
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
    .update({
      phone: account.phone,
      branch_id: account.branchId,
      ...(account.dateOfBirth ? { date_of_birth: account.dateOfBirth } : {}),
    })
    .eq("id", created.user.id);
  if (updateError) {
    // Don't leave a half-made login behind: remove it so it can be retried.
    await adminClient.auth.admin.deleteUser(created.user.id);
    return errorResponse("ACCOUNT_CREATE_FAILED", updateError.message, 500);
  }
  return { profileId: created.user.id };
}

/** A real calendar date (YYYY-MM-DD), after 1900 and before today. */
export function isValidDateOfBirth(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value &&
    value > "1900-01-01" &&
    parsed.getTime() < Date.now()
  );
}
