import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@9thround/database-types";
import { env } from "../../../../src/lib/env";
import { errorResponse } from "../../../../src/lib/verify-staff-admin";

/**
 * Employee-ID sign-in, done on the server so the employee's email never
 * reaches the browser. Before this route, the login page called
 * resolve_login_email() as `anon` straight from the browser, which let
 * anyone turn the short, sequential employee codes into staff emails.
 *
 * Flow: rate-limit check -> resolve the code to an email with the
 * service-role key -> password sign-in with a throwaway anon client ->
 * hand only the session tokens back. The client then calls setSession().
 */

const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES_PER_CODE = 10;
const MAX_ATTEMPTS_PER_IP = 30;

function clientIpHash(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for") ?? "";
  const ip = forwarded.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const pepper = process.env.DEVICE_VERIFICATION_PEPPER ?? "";
  return createHash("sha256").update(`${pepper}:${ip}`).digest("hex");
}

export async function POST(request: Request) {
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!env.supabaseUrl || !env.supabaseAnonKey || !serviceRoleKey) {
    return errorResponse("SERVER_MISCONFIGURED", "Server is missing Supabase configuration.", 500);
  }

  let body: { employeeCode?: unknown; password?: unknown };
  try {
    body = await request.json();
  } catch {
    return errorResponse("INVALID_INPUT", "Malformed request body.", 400);
  }

  const employeeCode = typeof body.employeeCode === "string" ? body.employeeCode.trim() : "";
  const password = typeof body.password === "string" ? body.password : "";
  if (!employeeCode || employeeCode.length > 32 || !password || password.length > 200) {
    return errorResponse("SIGN_IN_FAILED", "Incorrect Employee ID or password.", 401);
  }

  const adminClient = createClient<Database>(env.supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const ipHash = clientIpHash(request);
  const since = new Date(Date.now() - WINDOW_MS).toISOString();

  const [ipCount, codeFailures] = await Promise.all([
    adminClient.from("login_attempts").select("id", { count: "exact", head: true }).eq("ip_hash", ipHash).gte("created_at", since),
    adminClient
      .from("login_attempts")
      .select("id", { count: "exact", head: true })
      .eq("employee_code", employeeCode)
      .eq("succeeded", false)
      .gte("created_at", since),
  ]);
  if (ipCount.error || codeFailures.error) {
    return errorResponse("SIGN_IN_FAILED", "Sign-in is unavailable right now. Try again.", 503);
  }
  if ((ipCount.count ?? 0) >= MAX_ATTEMPTS_PER_IP || (codeFailures.count ?? 0) >= MAX_FAILURES_PER_CODE) {
    return errorResponse("TOO_MANY_ATTEMPTS", "Too many attempts. Wait 15 minutes and try again.", 429);
  }

  const recordAttempt = (succeeded: boolean) =>
    adminClient.from("login_attempts").insert({ employee_code: employeeCode, ip_hash: ipHash, succeeded });

  const { data: email, error: resolveError } = await adminClient.rpc("resolve_login_email", {
    p_employee_code: employeeCode,
  });
  if (resolveError) {
    return errorResponse("SIGN_IN_FAILED", "Sign-in is unavailable right now. Try again.", 503);
  }

  if (!email) {
    await recordAttempt(false);
    await adminClient.rpc("log_auth_event", { p_action: "failed_login", p_identifier: employeeCode });
    return errorResponse("SIGN_IN_FAILED", "Incorrect Employee ID or password.", 401);
  }

  const authClient = createClient<Database>(env.supabaseUrl, env.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await authClient.auth.signInWithPassword({ email, password });
  if (error || !data.session) {
    await recordAttempt(false);
    await adminClient.rpc("log_auth_event", { p_action: "failed_login", p_identifier: employeeCode });
    return errorResponse("SIGN_IN_FAILED", "Incorrect Employee ID or password.", 401);
  }

  await recordAttempt(true);
  return Response.json({
    session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token },
  });
}
