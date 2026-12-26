"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { readPairedStation } from "../../../src/features/smart-coach/station-device";
import Image from "next/image";
import { useAuthStore } from "../../../src/features/auth/store";
import { STAFF_ROLES } from "../../../src/lib/staff-roles";
import { getIdentityModule, getSupabaseClient } from "../../../src/lib/composition-root";
import { translateErrorCode } from "../../../src/lib/translate-error";
import { Button } from "../../../src/components/ui/button";
import { Card } from "../../../src/components/ui/card";
import { TextField } from "../../../src/components/ui/text-field";

/** Reception's own login screen (Phase 3) — reuses SignInUseCase from @9thround/identity, the same Supabase Auth/RLS the mobile app already uses. */
export default function LoginPage() {
  const router = useRouter();
  const status = useAuthStore((state) => state.status);
  const role = useAuthStore((state) => state.role);

  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (status === "signedIn" && role && STAFF_ROLES.has(role)) {
      router.replace(readPairedStation() ? "/smart-coach" : "/dashboard");
    }
  }, [status, role, router]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);

    // Employee ID is the primary login credential now
    // (docs/phase-1/16-employee-login.md); a literal email still works
    // invisibly, so no existing account (including one created before this
    // feature) is ever locked out by this field's relabeling.
    const trimmed = identifier.trim();
    if (!trimmed.includes("@")) {
      // Employee IDs are resolved and signed in on the server
      // (app/api/auth/employee-sign-in), so the employee's email never
      // reaches the browser and repeated attempts are rate-limited.
      const signedIn = await signInWithEmployeeCode(trimmed, password);
      if (signedIn !== "UNAVAILABLE") {
        setIsSubmitting(false);
        if (signedIn !== "ok") setErrorMessage(translateErrorCode(signedIn));
        return;
      }
      // Transitional fallback while resolve_login_email() is still callable
      // from the browser: if the server route itself is down, the old path
      // keeps staff able to sign in. Once the revoke migration is applied,
      // this call fails closed and the user sees the normal sign-in error.
      const resolved = await getIdentityModule().resolveEmployeeCode.execute(trimmed);
      if (resolved.isErr || !resolved.value) {
        setIsSubmitting(false);
        setErrorMessage(translateErrorCode("SIGN_IN_FAILED"));
        return;
      }
      const fallback = await getIdentityModule().signIn.execute({ email: resolved.value, password });
      setIsSubmitting(false);
      if (fallback.isErr) setErrorMessage(translateErrorCode(fallback.error.code));
      return;
    }

    const result = await getIdentityModule().signIn.execute({ email: trimmed, password });

    setIsSubmitting(false);

    if (result.isErr) {
      setErrorMessage(translateErrorCode(result.error.code));
      return;
    }
    // useAuthBootstrap's onAuthStateChange listener picks up the new
    // session and updates the store; the effect above then redirects.
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-bg px-4 py-10">
      <Card className="w-full max-w-sm p-8 shadow-md">
        <div className="mb-8 flex flex-col items-center gap-5">
          <Image src="/brand/logo-wordmark-on-light.png" alt="9th Round" width={190} height={58} priority className="h-auto w-[190px]" />
          <div className="text-center">
            <h1 className="text-lg font-semibold text-ink">Staff sign in</h1>
            <p className="mt-0.5 text-13 text-muted">9th Round Reception</p>
          </div>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
          <TextField
            label="Employee ID"
            type="text"
            autoComplete="username"
            placeholder="e.g. 1"
            value={identifier}
            onChange={(event) => setIdentifier(event.target.value)}
            required
          />
          <TextField
            label="Password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
          {errorMessage ? <p className="text-sm text-danger">{errorMessage}</p> : null}
          <Button type="submit" isLoading={isSubmitting} className="w-full justify-center">
            Sign In
          </Button>
        </form>
      </Card>
    </div>
  );
}

/**
 * Returns "ok" once the browser client holds the session, an error code for
 * translateErrorCode(), or "UNAVAILABLE" when the route itself failed.
 */
async function signInWithEmployeeCode(employeeCode: string, password: string): Promise<string> {
  try {
    const response = await fetch("/api/auth/employee-sign-in", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ employeeCode, password }),
    });
    const payload = (await response.json().catch(() => null)) as
      | { session?: { access_token: string; refresh_token: string }; error?: { code?: string } }
      | null;
    if (response.status === 401) return "SIGN_IN_FAILED";
    if (response.status === 429) return "TOO_MANY_ATTEMPTS";
    if (!response.ok || !payload?.session) return "UNAVAILABLE";
    const supabase = getSupabaseClient();
    const { error } = await supabase.auth.setSession(payload.session);
    if (error) return "SIGN_IN_FAILED";
    // Same audit event the email path records after a successful sign-in.
    void supabase.rpc("log_auth_event", { p_action: "login" });
    return "ok";
  } catch {
    return "UNAVAILABLE";
  }
}
