"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { MEMBER_PASSWORD_MIN_LENGTH, memberLoginEmailFromPhone } from "@9thround/identity";
import { useAuthStore } from "../../src/features/auth/store";
import { JoinShell, Notice, OffersCheckbox, PhoneField, SwitchMode } from "../../src/features/challenges/join-parts";
import { getIdentityModule } from "../../src/lib/composition-root";
import { Button } from "../../src/components/ui/button";
import { SelectField } from "../../src/components/ui/select-field";
import { TextField } from "../../src/components/ui/text-field";

type Branch = { id: string; name: string };

const EMPTY_FORM = { fullName: "", phone: "", email: "", password: "", dateOfBirth: "", branchId: "" };

/**
 * The permanent sign-up link (and QR code): a visitor makes their own account
 * at any time, whether or not a competition is running, and lands on their
 * Home. New competitions then reach them through the bell.
 */
export default function JoinPage() {
  const router = useRouter();
  const authStatus = useAuthStore((state) => state.status);
  const role = useAuthStore((state) => state.role);

  const [branches, setBranches] = useState<Branch[] | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [mode, setMode] = useState<"signup" | "signin">("signup");
  const [form, setForm] = useState(EMPTY_FORM);
  const [wantsOffers, setWantsOffers] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (key: keyof typeof EMPTY_FORM, value: string) => setForm((current) => ({ ...current, [key]: value }));

  const loadBranches = useCallback(async () => {
    setHasFailed(false);
    try {
      const response = await fetch("/api/join", { cache: "no-store" });
      if (!response.ok) throw new Error();
      setBranches(((await response.json()) as { branches: Branch[] }).branches);
    } catch {
      setHasFailed(true);
    }
  }, []);

  useEffect(() => {
    void loadBranches();
  }, [loadBranches]);

  const isMember = authStatus === "signedIn" && role === "member";
  useEffect(() => {
    if (isMember) router.replace("/my-challenges");
  }, [isMember, router]);

  /** The effect above opens Home once the session is ready. */
  async function signIn(): Promise<boolean> {
    const email = memberLoginEmailFromPhone(form.phone);
    const result = email ? await getIdentityModule().signIn.execute({ email, password: form.password }) : null;
    if (!result?.isOk) setError("The mobile number or password is not right.");
    return result?.isOk ?? false;
  }

  async function signUp() {
    const response = await fetch("/api/join", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...form, marketingOptIn: wantsOffers }),
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
      if (body?.error?.code === "MEMBER_LOGIN_EXISTS") {
        setMode("signin");
        setError("This mobile number already has an account. Enter its password to sign in.");
      } else {
        setError(body?.error?.message ?? "Could not create your account. Please try again.");
      }
      return;
    }
    if (!(await signIn())) {
      setMode("signin");
      setError("Your account is ready. Sign in to open it.");
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setIsBusy(true);
    void (mode === "signup" ? signUp() : signIn())
      .catch(() => setError("Something went wrong. Check your connection and try again."))
      .finally(() => setIsBusy(false));
  }

  function switchMode(next: "signup" | "signin") {
    setMode(next);
    setError(null);
  }

  const alert = error ? (
    <p className="rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm text-danger" role="alert">
      {error}
    </p>
  ) : null;

  let content: ReactNode;
  if (authStatus === "hydrating" || isMember) {
    content = <p className="py-8 text-center text-sm text-muted">Loading…</p>;
  } else if (authStatus === "signedIn" && !isBusy) {
    content = (
      <Notice title="You're signed in as staff" text="This link is for athletes. To try it, open it in a private window, or sign out first.">
        <Button variant="secondary" onClick={() => void getIdentityModule().signOut()}>
          Sign out
        </Button>
      </Notice>
    );
  } else if (mode === "signin") {
    content = (
      <form className="space-y-4" onSubmit={handleSubmit}>
        <h1 className="text-2xl font-bold text-ink">Sign in</h1>
        <PhoneField value={form.phone} onChange={(value) => update("phone", value)} />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          value={form.password}
          onChange={(e) => update("password", e.target.value)}
          required
        />
        {alert}
        <Button type="submit" isLoading={isBusy} className="w-full justify-center">
          Sign in
        </Button>
        <SwitchMode label="New here? Create your account" onClick={() => switchMode("signup")} />
        <p className="text-center text-13 text-muted">Forgot your password? Ask the front desk to reset it.</p>
      </form>
    );
  } else if (hasFailed) {
    content = (
      <Notice title="Could not load the page" text="Check your connection and try again.">
        <Button onClick={() => void loadBranches()}>Try again</Button>
      </Notice>
    );
  } else if (!branches) {
    content = <p className="py-8 text-center text-sm text-muted">Loading…</p>;
  } else {
    content = (
      <form className="space-y-4" onSubmit={handleSubmit}>
        <div>
          <h1 className="text-2xl font-bold text-ink">Create your account</h1>
          <p className="mt-1 text-sm text-muted">One account for every competition. We&apos;ll show you when a new one opens.</p>
        </div>
        <TextField label="Full name" autoComplete="name" maxLength={100} value={form.fullName} onChange={(e) => update("fullName", e.target.value)} required />
        <PhoneField value={form.phone} onChange={(value) => update("phone", value)} hint="You will sign in with this number." />
        <TextField
          label="Choose a password"
          type="password"
          autoComplete="new-password"
          minLength={MEMBER_PASSWORD_MIN_LENGTH}
          maxLength={72}
          hint={`At least ${MEMBER_PASSWORD_MIN_LENGTH} characters.`}
          value={form.password}
          onChange={(e) => update("password", e.target.value)}
          required
        />
        {branches.length > 1 ? (
          <SelectField label="Your branch" value={form.branchId} onChange={(e) => update("branchId", e.target.value)} required>
            <option value="">Select a branch…</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </SelectField>
        ) : (
          <p className="text-sm text-muted">
            Branch: <strong className="text-ink">{branches[0]?.name}</strong>
          </p>
        )}
        <TextField label="Email (optional)" type="email" autoComplete="email" maxLength={254} value={form.email} onChange={(e) => update("email", e.target.value)} />
        <TextField
          label="Date of birth (optional)"
          type="date"
          hint="Needed for competitions with an age limit."
          value={form.dateOfBirth}
          onChange={(e) => update("dateOfBirth", e.target.value)}
        />
        <OffersCheckbox checked={wantsOffers} onChange={setWantsOffers} />
        {alert}
        <Button type="submit" isLoading={isBusy} className="w-full justify-center">
          Create account
        </Button>
        <SwitchMode label="Already have an account? Sign in" onClick={() => switchMode("signin")} />
      </form>
    );
  }

  return <JoinShell>{content}</JoinShell>;
}
