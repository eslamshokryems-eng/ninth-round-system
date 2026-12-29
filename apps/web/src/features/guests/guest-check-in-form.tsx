"use client";

import { useState, type FormEvent } from "react";
import { GUEST_VISIT_TYPES, egMobileProgress, type GuestVisitType, type MemberSearchResult } from "@9thround/reception";
import { getReceptionModule } from "../../lib/composition-root";
import { translateErrorCode } from "../../lib/translate-error";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { TextField } from "../../components/ui/text-field";
import { OptionCard } from "../../components/ui/option-card";

export interface GuestCheckInFormProps {
  branchId: string | null;
  onCheckedIn?: () => void;
}

/** Scan page "Guest" tab: pick the host (or free trial / day pass), guest name and phone, one button. */
export function GuestCheckInForm({ branchId, onCheckedIn }: GuestCheckInFormProps) {
  const [visitType, setVisitType] = useState<GuestVisitType>("member_invite");
  const [hostQuery, setHostQuery] = useState("");
  const [hostResults, setHostResults] = useState<MemberSearchResult[]>([]);
  const [host, setHost] = useState<MemberSearchResult | null>(null);
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const phone = egMobileProgress(guestPhone);
  const showPhoneError = guestPhone.trim().length > 0 && phone.typed >= 11 && !phone.isValid;

  async function searchHost(value: string) {
    setHostQuery(value);
    setHost(null);
    if (value.trim().length < 2) {
      setHostResults([]);
      return;
    }
    const result = await getReceptionModule().searchMembers.execute({ query: value });
    if (result.isOk) setHostResults(result.value.slice(0, 6));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!branchId || busy) return;
    setBusy(true);
    setError(null);
    setSuccess(null);
    const result = await getReceptionModule().guestVisits.checkIn({
      branchId,
      visitType,
      guestName,
      guestPhone,
      hostMemberId: host?.memberId ?? null,
      notes: notes || null,
    });
    setBusy(false);
    if (result.isErr) {
      setError(result.error.code === "GUEST_INVALID" ? result.error.message : translateErrorCode(result.error.code));
      return;
    }
    const v = result.value;
    const parts = [`Checked in guest: ${guestName.trim()}.`];
    if (v.hostName && v.passesLeft !== null) parts.push(`Passes left for ${v.hostName}: ${v.passesLeft}.`);
    parts.push(v.assignedToName ? `Follow-up today: ${v.assignedToName}.` : "No salesperson in this branch: the lead is unassigned.");
    setSuccess(parts.join(" "));
    setGuestName("");
    setGuestPhone("");
    setNotes("");
    onCheckedIn?.();
  }

  const canSubmit =
    !!branchId && guestName.trim().length >= 2 && phone.isValid && (visitType !== "member_invite" || host !== null);

  return (
    <form className="space-y-4" onSubmit={(e) => void handleSubmit(e)} data-testid="guest-check-in">
      <div className="grid grid-cols-3 gap-2">
        {GUEST_VISIT_TYPES.map((option) => (
          <OptionCard key={option.value} label={option.label} isSelected={visitType === option.value} onClick={() => setVisitType(option.value)} />
        ))}
      </div>

      {visitType === "member_invite" ? (
        <div className="space-y-2">
          {host ? (
            <Card className="flex items-center justify-between !p-3">
              <div>
                <p className="text-sm font-medium text-ink">{host.fullName}</p>
                <p className="text-xs text-muted">{host.memberCode} · {host.phone}</p>
              </div>
              <Button type="button" size="sm" variant="ghost" onClick={() => setHost(null)}>
                Change
              </Button>
            </Card>
          ) : (
            <>
              <TextField
                label="Invited by (member)"
                placeholder="Name, phone or member ID"
                value={hostQuery}
                onChange={(e) => void searchHost(e.target.value)}
              />
              {hostResults.length > 0 ? (
                <ul className="divide-y divide-line rounded-card border border-line">
                  {hostResults.map((m) => (
                    <li key={m.memberId}>
                      <button
                        type="button"
                        className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-surface-subtle"
                        onClick={() => {
                          setHost(m);
                          setHostResults([]);
                        }}
                      >
                        <span className="font-medium text-ink">{m.fullName}</span>
                        <span className="text-xs text-muted">{m.memberCode}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      <TextField label="Guest name" value={guestName} onChange={(e) => setGuestName(e.target.value)} />
      <TextField
        label="Guest mobile"
        inputMode="tel"
        placeholder="01xxxxxxxxx"
        value={guestPhone}
        onChange={(e) => setGuestPhone(e.target.value)}
        hint={`${phone.typed}/11${phone.isValid ? " ✓" : ""}`}
        {...(showPhoneError ? { error: "Not a valid Egyptian mobile number." } : {})}
      />
      <TextField label="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />

      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {success ? (
        <p className="text-sm font-medium text-gold" data-testid="guest-success">
          {success}
        </p>
      ) : null}

      <Button type="submit" isLoading={busy} disabled={!canSubmit} className="w-full">
        Check in guest
      </Button>
    </form>
  );
}
