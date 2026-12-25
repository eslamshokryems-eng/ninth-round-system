import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@9thround/database-types";
import { isValidDateOfBirth } from "../../../../src/lib/create-member-account";
import { readSignup, saveSignup, signupServerClient } from "../../../../src/lib/member-signup";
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

type Params = { params: { challengeId: string } };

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
  const client = signupServerClient();
  if (!client) return errorResponse("SERVER_MISCONFIGURED", "Server is missing Supabase configuration.", 500);
  const challenge = await readChallenge(client, params.challengeId);
  if (!challenge) return errorResponse("CHALLENGE_NOT_FOUND", "This competition does not exist.", 404);
  return Response.json(challenge);
}

export async function POST(request: Request, { params }: Params) {
  const client = signupServerClient();
  if (!client) return errorResponse("SERVER_MISCONFIGURED", "Server is missing Supabase configuration.", 500);

  const signup = await readSignup(request, { emailRequired: true });
  if (signup instanceof Response) return signup;
  const { dateOfBirth } = signup;

  const challenge = await readChallenge(client, params.challengeId);
  if (!challenge) return errorResponse("CHALLENGE_NOT_FOUND", "This competition does not exist.", 404);
  if (!challenge.isOpen) return errorResponse("REGISTRATION_CLOSED", "Registration for this competition is closed.", 409);

  const needsDateOfBirth = challenge.minAge !== null || challenge.maxAge !== null;
  if ((needsDateOfBirth || dateOfBirth) && !isValidDateOfBirth(dateOfBirth)) {
    return errorResponse("INVALID_DATE_OF_BIRTH", "Enter a valid date of birth.", 400);
  }
  const branch =
    challenge.branches.length === 1 ? challenge.branches[0] : challenge.branches.find((row) => row.id === signup.branchId);
  if (!branch) return errorResponse("BRANCH_REQUIRED", "Choose your branch.", 400);

  return saveSignup(client, signup, { branchId: branch.id, challengeId: challenge.id });
}
