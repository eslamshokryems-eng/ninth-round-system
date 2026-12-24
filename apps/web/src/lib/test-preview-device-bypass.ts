/** Project ref of 9th-round-challenges, the TEST Supabase project (demo data only). */
const TEST_SUPABASE_HOST = "qpfbkgooaroknmhkylsu.supabase.co";

/**
 * True only on a Vercel PREVIEW deployment whose database is the TEST
 * Supabase project. There, staff sign in with a password alone, without the
 * emailed device code (no Resend key is configured for that preview).
 *
 * Both conditions are server-side facts a client cannot influence, and both
 * must hold: a production deployment has VERCEL_ENV=production, and any
 * deployment using the production database has a different host. Anything
 * missing or unparseable means NOT bypassed.
 *
 * Remove after the Challenges pilot.
 */
export function isTestPreviewWithoutDeviceCheck(
  vercelEnv: string | undefined,
  supabaseUrl: string | undefined,
): boolean {
  if (vercelEnv !== "preview" || !supabaseUrl) return false;
  try {
    const url = new URL(supabaseUrl);
    return url.protocol === "https:" && url.host === TEST_SUPABASE_HOST;
  } catch {
    return false;
  }
}
