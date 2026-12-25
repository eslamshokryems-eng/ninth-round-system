"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { readPairedStation } from "../../../src/features/smart-coach/station-device";
import Image from "next/image";
import Link from "next/link";
import { useAuthStore } from "../../../src/features/auth/store";
import { memberLoginEmailFromPhone } from "@9thround/identity";
import { STAFF_ROLES } from "../../../src/lib/staff-roles";
import { getIdentityModule } from "../../../src/lib/composition-root";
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
    if (status !== "signedIn" || !role) return;
    if (STAFF_ROLES.has(role)) {
      router.replace(readPairedStation() ? "/smart-coach" : "/dashboard");
      return;
    }
    // A `member` account has no Reception screens, but it does have the
    // athlete area: display name, competitions to join, and its own
    // submission status. Everything there is the same RLS-filtered data
    // the member could read anyway — the redirect is routing, not a
    // privilege.
    if (role === "member") {
      router.replace("/my-challenges");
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
    //
    // A mobile number signs a member in (Challenges pilot): it maps to the
    // member's synthetic login email directly, with no database lookup
    // (packages/identity/domain/member-login.ts). Employee IDs never look
    // like a mobile number, so the two can't collide.
    const trimmed = identifier.trim();
    let email = trimmed;
    const memberEmail = trimmed.includes("@") ? null : memberLoginEmailFromPhone(trimmed);
    if (memberEmail) {
      email = memberEmail;
    } else if (!trimmed.includes("@")) {
      const resolved = await getIdentityModule().resolveEmployeeCode.execute(trimmed);
      if (resolved.isErr || !resolved.value) {
        setIsSubmitting(false);
        setErrorMessage(translateErrorCode("SIGN_IN_FAILED"));
        return;
      }
      email = resolved.value;
    }

    const result = await getIdentityModule().signIn.execute({ email, password });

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
            <h1 className="text-lg font-semibold text-ink">Sign in</h1>
            <p className="mt-0.5 text-13 text-muted">Staff: Employee ID · Members: mobile number</p>
          </div>
        </div>

        <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-4">
          <TextField
            label="Employee ID or mobile number"
            type="text"
            autoComplete="username"
            placeholder="e.g. 1 or 01012345678"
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
        <p className="mt-6 text-center text-13 text-muted">
          New member?{" "}
          <Link href="/join" className="font-semibold text-brand underline">
            Create your account
          </Link>
        </p>
      </Card>
    </div>
  );
}
