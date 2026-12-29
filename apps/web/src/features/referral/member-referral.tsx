"use client";

import { useState } from "react";
import { referralLine, referralProblem, type MemberDetail, type ReferralSource } from "@9thround/reception";
import { getReceptionModule } from "../../lib/composition-root";
import { translateErrorCode } from "../../lib/translate-error";
import { Button } from "../../components/ui/button";
import { ReferralFields, toMemberReferral, type ReferralDraft } from "./referral-fields";

/** The member page's "Source" line, with Edit for staff of the branch (set_member_referral_source; coaches only read). */
export function MemberReferralLine({ detail, canEdit, onSaved }: { detail: MemberDetail; canEdit: boolean; onSaved: () => void }) {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<ReferralDraft>({ source: "", detail: "", referredBy: null });
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  function startEdit() {
    setDraft({
      source: (detail.referralSource as ReferralSource | null) ?? "",
      detail: detail.referralDetail ?? "",
      referredBy: detail.referredByMemberId ? { id: detail.referredByMemberId, name: detail.referredByName ?? "Member" } : null,
    });
    setError(null);
    setIsEditing(true);
  }

  async function save() {
    const referral = toMemberReferral(draft);
    if (!referral || referralProblem(referral)) return;
    setIsSaving(true);
    const result = await getReceptionModule().referralSources.setForMember(detail.memberId, referral);
    setIsSaving(false);
    if (result.isErr) {
      setError(translateErrorCode(result.error.code));
      return;
    }
    setIsEditing(false);
    onSaved();
  }

  if (isEditing) {
    const problem = referralProblem(toMemberReferral(draft));
    return (
      <div className="space-y-3 rounded-lg border border-line p-3" data-testid="referral-edit">
        <ReferralFields value={draft} onChange={setDraft} excludeMemberId={detail.memberId} allowGuestVisit />
        {error ? <p className="text-sm text-danger">{error}</p> : null}
        <div className="flex gap-2">
          <Button size="sm" isLoading={isSaving} disabled={problem !== null} onClick={() => void save()}>
            Save source
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setIsEditing(false)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <span className="inline-flex items-center gap-2 text-sm text-muted" data-testid="referral-line">
      Source: <span className={detail.referralSource ? "text-ink" : "text-muted"}>{referralLine(detail.referralSource, detail.referralDetail, detail.referredByName)}</span>
      {canEdit ? (
        <button type="button" className="text-xs font-medium text-brand hover:text-brand-hover" onClick={startEdit}>
          {detail.referralSource ? "Edit" : "Add"}
        </button>
      ) : null}
    </span>
  );
}
