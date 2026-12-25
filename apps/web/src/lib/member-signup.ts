import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@9thround/database-types";
import { MEMBER_PASSWORD_MIN_LENGTH, memberLoginEmailFromPhone, normalizeEgyptianMobile } from "@9thround/identity";
import { createMemberAccount } from "./create-member-account";
import { env } from "./env";
import { errorResponse } from "./verify-staff-admin";

/**
 * The server side of the two public sign-up pages: /join (an account only) and
 * /join/<competition> (an account, then the entry). Server only.
 */

/** Sign-ups accepted per link per hour: far above a busy gym, far below a script. */
const MAX_SIGNUPS_PER_HOUR = 150;

export interface MemberSignup {
  fullName: string;
  phone: string;
  loginEmail: string;
  email: string | null;
  password: string;
  dateOfBirth: string;
  branchId: string;
  marketingOptIn: boolean;
}

export function signupServerClient(): SupabaseClient<Database> | null {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!env.supabaseUrl || !serviceRoleKey) return null;
  return createClient<Database>(env.supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
}

/** Reads and checks what the visitor typed. Anything else they send (role, status…) is ignored. */
export async function readSignup(request: Request, { emailRequired }: { emailRequired: boolean }): Promise<MemberSignup | Response> {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return errorResponse("INVALID_INPUT", "Malformed request body.", 400);
  }
  const field = (name: string) => (typeof body?.[name] === "string" ? (body[name] as string).trim() : "");
  const fullName = field("fullName");
  const phone = normalizeEgyptianMobile(field("phone"));
  const loginEmail = memberLoginEmailFromPhone(field("phone"));
  const email = field("email").toLowerCase();
  const password = typeof body?.password === "string" ? body.password : "";

  if (!fullName || fullName.length > 100) return errorResponse("FULL_NAME_REQUIRED", "Enter your full name.", 400);
  if (!phone || !loginEmail) {
    return errorResponse("INVALID_MOBILE", "Enter a valid Egyptian mobile number (01XXXXXXXXX).", 400);
  }
  if ((emailRequired || email) && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    return errorResponse("INVALID_EMAIL", "Enter a valid email address.", 400);
  }
  if (password.length < MEMBER_PASSWORD_MIN_LENGTH || password.length > 72) {
    return errorResponse("INVALID_PASSWORD", "Password must be at least 6 characters.", 400);
  }
  return {
    fullName,
    phone,
    loginEmail,
    email: email || null,
    password,
    dateOfBirth: field("dateOfBirth"),
    branchId: field("branchId"),
    marketingOptIn: body.marketingOptIn === true,
  };
}

/** Creates the `member` account and stores its contact details and offers consent. */
export async function saveSignup(
  client: SupabaseClient<Database>,
  signup: MemberSignup,
  { branchId, challengeId }: { branchId: string; challengeId: string | null },
): Promise<Response> {
  const recent = client
    .from("challenge_signups")
    .select("profile_id", { count: "exact", head: true })
    .gte("created_at", new Date(Date.now() - 3_600_000).toISOString());
  const { count, error: countError } = await (challengeId ? recent.eq("challenge_id", challengeId) : recent.is("challenge_id", null));
  if (countError) return errorResponse("ACCOUNT_CREATE_FAILED", "Could not create your account. Please try again.", 500);
  if ((count ?? 0) >= MAX_SIGNUPS_PER_HOUR) {
    return errorResponse("TOO_MANY_SIGNUPS", "Too many sign-ups right now. Please ask a coach to register you.", 429);
  }

  const { fullName, phone, loginEmail, password, dateOfBirth } = signup;
  const account = await createMemberAccount(client, { fullName, phone, loginEmail, password, branchId, dateOfBirth });
  if (account instanceof Response) return account;

  const { error: signupError } = await client.from("challenge_signups").insert({
    profile_id: account.profileId,
    challenge_id: challengeId,
    branch_id: branchId,
    email: signup.email,
    marketing_opt_in: signup.marketingOptIn,
  });
  if (signupError) {
    await client.auth.admin.deleteUser(account.profileId);
    return errorResponse("ACCOUNT_CREATE_FAILED", "Could not create your account. Please try again.", 500);
  }

  await client.rpc("log_audit_event_as", {
    p_actor_id: account.profileId,
    p_action: "self_signup_member_login",
    p_entity_type: "member_login",
    p_entity_id: account.profileId,
    p_new_value: { full_name: fullName, phone, branch_id: branchId, challenge_id: challengeId },
  });
  return Response.json({ ok: true });
}
