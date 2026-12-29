"use client";

import { useEffect, useState } from "react";
import { useAuthStore } from "../auth/store";
import { getReceptionModule } from "../../lib/composition-root";
import { translateErrorCode } from "../../lib/translate-error";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { TextField } from "../../components/ui/text-field";

/** Branch transfer rules (set_membership_transfer_settings): allowed, minimum days left, standard fee. Managers only. */
export function TransferSettingsCard() {
  const role = useAuthStore((state) => state.role);
  const branchId = useAuthStore((state) => state.branchId);
  const [allowed, setAllowed] = useState(true);
  const [minDaysText, setMinDaysText] = useState("14");
  const [feeText, setFeeText] = useState("0");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const canEdit = role === "branch_manager" || role === "super_admin";

  useEffect(() => {
    if (!branchId || !canEdit) return;
    void getReceptionModule()
      .membershipTransfers.settings(branchId)
      .then((r) => {
        if (!r.isOk) return;
        setAllowed(r.value.allowed);
        setMinDaysText(String(r.value.minDaysLeft));
        setFeeText(String(r.value.fee));
      });
  }, [branchId, canEdit]);

  if (!canEdit || !branchId) return null;

  async function save() {
    if (!branchId) return;
    setError(null);
    setNotice(null);
    const minDays = Number(minDaysText);
    const fee = Number(feeText);
    if (!Number.isInteger(minDays) || minDays < 0 || minDays > 365 || !Number.isFinite(fee) || fee < 0) {
      setError("Minimum days must be 0 to 365 and the fee 0 or more.");
      return;
    }
    const r = await getReceptionModule().membershipTransfers.saveSettings(branchId, { allowed, minDaysLeft: minDays, fee });
    if (r.isErr) setError(translateErrorCode(r.error.code));
    else setNotice("Transfer settings saved.");
  }

  return (
    <Card className="space-y-3" data-testid="transfer-settings">
      <h2 className="text-sm font-semibold text-ink">Membership transfers (this branch)</h2>
      <label className="flex items-center gap-2 text-sm text-ink">
        <input type="checkbox" className="h-4 w-4 accent-gold" checked={allowed} onChange={(e) => setAllowed(e.target.checked)} />
        Allow transfers
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Minimum days left" type="number" min={0} max={365} value={minDaysText} onChange={(e) => setMinDaysText(e.target.value)} />
        <TextField label="Standard fee (EGP)" type="number" min={0} value={feeText} onChange={(e) => setFeeText(e.target.value)} />
      </div>
      <Button size="sm" onClick={() => void save()}>
        Save
      </Button>
      {notice ? <p className="text-sm text-success">{notice}</p> : null}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </Card>
  );
}
