import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@9thround/database-types";
import { MEMBER_PASSWORD_MIN_LENGTH, memberLoginEmailFromPhone, normalizeEgyptianMobile } from "@9thround/identity";
import { createMemberAccount, isValidDateOfBirth } from "../../../../src/lib/create-member-account";
import { env } from "../../../../src/lib/env";
import { errorResponse } from "../../../../src/lib/verify-staff-admin";
import type { JoinChallengeInfo } from "../../../../src/features/challenges/join";

/**
 * The public join link of ONE competition. No session is needed.
 *
 *   GET   what the page shows before sign-in: title, dates, units, age limits.
 *         Never participants, staff or a draft.
 *   POST  creates the visitor's own `member` account (they choose the
 *         password) and stores their contact details and offers consent.
 *
 * It does not enter them in the competition: the page then signs in as the new
 * member and calls request_challenge_participation(), so the database applies
 * the same registration window, branch and age rules as for any other member.
 */
export const dynamic = "force-dynamic";

/** Sign-ups accepted per competition per hour: far above a busy gym, far below a script. */
const MAX_SIGNUPS_PER_HOUR = 150;

type Params = { params: { challengeId: string } };

function serverClient(): SupabaseClient<Database> | null {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!env.supabaseUrl || !serviceRoleKey) return null;
  return createClient<Database>(env.supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
}

async function readChallenge(client: SupabaseClient<Database>, challengeId: string): Promise<JoinChallengeInfo | null> {
  if (!/^[0-9a-f-]{36}$/i.test(challengeId)) return null;
  const { data: challenge } = await client
    .from("challenges")
    .select("id, title, description, scope, branch_id, status, measurement_unit, scoring_direction, registration_start_at, registration_end_at, starts_at, ends_at")
    .eq("id", challengeId)
    .neq("status", "draft")
    .maybeSingle();
  if (!challenge) return null;

  const [{ data: rules }, { data: open }, { data: branches }] = await Promise.all([
    client.from("challenge_eligibility_rules").select("rule_type, value").eq("challenge_id", challengeId),
    client.from("challenge_branches").select("branch_id").eq("challenge_id", challengeId),
    client.from("branches").select("id, name").order("name"),
  ]);
  const openIds = new Set(((open ?? []) as { branch_id: string }[]).map((row) => row.branch_id));
  const ageOf = (type: string) => {
    const rule = ((rules ?? []) as { rule_type: string; value: { age?: number } }[]).find((row) => row.rule_type === type);
    return typeof rule?.value?.age === "number" ? rule.value.age : null;
  };
  const now = Date.now();
  return {
    id: challenge.id,
    title: challenge.title,
    description: challenge.description,
    scope: challenge.scope,
    measurementUnit: challenge.measurement_unit,
    higherIsBetter: challenge.scoring_direction === "HIGHER_IS_BETTER",
    startsAt: challenge.starts_at,
    endsAt: challenge.ends_at,
    registrationEndAt: challenge.registration_end_at,
    isOpen:
      (challenge.status === "registration_open" || challenge.status === "active") &&
      now >= new Date(challenge.registration_start_at).getTime() &&
      now <= new Date(challenge.registration_end_at).getTime(),
    minAge: ageOf("min_age"),
    maxAge: ageOf("max_age"),
    branches: ((branches ?? []) as { id: string; name: string }[]).filter((branch) =>
      challenge.scope === "GLOBAL" ? true : challenge.scope === "BRANCH" ? branch.id === challenge.branch_id : openIds.has(branch.id),
    ),
  };
}

export async function GET(_request: Request, { params }: Params) {
  const client = serverClient();
  if (!client) return errorResponse("SERVER_MISCONFIGURED", "Server is missing Supabase configuration.", 500);
  const challenge = await readChallenge(client, params.challengeId);
  if (!challenge) return errorResponse("CHALLENGE_NOT_FOUND", "This competition does not exist.", 404);
  return Response.json(challenge);
}

export async function POST(request: Request, { params }: Params) {
  const client = serverClient();
  if (!client) return errorResponse("SERVER_MISCONFIGURED", "Server is missing Supabase configuration.", 500);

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
  const dateOfBirth = field("dateOfBirth");

  if (!fullName || fullName.length > 100) return errorResponse("FULL_NAME_REQUIRED", "Enter your full name.", 400);
  if (!phone || !loginEmail) {
    return errorResponse("INVALID_MOBILE", "Enter a valid Egyptian mobile number (01XXXXXXXXX).", 400);
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return errorResponse("INVALID_EMAIL", "Enter a valid email address.", 400);
  }
  if (password.length < MEMBER_PASSWORD_MIN_LENGTH || password.length > 72) {
    return errorResponse("INVALID_PASSWORD", "Password must be at least 6 characters.", 400);
  }

  const challenge = await readChallenge(client, params.challengeId);
  if (!challenge) return errorResponse("CHALLENGE_NOT_FOUND", "This competition does not exist.", 404);
  if (!challenge.isOpen) return errorResponse("REGISTRATION_CLOSED", "Registration for this competition is closed.", 409);

  const needsDateOfBirth = challenge.minAge !== null || challenge.maxAge !== null;
  if ((needsDateOfBirth || dateOfBirth) && !isValidDateOfBirth(dateOfBirth)) {
    return errorResponse("INVALID_DATE_OF_BIRTH", "Enter a valid date of birth.", 400);
  }
  const branch =
    challenge.branches.length === 1 ? challenge.branches[0] : challenge.branches.find((row) => row.id === field("branchId"));
  if (!branch) return errorResponse("BRANCH_REQUIRED", "Choose your branch.", 400);

  const { count, error: countError } = await client
    .from("challenge_signups")
    .select("profile_id", { count: "exact", head: true })
    .eq("challenge_id", challenge.id)
    .gte("created_at", new Date(Date.now() - 3_600_000).toISOString());
  if (countError) return errorResponse("ACCOUNT_CREATE_FAILED", "Could not create your account. Please try again.", 500);
  if ((count ?? 0) >= MAX_SIGNUPS_PER_HOUR) {
    return errorResponse("TOO_MANY_SIGNUPS", "Too many sign-ups right now. Please ask a coach to register you.", 429);
  }

  const account = await createMemberAccount(client, { fullName, phone, loginEmail, password, branchId: branch.id, dateOfBirth });
  if (account instanceof Response) return account;

  const { error: signupError } = await client.from("challenge_signups").insert({
    profile_id: account.profileId,
    challenge_id: challenge.id,
    branch_id: branch.id,
    email,
    marketing_opt_in: body.marketingOptIn === true,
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
    p_new_value: { full_name: fullName, phone, branch_id: branch.id, challenge_id: challenge.id },
  });
  return Response.json({ ok: true });
}
