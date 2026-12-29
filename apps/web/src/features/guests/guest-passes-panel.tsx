"use client";

import { useCallback, useEffect, useState } from "react";
import { GUEST_VISIT_TYPES, localEgMobile, type GuestVisit, type MembershipHistoryEntry } from "@9thround/reception";
import { getReceptionModule } from "../../lib/composition-root";
import { translateErrorCode } from "../../lib/translate-error";
import { formatDate } from "../../lib/dates";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { TextField } from "../../components/ui/text-field";
import { StatusBadge } from "../../components/ui/status-badge";

const CAN_EDIT_PASSES = new Set(["branch_manager", "super_admin"]);

export interface GuestPassesPanelProps {
  memberId: string;
  membership: MembershipHistoryEntry | null;
  role: string | null;
  onChanged: (notice: string) => void;
}

/** Member page: "Guest passes: used X of Y" and the guests this member brought. */
export function GuestPassesPanel({ memberId, membership, role, onChanged }: GuestPassesPanelProps) {
  const [visits, setVisits] = useState<GuestVisit[]>([]);
  const [isEditing, setIsEditing] = useState(false);
  const [totalText, setTotalText] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const result = await getReceptionModule().guestVisits.listForHost(memberId);
    if (result.isOk) setVisits(result.value);
  }, [memberId]);

  useEffect(() => {
    void load();
  }, [load]);

  const total = membership?.guestPassesTotal ?? 0;
  const used = membership?.guestPassesUsed ?? 0;
  if (!membership && visits.length === 0) return null;

  async function save() {
    if (!membership) return;
    setBusy(true);
    setError(null);
    const result = await getReceptionModule().guestVisits.setMembershipPasses(membership.membershipId, Number(totalText), reason || null);
    setBusy(false);
    if (result.isErr) {
      setError(result.error.code === "GUEST_INVALID" ? result.error.message : translateErrorCode(result.error.code));
      return;
    }
    setIsEditing(false);
    onChanged(`Guest passes set to ${Number(totalText)}.`);
  }

  return (
    <Card className="space-y-3" data-testid="guest-passes-panel">
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-sm font-semibold text-ink">Guest passes</h2>
        {membership ? (
          <span className="text-sm text-muted" data-testid="guest-passes-balance">
            used {used} of {total}
          </span>
        ) : null}
        {membership && role && CAN_EDIT_PASSES.has(role) ? (
          <Button
            size="sm"
            variant="ghost"
            className="ml-auto"
            onClick={() => {
              setTotalText(String(total));
              setReason("");
              setIsEditing((v) => !v);
            }}
          >
            Edit passes
          </Button>
        ) : null}
      </div>
      {isEditing ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <TextField label="Total passes" type="number" min={used} max={100} value={totalText} onChange={(e) => setTotalText(e.target.value)} />
          <TextField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="self-end">
            <Button onClick={() => void save()} isLoading={busy}>
              Save
            </Button>
          </div>
        </div>
      ) : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      {visits.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="ui-table w-full text-left text-sm">
            <thead className="text-xs uppercase text-muted">
              <tr>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Guest</th>
                <th className="px-3 py-2">Phone</th>
                <th className="px-3 py-2">Type</th>
                <th className="px-3 py-2">Result</th>
              </tr>
            </thead>
            <tbody>
              {visits.map((v) => (
                <tr key={v.visitId} className="border-t border-line">
                  <td className="px-3 py-2">{formatDate(v.visitDay)}</td>
                  <td className="px-3 py-2">{v.guestName}</td>
                  <td className="px-3 py-2 text-muted">{localEgMobile(v.guestPhone)}</td>
                  <td className="px-3 py-2 text-muted">{GUEST_VISIT_TYPES.find((t) => t.value === v.visitType)?.label ?? v.visitType}</td>
                  <td className="px-3 py-2">
                    {v.convertedMemberId ? <StatusBadge label="Joined" tone="success" /> : <StatusBadge label="Lead" tone="neutral" />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-xs text-muted">No guests yet.</p>
      )}
    </Card>
  );
}
