"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams } from "next/navigation";
import { MAX_DISPLAY_NAME_LENGTH, MIN_DISPLAY_NAME_LENGTH } from "@9thround/challenges";
import { MEMBER_PASSWORD_MIN_LENGTH, memberLoginEmailFromPhone } from "@9thround/identity";
import { useAuthStore } from "../../../src/features/auth/store";
import { getChallengesModule, getIdentityModule } from "../../../src/lib/composition-root";
import { translateErrorCode } from "../../../src/lib/translate-error";
import { formatDate } from "../../../src/features/challenges/presentation";
import type { JoinChallengeInfo } from "../../../src/features/challenges/join";
import { Button } from "../../../src/components/ui/button";
import { Card } from "../../../src/components/ui/card";
import { SelectField } from "../../../src/components/ui/select-field";
import { TextField } from "../../../src/components/ui/text-field";

type Entry = { status: "approved" | "rejected"; reason: string | null };

const EMPTY_FORM = { fullName: "", phone: "", email: "", password: "", athleteName: "", dateOfBirth: "", branchId: "" };

/**
 * The link (or QR code) a visitor gets for ONE competition. In one step they
 * make their own account, sign in and enter; nobody approves anything. A
 * member who already has an account signs in here instead, and enters with one
 * tap. The database still decides who may enter (window, branch, age).
 */
export default function JoinChallengePage() {
  const challengeId = useParams<{ challengeId: string }>()?.challengeId ?? "";
  const authStatus = useAuthStore((state) => state.status);
  const role = useAuthStore((state) => state.role);
  const ownBranchId = useAuthStore((state) => state.branchId);

  const [info, setInfo] = useState<JoinChallengeInfo | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "missing" | "failed">("loading");
  const [mode, setMode] = useState<"signup" | "signin">("signup");
  const [form, setForm] = useState(EMPTY_FORM);
  const [wantsOffers, setWantsOffers] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // The signed-in member's own state. `undefined` until it has been read.
  const [savedName, setSavedName] = useState<string | null | undefined>(undefined);
  const [entry, setEntry] = useState<Entry | null>(null);

  const update = (key: keyof typeof EMPTY_FORM, value: string) => setForm((current) => ({ ...current, [key]: value }));

  const loadInfo = useCallback(async () => {
    setLoadState("loading");
    try {
      const response = await fetch(`/api/join/${encodeURIComponent(challengeId)}`, { cache: "no-store" });
      if (response.ok) {
        setInfo((await response.json()) as JoinChallengeInfo);
        setLoadState("ready");
      } else {
        setLoadState(response.status === 404 ? "missing" : "failed");
      }
    } catch {
      setLoadState("failed");
    }
  }, [challengeId]);

  useEffect(() => {
    void loadInfo();
  }, [loadInfo]);

  const loadMine = useCallback(async () => {
    const challengesModule = getChallengesModule();
    const [name, entries] = await Promise.all([
      challengesModule.getOwnChallengeDisplayName.execute(),
      challengesModule.listOwnChallengeParticipations.execute(),
    ]);
    setSavedName(name.isOk ? (name.value?.displayName ?? null) : null);
    const mine = entries.isOk ? entries.value.find((row) => row.challengeId === challengeId) : undefined;
    setEntry(mine ? { status: mine.status, reason: mine.eligibilityReason } : null);
  }, [challengeId]);

  const isMember = authStatus === "signedIn" && role === "member";
  useEffect(() => {
    // While a form is being submitted, the submit handler does this in order.
    if (isMember && !isBusy && savedName === undefined) void loadMine();
    if (authStatus === "signedOut" && !isBusy) {
      setSavedName(undefined);
      setEntry(null);
    }
  }, [isMember, authStatus, isBusy, savedName, loadMine]);

  async function signIn(): Promise<boolean> {
    const email = memberLoginEmailFromPhone(form.phone);
    if (!email) {
      setError(translateErrorCode("INVALID_MOBILE"));
      return false;
    }
    const result = await getIdentityModule().signIn.execute({ email, password: form.password });
    if (result.isErr) setError("The mobile number or password is not right.");
    return result.isOk;
  }

  /** Saves the athlete name if needed, then enters the competition. */
  async function enter(athleteName: string | null, branchId: string | null) {
    if (!info) return;
    const challengesModule = getChallengesModule();
    if (athleteName) {
      const named = await challengesModule.setChallengeDisplayName.execute({ displayName: athleteName });
      if (named.isErr) {
        setError(named.error.message);
        return;
      }
      setSavedName(athleteName.trim());
    }
    const joined = await challengesModule.requestChallengeParticipation.execute({
      challengeId: info.id,
      branchId: info.scope === "GLOBAL" ? null : branchId,
    });
    if (joined.isErr) setError(joined.error.message);
    else setEntry({ status: joined.value.status, reason: joined.value.eligibilityReason });
  }

  async function run(action: () => Promise<void>) {
    setError(null);
    setIsBusy(true);
    try {
      await action();
    } catch {
      setError("Something went wrong. Check your connection and try again.");
    } finally {
      setIsBusy(false);
    }
  }

  function handleSignup(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      if (!info) return;
      const { athleteName, ...account } = form;
      const response = await fetch(`/api/join/${info.id}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...account, marketingOptIn: wantsOffers }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: { code?: string; message?: string } } | null;
        if (body?.error?.code === "MEMBER_LOGIN_EXISTS") {
          setMode("signin");
          setError("This mobile number already has an account. Enter its password to join.");
        } else {
          setError(body?.error?.message ?? "Could not create your account. Please try again.");
        }
        return;
      }
      if (!(await signIn())) {
        setMode("signin");
        return;
      }
      setSavedName(null);
      await enter(athleteName, info.branches.length === 1 ? info.branches[0]!.id : form.branchId);
    });
  }

  function handleSignin(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      if (await signIn()) await loadMine();
    });
  }

  function handleEnter(event: FormEvent) {
    event.preventDefault();
    void run(() => enter(savedName ? null : form.athleteName, ownBranchId));
  }

  const alert = error ? (
    <p className="rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm text-danger" role="alert">
      {error}
    </p>
  ) : null;

  const athleteField = (
    <TextField
      label="Athlete name"
      hint="Shown on the gym screen and the ranking."
      value={form.athleteName}
      onChange={(e) => update("athleteName", e.target.value)}
      minLength={MIN_DISPLAY_NAME_LENGTH}
      maxLength={MAX_DISPLAY_NAME_LENGTH}
      placeholder="Iron Fist"
      required
    />
  );

  let content: ReactNode;
  if (loadState === "missing") {
    content = <Notice title="Competition not found" text="Check the link, or ask the front desk for a new one." />;
  } else if (loadState === "failed") {
    content = (
      <Notice title="Could not load the competition" text="Check your connection and try again.">
        <Button onClick={() => void loadInfo()}>Try again</Button>
      </Notice>
    );
  } else if (!info || authStatus === "hydrating" || (isMember && !isBusy && savedName === undefined)) {
    content = <p className="py-8 text-center text-sm text-muted">Loading…</p>;
  } else if (entry?.status === "approved") {
    content = (
      <Notice title="You're in!" text="Go to any competition coach on shift and give them your athlete name:">
        <p dir="auto" className="rounded-lg bg-subtle py-4 text-center text-2xl font-bold text-ink" data-testid="athlete-name">
          {savedName}
        </p>
        <Link
          href={`/my-challenges/${info.id}`}
          className="block rounded-control bg-brand px-4 py-2.5 text-center text-sm font-semibold text-white hover:bg-brand-hover"
        >
          See the ranking
        </Link>
        <p className="text-13 text-muted">Next time, sign in with your mobile number and password.</p>
      </Notice>
    );
  } else if (entry) {
    content = <Notice title="You can't enter this one" text={entry.reason ?? "You are not eligible for this competition."} />;
  } else if (!info.isOpen) {
    content = <Notice title="Registration is closed" text="Ask the front desk about the next competition." />;
  } else if (authStatus === "signedIn" && !isMember && !isBusy) {
    content = (
      <Notice title="You're signed in as staff" text="This link is for athletes. To try it, open it in a private window, or sign out first.">
        <Button variant="secondary" onClick={() => void getIdentityModule().signOut()}>
          Sign out
        </Button>
      </Notice>
    );
  } else if (isMember && !isBusy) {
    content = (
      <form className="space-y-4" onSubmit={handleEnter}>
        {savedName ? (
          <p className="text-sm text-ink">
            Entering as <strong dir="auto">{savedName}</strong>
          </p>
        ) : (
          athleteField
        )}
        {alert}
        <Button type="submit" className="w-full justify-center">
          Join the competition
        </Button>
      </form>
    );
  } else if (mode === "signin") {
    content = (
      <form className="space-y-4" onSubmit={handleSignin}>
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
        <SwitchMode label="New here? Create your account" onClick={() => { setMode("signup"); setError(null); }} />
        <p className="text-center text-13 text-muted">Forgot your password? Ask the front desk to reset it.</p>
      </form>
    );
  } else {
    content = (
      <form className="space-y-4" onSubmit={handleSignup}>
        <TextField label="Full name" autoComplete="name" maxLength={100} value={form.fullName} onChange={(e) => update("fullName", e.target.value)} required />
        <PhoneField value={form.phone} onChange={(value) => update("phone", value)} hint="You will sign in with this number." />
        <TextField label="Email" type="email" autoComplete="email" maxLength={254} value={form.email} onChange={(e) => update("email", e.target.value)} required />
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
        {athleteField}
        {info.minAge !== null || info.maxAge !== null ? (
          <TextField
            label="Date of birth"
            type="date"
            hint={ageText(info)}
            value={form.dateOfBirth}
            onChange={(e) => update("dateOfBirth", e.target.value)}
            required
          />
        ) : null}
        {info.branches.length > 1 ? (
          <SelectField label="Your branch" value={form.branchId} onChange={(e) => update("branchId", e.target.value)} required>
            <option value="">Select a branch…</option>
            {info.branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name}
              </option>
            ))}
          </SelectField>
        ) : null}
        <label className="flex items-start gap-3 text-sm text-ink">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-[#D92731]"
            checked={wantsOffers}
            onChange={(e) => setWantsOffers(e.target.checked)}
          />
          Send me 9th Round offers and new competitions (optional)
        </label>
        {alert}
        <Button type="submit" isLoading={isBusy} className="w-full justify-center">
          Create account and join
        </Button>
        <SwitchMode label="Already have an account? Sign in" onClick={() => { setMode("signin"); setError(null); }} />
      </form>
    );
  }

  return (
    <div className="min-h-screen bg-bg px-4 py-8">
      <div className="mx-auto max-w-md space-y-6">
        <Image src="/brand/logo-wordmark-on-light.png" alt="9th Round" width={180} height={55} priority className="mx-auto h-auto w-[180px]" />
        <Card className="space-y-5 p-6">
          {info ? (
            <div>
              <h1 dir="auto" className="text-2xl font-bold text-ink">
                {info.title}
              </h1>
              <p className="mt-1 text-sm text-muted">
                {info.higherIsBetter ? "Most" : "Lowest"} {info.measurementUnit} wins · {formatDate(info.startsAt)} – {formatDate(info.endsAt)}
              </p>
              {info.isOpen ? <p className="text-sm text-muted">Join before {formatDate(info.registrationEndAt)}</p> : null}
              {info.description ? <p dir="auto" className="mt-3 text-sm text-ink-2">{info.description}</p> : null}
            </div>
          ) : null}
          {content}
        </Card>
      </div>
    </div>
  );
}

function ageText({ minAge, maxAge }: JoinChallengeInfo): string {
  if (minAge !== null && maxAge !== null) return `Open to ages ${minAge} to ${maxAge}.`;
  return minAge !== null ? `Open to ages ${minAge} and over.` : `Open to ages up to ${maxAge}.`;
}

function PhoneField({ value, onChange, hint }: { value: string; onChange: (value: string) => void; hint?: string }) {
  return (
    <TextField
      label="Mobile number"
      type="tel"
      autoComplete="tel"
      placeholder="01012345678"
      {...(hint ? { hint } : {})}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      required
    />
  );
}

function SwitchMode({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="block w-full text-center text-sm font-semibold text-brand underline">
      {label}
    </button>
  );
}

function Notice({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
        <p className="mt-1 text-sm text-muted">{text}</p>
      </div>
      {children}
    </div>
  );
}
