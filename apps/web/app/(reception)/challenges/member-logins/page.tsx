"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { MEMBER_PASSWORD_MIN_LENGTH } from "@9thround/identity";
import { useAuthStore } from "../../../../src/features/auth/store";
import { translateErrorCode } from "../../../../src/lib/translate-error";
import { authorizedFetch, type ApiErrorBody } from "../../../../src/lib/authorized-fetch";
import { Card } from "../../../../src/components/ui/card";
import { Button } from "../../../../src/components/ui/button";
import { TextField } from "../../../../src/components/ui/text-field";
import { PageHeader } from "../../../../src/components/ui/page-header";

/**
 * Member logins for Competitions (Challenges pilot). Branch Manager and
 * Super Admin only.
 *
 * Creates a login for a member: name, mobile number and a password the
 * manager types and hands to the member. The member signs in on /login with
 * the mobile number and that password and lands on /my-challenges.
 *
 * This guard only decides what to RENDER: both routes it calls refuse any
 * caller who is not branch_manager/super_admin (verify-staff-admin.ts).
 */
export default function MemberLoginsPage() {
  const role = useAuthStore((state) => state.role);
  const status = useAuthStore((state) => state.status);
  const mayManage = role === "branch_manager" || role === "super_admin";

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [created, setCreated] = useState<{ name: string; phone: string } | null>(null);

  const [resetPhone, setResetPhone] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [isResetting, setIsResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetDone, setResetDone] = useState<string | null>(null);

  if (status === "hydrating") return null;

  if (!mayManage) {
    return (
      <div className="space-y-6">
        <PageHeader title="Member logins" subtitle="Competitions" />
        <Card className="p-4 text-sm text-muted">Only a Branch Manager or Super Admin can manage member logins.</Card>
      </div>
    );
  }

  async function handleCreate(event: FormEvent) {
    event.preventDefault();
    setCreateError(null);
    setCreated(null);
    setIsCreating(true);
    const response = await authorizedFetch("/api/staff/create-member-login", { fullName, phone, password });
    setIsCreating(false);
    if (!response) {
      setCreateError(translateErrorCode("UNAUTHORIZED"));
      return;
    }
    const body = (await response.json()) as { profileId?: string; phone?: string } & ApiErrorBody;
    if (response.ok && body.phone) {
      setCreated({ name: fullName.trim(), phone: body.phone });
      setFullName("");
      setPhone("");
      setPassword("");
    } else {
      setCreateError(body.error ? translateErrorCode(body.error.code) : translateErrorCode("ACCOUNT_CREATE_FAILED"));
    }
  }

  async function handleReset(event: FormEvent) {
    event.preventDefault();
    setResetError(null);
    setResetDone(null);
    setIsResetting(true);
    const response = await authorizedFetch("/api/staff/reset-member-password", { phone: resetPhone, password: resetPassword });
    setIsResetting(false);
    if (!response) {
      setResetError(translateErrorCode("UNAUTHORIZED"));
      return;
    }
    const body = (await response.json()) as { ok?: boolean } & ApiErrorBody;
    if (response.ok && body.ok) {
      setResetDone(`New password set for ${resetPhone.trim()}.`);
      setResetPhone("");
      setResetPassword("");
    } else {
      setResetError(body.error ? translateErrorCode(body.error.code) : translateErrorCode("ACCOUNT_CREATE_FAILED"));
    }
  }

  return (
    <div className="space-y-8">
      <PageHeader
        title="Member logins"
        subtitle="Give a member a login for Competitions"
        action={
          <Link href="/challenges" className="text-sm text-gold underline">
            Back to Competitions
          </Link>
        }
      />

      <div className="space-y-4">
        <p className="text-sm text-muted">
          The member signs in on the same login page with their mobile number and the password you set here, and
          goes straight to their Competitions page. They see only their own results and the public leaderboard.
        </p>
        <Card>
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={(event) => void handleCreate(event)}>
            <TextField label="Full name" value={fullName} onChange={(event) => setFullName(event.target.value)} required />
            <TextField
              label="Mobile number"
              type="tel"
              inputMode="tel"
              placeholder="01012345678"
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              required
            />
            <TextField
              label="Password to give the member"
              type="text"
              autoComplete="off"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              minLength={MEMBER_PASSWORD_MIN_LENGTH}
              required
            />
            {createError ? <p className="sm:col-span-2 text-sm text-danger">{createError}</p> : null}
            {created ? (
              <p className="sm:col-span-2 text-sm text-success" role="status">
                Login created for {created.name}. They sign in with <span className="font-semibold">{created.phone}</span> and
                the password you set.
              </p>
            ) : null}
            <div className="sm:col-span-2">
              <Button type="submit" isLoading={isCreating}>
                Create member login
              </Button>
            </div>
          </form>
        </Card>
      </div>

      <div className="space-y-4">
        <h2 className="text-lg font-semibold text-ink">Reset a member password</h2>
        <Card>
          <form className="grid gap-4 sm:grid-cols-2" onSubmit={(event) => void handleReset(event)}>
            <TextField
              label="Mobile number"
              type="tel"
              inputMode="tel"
              placeholder="01012345678"
              value={resetPhone}
              onChange={(event) => setResetPhone(event.target.value)}
              required
            />
            <TextField
              label="New password"
              type="text"
              autoComplete="off"
              value={resetPassword}
              onChange={(event) => setResetPassword(event.target.value)}
              minLength={MEMBER_PASSWORD_MIN_LENGTH}
              required
            />
            {resetError ? <p className="sm:col-span-2 text-sm text-danger">{resetError}</p> : null}
            {resetDone ? (
              <p className="sm:col-span-2 text-sm text-success" role="status">
                {resetDone}
              </p>
            ) : null}
            <div className="sm:col-span-2">
              <Button type="submit" isLoading={isResetting}>
                Reset password
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
