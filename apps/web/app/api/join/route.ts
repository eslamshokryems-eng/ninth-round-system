import { isValidDateOfBirth } from "../../../src/lib/create-member-account";
import { readSignup, saveSignup, signupServerClient } from "../../../src/lib/member-signup";
import { errorResponse } from "../../../src/lib/verify-staff-admin";

/**
 * The permanent sign-up link, tied to no competition. No session is needed.
 *
 *   GET   the branches to choose from (id and name only).
 *   POST  creates the visitor's own `member` account.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const client = signupServerClient();
  if (!client) return errorResponse("SERVER_MISCONFIGURED", "Server is missing Supabase configuration.", 500);
  const { data, error } = await client.from("branches").select("id, name").order("name");
  if (error || !data?.length) return errorResponse("BRANCHES_UNAVAILABLE", "Could not load the branches.", 500);
  return Response.json({ branches: data });
}

export async function POST(request: Request) {
  const client = signupServerClient();
  if (!client) return errorResponse("SERVER_MISCONFIGURED", "Server is missing Supabase configuration.", 500);
  const signup = await readSignup(request, { emailRequired: false });
  if (signup instanceof Response) return signup;
  if (signup.dateOfBirth && !isValidDateOfBirth(signup.dateOfBirth)) {
    return errorResponse("INVALID_DATE_OF_BIRTH", "Enter a valid date of birth.", 400);
  }

  const { data: branches, error } = await client.from("branches").select("id");
  if (error) return errorResponse("ACCOUNT_CREATE_FAILED", "Could not create your account. Please try again.", 500);
  const rows = (branches ?? []) as { id: string }[];
  const branch = rows.length === 1 ? rows[0] : rows.find((row) => row.id === signup.branchId);
  if (!branch) return errorResponse("BRANCH_REQUIRED", "Choose your branch.", 400);

  return saveSignup(client, signup, { branchId: branch.id, challengeId: null });
}
