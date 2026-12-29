"use client";

import { useEffect, useState } from "react";
import { REFERRAL_SOURCES, SOCIAL_PLATFORMS, type MemberReferral, type ReferralSource } from "@9thround/reception";
import { getReceptionModule } from "../../lib/composition-root";
import { SelectField } from "../../components/ui/select-field";
import { TextField } from "../../components/ui/text-field";
import { Button } from "../../components/ui/button";

export interface ReferralDraft {
  source: ReferralSource | "";
  detail: string;
  referredBy: { id: string; name: string } | null;
}

export const EMPTY_REFERRAL: ReferralDraft = { source: "", detail: "", referredBy: null };

/** The draft as the API wants it; null while no source is picked. */
export function toMemberReferral(draft: ReferralDraft): MemberReferral | null {
  if (!draft.source) return null;
  return {
    source: draft.source,
    detail: draft.detail.trim() || null,
    referredByMemberId: draft.source === "friend" || draft.source === "guest_visit" ? (draft.referredBy?.id ?? null) : null,
  };
}

/** "How did you hear about us?" plus the follow-up question: the platform for social media, the member for a friend. */
export function ReferralFields({
  value,
  onChange,
  excludeMemberId,
  allowGuestVisit = false,
}: {
  value: ReferralDraft;
  onChange: (next: ReferralDraft) => void;
  excludeMemberId?: string;
  /** Guest visit is set by the system when a guest lead converts; staff can still pick it when correcting a member. */
  allowGuestVisit?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ id: string; name: string; code: string }[]>([]);
  const wantsMember = value.source === "friend" || value.source === "guest_visit";

  useEffect(() => {
    if (!wantsMember || query.trim().length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(() => {
      void (async () => {
        const result = await getReceptionModule().searchMembers.execute({ query });
        if (!result.isOk) return;
        setResults(
          result.value
            .filter((m) => m.memberId !== excludeMemberId)
            .slice(0, 6)
            .map((m) => ({ id: m.memberId, name: m.fullName, code: m.memberCode })),
        );
      })();
    }, 300);
    return () => clearTimeout(timer);
  }, [query, wantsMember, excludeMemberId]);

  const sources = REFERRAL_SOURCES.filter((s) => allowGuestVisit || s.value !== "guest_visit");

  return (
    <div className="grid gap-3 sm:grid-cols-2" data-testid="referral-fields">
      <SelectField
        label="How did you hear about us?"
        value={value.source}
        onChange={(e) => onChange({ source: e.target.value as ReferralSource | "", detail: "", referredBy: null })}
      >
        <option value="">Choose…</option>
        {sources.map((s) => (
          <option key={s.value} value={s.value}>
            {s.label}
          </option>
        ))}
      </SelectField>

      {value.source === "social_media" ? (
        <SelectField label="Which platform?" value={value.detail} onChange={(e) => onChange({ ...value, detail: e.target.value })}>
          <option value="">Choose…</option>
          {SOCIAL_PLATFORMS.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </SelectField>
      ) : null}

      {value.source === "other" || value.source === "website" ? (
        <TextField label="Details (optional)" maxLength={120} value={value.detail} onChange={(e) => onChange({ ...value, detail: e.target.value })} />
      ) : null}

      {wantsMember ? (
        value.referredBy ? (
          <div className="flex items-end justify-between gap-2 rounded-lg border border-line px-3 py-2">
            <div>
              <p className="text-xs text-muted">{value.source === "friend" ? "Which member?" : "Host member"}</p>
              <p className="text-sm font-medium text-ink">{value.referredBy.name}</p>
            </div>
            <Button type="button" size="sm" variant="ghost" onClick={() => onChange({ ...value, referredBy: null })}>
              Change
            </Button>
          </div>
        ) : (
          <div className="space-y-1">
            <TextField
              label={value.source === "friend" ? "Which member? (optional)" : "Host member (optional)"}
              placeholder="Name, phone or member ID"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {results.length > 0 ? (
              <ul className="rounded-lg border border-line bg-surface text-sm">
                {results.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      className="flex w-full justify-between px-3 py-2 text-left hover:bg-subtle"
                      onClick={() => {
                        onChange({ ...value, referredBy: { id: r.id, name: r.name } });
                        setQuery("");
                      }}
                    >
                      <span className="text-ink">{r.name}</span>
                      <span className="text-muted">{r.code}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )
      ) : null}
    </div>
  );
}
