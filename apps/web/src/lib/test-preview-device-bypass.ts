/** Project ref of 9th-round-challenges, the TEST Supabase project (demo data only). */
const TEST_SUPABASE_HOST = "qpfbkgooaroknmhkylsu.supabase.co";

/**
 * True only on the Challenges trial site: a deployment whose database is the
 * TEST Supabase project AND that is either a Vercel PREVIEW or the separate
 * trial project (ninth-round-challenges-trial, which alone sets
 * CHALLENGES_TRIAL_PROJECT=on; its site is a Vercel "production" deployment
 * so that members can open it without a Vercel account). There, staff sign in
 * with a password alone, without the emailed device code (no Resend key is
 * configured for the trial).
 *
 * All of these are server-side facts a client cannot influence. The TEST
 * database is always required, so the live system, which uses the production
 * database, can never match, even if the trial variable were set on it.
 * Anything missing or unparseable means NOT bypassed.
 *
 * Remove after the Challenges pilot.
 */
export function isTestPreviewWithoutDeviceCheck(
  vercelEnv: string | undefined,
  supabaseUrl: string | undefined,
  trialProject?: string | undefined,
): boolean {
  const isTrialSite = vercelEnv === "preview" || (vercelEnv === "production" && trialProject === "on");
  if (!isTrialSite || !supabaseUrl) return false;
  try {
    const url = new URL(supabaseUrl);
    return url.protocol === "https:" && url.host === TEST_SUPABASE_HOST;
  } catch {
    return false;
  }
}
