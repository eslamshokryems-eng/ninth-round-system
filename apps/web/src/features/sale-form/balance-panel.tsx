"use client";

import { useCallback, useEffect, useState } from "react";
import type { MembershipBalance } from "@9thround/reception";
import type { SalePaymentMethod } from "@9thround/shared-kernel";
import { getReceptionModule } from "../../lib/composition-root";
import { translateErrorCode } from "../../lib/translate-error";
import { formatDate } from "../../lib/dates";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { TextField } from "../../components/ui/text-field";
import { SelectField } from "../../components/ui/select-field";
import { SALE_PAYMENT_METHODS } from "./sale-form";

const money = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP`;

/** "Balance due EGP X" on a member's page, with Collect: records the rest of the money as a new payment (collect_membership_balance). */
export function BalancePanel({ memberId, canCollect, onChanged }: { memberId: string; canCollect: boolean; onChanged?: () => void }) {
  const [balances, setBalances] = useState<MembershipBalance[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [method, setMethod] = useState<SalePaymentMethod | "">("");
  const [amountText, setAmountText] = useState("");
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    const result = await getReceptionModule().membershipBalances.listDue(memberId);
    if (result.isOk) setBalances(result.value);
  }, [memberId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (balances.length === 0 && !notice) return null;

  async function collect(balance: MembershipBalance) {
    const amount = amountText.trim() === "" ? balance.balance : Number(amountText);
    if (!method || !Number.isFinite(amount) || amount <= 0) return;
    setIsSaving(true);
    setError(null);
    const result = await getReceptionModule().membershipBalances.collect({
      membershipId: balance.membershipId,
      payments: [{ method, amount, reference: reference.trim() || null }],
    });
    setIsSaving(false);
    if (result.isErr) {
      setError(translateErrorCode(result.error.code));
      return;
    }
    setNotice(result.value.balance > 0 ? `Collected. ${money(result.value.balance)} still due.` : "Collected. Fully paid now.");
    setOpenId(null);
    setMethod("");
    setAmountText("");
    setReference("");
    void load();
    onChanged?.();
  }

  return (
    <Card className="space-y-3 border-warning/40" data-testid="balance-panel">
      {notice ? <p className="text-sm text-success">{notice}</p> : null}
      {balances.map((b) => (
        <div key={b.membershipId} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-warning">Balance due {money(b.balance)}</p>
              <p className="text-xs text-muted">
                Receipt {b.receiptNumber} · paid {money(b.paid)} of {money(b.finalPrice)} · {formatDate(b.startDate)} → {formatDate(b.endDate)}
              </p>
            </div>
            {canCollect && openId !== b.membershipId ? (
              <Button size="sm" onClick={() => setOpenId(b.membershipId)}>
                Collect
              </Button>
            ) : null}
          </div>
          {openId === b.membershipId ? (
            <div className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
              <SelectField label="Method" value={method} onChange={(e) => setMethod(e.target.value as SalePaymentMethod)}>
                <option value="">Choose…</option>
                {SALE_PAYMENT_METHODS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </SelectField>
              <TextField
                label="Amount (EGP)"
                type="number"
                min={0}
                placeholder={String(b.balance)}
                value={amountText}
                onChange={(e) => setAmountText(e.target.value)}
              />
              <TextField label="Reference (optional)" value={reference} onChange={(e) => setReference(e.target.value)} />
              <div className="flex items-end gap-2">
                <Button size="sm" isLoading={isSaving} disabled={!method} onClick={() => void collect(b)}>
                  Save
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setOpenId(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : null}
        </div>
      ))}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
    </Card>
  );
}
