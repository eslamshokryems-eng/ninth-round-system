"use client";

import { useCallback, useEffect, useState } from "react";
import {
  egMobileProgress,
  transferPaymentProblem,
  type MembershipHistoryEntry,
  type TransferPreview,
  type TransferReceiver,
  type TransferRequest,
} from "@9thround/reception";
import type { SalePayment, SalePaymentMethod } from "@9thround/shared-kernel";
import { getReceptionModule } from "../../lib/composition-root";
import { translateErrorCode } from "../../lib/translate-error";
import { formatDate } from "../../lib/dates";
import { Button } from "../../components/ui/button";
import { Card } from "../../components/ui/card";
import { SelectField } from "../../components/ui/select-field";
import { TextAreaField, TextField } from "../../components/ui/text-field";
import { SALE_PAYMENT_METHODS } from "../sale-form/sale-form";

const MANAGERS = new Set(["branch_manager", "super_admin"]);
const CAN_REQUEST = new Set(["reception", "sales_employee", "branch_manager", "super_admin"]);

interface PaymentRow {
  method: SalePaymentMethod | "";
  amountText: string;
  reference: string;
}

function toPayments(rows: PaymentRow[], fee: number): SalePayment[] {
  if (fee <= 0) return [];
  const only = rows.length === 1;
  return rows
    .filter((r) => r.method !== "")
    .map((r) => ({
      method: r.method as SalePaymentMethod,
      amount: only && r.amountText.trim() === "" ? fee : Number(r.amountText || "0"),
      reference: r.reference.trim() || null,
    }));
}

function PaymentRows({ rows, onChange, fee }: { rows: PaymentRow[]; onChange: (rows: PaymentRow[]) => void; fee: number }) {
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
          <SelectField label={`Method ${i + 1}`} value={r.method} onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, method: e.target.value as SalePaymentMethod } : x)))}>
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
            placeholder={rows.length === 1 ? String(fee) : ""}
            value={r.amountText}
            onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, amountText: e.target.value } : x)))}
          />
          <TextField label="Reference (optional)" value={r.reference} onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, reference: e.target.value } : x)))} />
          <div className="self-end">
            {rows.length > 1 ? (
              <Button type="button" size="sm" variant="ghost" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                Remove
              </Button>
            ) : null}
          </div>
        </div>
      ))}
      {rows.length < 4 ? (
        <Button type="button" size="sm" variant="secondary" onClick={() => onChange([...rows, { method: "", amountText: "", reference: "" }])}>
          + Add payment method
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Transfer a membership (20261229000007): preview (days left, receiver, new end date, fee), then a branch manager or
 * super admin transfers at once; reception and sales send a request that a manager approves or rejects here.
 */
export function TransferPanel({
  memberId,
  membership,
  role,
  onDone,
}: {
  memberId: string;
  membership: MembershipHistoryEntry;
  role: string;
  onDone: (notice: string) => void;
}) {
  const isManager = MANAGERS.has(role);
  const [isOpen, setIsOpen] = useState(false);
  const [includeBonus, setIncludeBonus] = useState(false);
  const [preview, setPreview] = useState<TransferPreview | null>(null);
  const [mode, setMode] = useState<"existing" | "new">("existing");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ id: string; name: string; code: string }[]>([]);
  const [receiver, setReceiver] = useState<{ id: string; name: string } | null>(null);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newGender, setNewGender] = useState<"male" | "female" | "unspecified">("unspecified");
  const [feeText, setFeeText] = useState("");
  const [payments, setPayments] = useState<PaymentRow[]>([{ method: "", amountText: "", reference: "" }]);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<TransferRequest[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const loadPending = useCallback(async () => {
    const r = await getReceptionModule().membershipTransfers.pendingFor(membership.membershipId);
    if (r.isOk) setPending(r.value);
  }, [membership.membershipId]);

  useEffect(() => {
    void loadPending();
  }, [loadPending]);

  useEffect(() => {
    if (!isOpen && pending.length === 0) return;
    void getReceptionModule()
      .membershipTransfers.preview(membership.membershipId, includeBonus)
      .then((r) => {
        if (r.isOk) {
          setPreview(r.value);
          setFeeText((t) => (t === "" ? String(r.value.fee) : t));
        } else setError(translateErrorCode(r.error.code));
      });
  }, [isOpen, includeBonus, membership.membershipId, pending.length]);

  useEffect(() => {
    if (mode !== "existing" || query.trim().length < 2) {
      setResults([]);
      return;
    }
    const t = setTimeout(() => {
      void getReceptionModule()
        .searchMembers.execute({ query })
        .then((r) => {
          if (r.isOk) setResults(r.value.filter((m) => m.memberId !== memberId).slice(0, 6).map((m) => ({ id: m.memberId, name: m.fullName, code: m.memberCode })));
        });
    }, 300);
    return () => clearTimeout(t);
  }, [query, mode, memberId]);

  if (!CAN_REQUEST.has(role) || membership.status !== "active") return null;

  const fee = Number(feeText || "0");
  const paymentList = toPayments(payments, fee);
  const paymentProblem = isManager ? transferPaymentProblem(fee, paymentList) : null;
  const receiverArg: TransferReceiver | null =
    mode === "existing"
      ? receiver
        ? { memberId: receiver.id, newMember: null }
        : null
      : newName.trim() && egMobileProgress(newPhone).isValid
        ? { memberId: null, newMember: { fullName: newName, phone: newPhone, gender: newGender } }
        : null;
  const canSubmit = !!preview && !preview.problem && !!receiverArg && reason.trim().length >= 3 && !paymentProblem;

  async function submit() {
    if (!receiverArg || !preview) return;
    setIsSaving(true);
    setError(null);
    const transfers = getReceptionModule().membershipTransfers;
    if (isManager) {
      const r = await transfers.transfer({ membershipId: membership.membershipId, receiver: receiverArg, includeBonus, fee, payments: paymentList, reason });
      setIsSaving(false);
      if (r.isErr) return setError(translateErrorCode(r.error.code));
      setIsOpen(false);
      onDone(`Transferred: ${r.value.transferDays} days to the receiver, until ${formatDate(r.value.endDate)}. Receipt ${r.value.receiptNumber}.`);
    } else {
      const r = await transfers.request({ membershipId: membership.membershipId, receiver: receiverArg, includeBonus, reason });
      setIsSaving(false);
      if (r.isErr) return setError(translateErrorCode(r.error.code));
      setIsOpen(false);
      void loadPending();
      onDone("Transfer request sent. A branch manager has to approve it.");
    }
  }

  async function approve(req: TransferRequest) {
    setIsSaving(true);
    setError(null);
    const r = await getReceptionModule().membershipTransfers.approve(req.id, fee, paymentList);
    setIsSaving(false);
    if (r.isErr) return setError(translateErrorCode(r.error.code));
    onDone(`Transfer approved: ${r.value.transferDays} days until ${formatDate(r.value.endDate)}. Receipt ${r.value.receiptNumber}.`);
  }

  async function reject(req: TransferRequest) {
    setIsSaving(true);
    const r = await getReceptionModule().membershipTransfers.reject(req.id, null);
    setIsSaving(false);
    if (r.isErr) return setError(translateErrorCode(r.error.code));
    void loadPending();
    onDone("Transfer request rejected.");
  }

  const summary = preview ? (
    <div className="grid gap-3 rounded-lg bg-subtle p-3 text-sm sm:grid-cols-4" data-testid="transfer-preview">
      <div>
        <p className="text-xs text-muted">Days left</p>
        <p className="font-semibold text-ink">
          {preview.transferDays}
          {preview.bonusDaysLeft > 0 && !includeBonus ? <span className="ml-1 text-xs font-normal text-muted">(+{preview.bonusDaysLeft} bonus not included)</span> : null}
        </p>
      </div>
      <div>
        <p className="text-xs text-muted">Receiver from → until</p>
        <p className="font-semibold text-ink">
          {formatDate(preview.newStartDate)} → {formatDate(preview.newEndDate)}
        </p>
      </div>
      <div>
        <p className="text-xs text-muted">Fee</p>
        <p className="font-semibold text-ink">{(isManager ? fee : preview.fee).toLocaleString()} EGP</p>
      </div>
      <div>
        <p className="text-xs text-muted">Not carried</p>
        <p className="text-ink">Freeze days, guest passes</p>
      </div>
    </div>
  ) : null;

  if (pending.length > 0) {
    const req = pending[0];
    return (
      <Card className="space-y-3 border-warning/40" data-testid="transfer-request">
        <h2 className="text-sm font-semibold text-ink">Transfer request waiting for approval</h2>
        <p className="text-sm text-muted">
          To {req?.newMemberName ? `${req.newMemberName} (new member)` : "another member"} · {req?.reason}
        </p>
        {summary}
        {isManager && req ? (
          <>
            <TextField label="Fee (EGP)" type="number" min={0} value={feeText} onChange={(e) => setFeeText(e.target.value)} />
            {fee > 0 ? <PaymentRows rows={payments} onChange={setPayments} fee={fee} /> : null}
            {paymentProblem ? <p className="text-xs text-muted">{paymentProblem}</p> : null}
            <div className="flex gap-2">
              <Button isLoading={isSaving} disabled={!!paymentProblem || !!preview?.problem} onClick={() => void approve(req)}>
                Approve and transfer
              </Button>
              <Button variant="secondary" disabled={isSaving} onClick={() => void reject(req)}>
                Reject
              </Button>
            </div>
          </>
        ) : (
          <p className="text-xs text-muted">A branch manager or super admin approves it on this page.</p>
        )}
        {preview?.problem ? <p className="text-sm text-danger">{translateErrorCode(preview.problem.split(":")[0] ?? "")}</p> : null}
        {error ? <p className="text-sm text-danger">{error}</p> : null}
      </Card>
    );
  }

  if (!isOpen) {
    return (
      <div>
        <Button variant="secondary" onClick={() => setIsOpen(true)} data-testid="transfer-open">
          {isManager ? "Transfer membership" : "Request a transfer"}
        </Button>
      </div>
    );
  }

  return (
    <Card className="space-y-4" data-testid="transfer-panel">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-ink">{isManager ? "Transfer membership" : "Request a transfer"}</h2>
        <Button size="sm" variant="ghost" onClick={() => setIsOpen(false)}>
          Cancel
        </Button>
      </div>
      {summary}
      {preview && preview.bonusDaysLeft > 0 ? (
        <label className="flex items-center gap-2 text-sm text-ink">
          <input type="checkbox" className="h-4 w-4 accent-gold" checked={includeBonus} onChange={(e) => setIncludeBonus(e.target.checked)} />
          Include the {preview.bonusDaysLeft} free bonus days
        </label>
      ) : null}
      {preview?.problem ? <p className="text-sm text-danger">{translateErrorCode(preview.problem.split(":")[0] ?? "")}</p> : null}

      <div className="flex gap-2 text-sm">
        <Button size="sm" variant={mode === "existing" ? "primary" : "secondary"} onClick={() => setMode("existing")}>
          Existing member
        </Button>
        <Button size="sm" variant={mode === "new" ? "primary" : "secondary"} onClick={() => setMode("new")}>
          New member
        </Button>
      </div>
      {mode === "existing" ? (
        receiver ? (
          <div className="flex items-center justify-between rounded-lg border border-line px-3 py-2">
            <span className="text-sm font-medium text-ink">{receiver.name}</span>
            <Button size="sm" variant="ghost" onClick={() => setReceiver(null)}>
              Change
            </Button>
          </div>
        ) : (
          <div className="space-y-1">
            <TextField label="Receiver" placeholder="Name, phone or member ID" value={query} onChange={(e) => setQuery(e.target.value)} />
            {results.length ? (
              <ul className="rounded-lg border border-line text-sm">
                {results.map((r) => (
                  <li key={r.id}>
                    <button type="button" className="flex w-full justify-between px-3 py-2 text-left hover:bg-subtle" onClick={() => setReceiver({ id: r.id, name: r.name })}>
                      <span className="text-ink">{r.name}</span>
                      <span className="text-muted">{r.code}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        )
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          <TextField label="Full name" value={newName} onChange={(e) => setNewName(e.target.value)} />
          <TextField
            label="Mobile number"
            inputMode="tel"
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value)}
            {...(newPhone.trim() && !egMobileProgress(newPhone).isValid ? { error: `${egMobileProgress(newPhone).typed}/11 digits` } : {})}
          />
          <SelectField label="Gender" value={newGender} onChange={(e) => setNewGender(e.target.value as typeof newGender)}>
            <option value="unspecified">Unspecified</option>
            <option value="female">Female</option>
            <option value="male">Male</option>
          </SelectField>
        </div>
      )}

      {isManager ? (
        <>
          <TextField label="Fee (EGP)" type="number" min={0} value={feeText} onChange={(e) => setFeeText(e.target.value)} />
          {fee > 0 ? <PaymentRows rows={payments} onChange={setPayments} fee={fee} /> : null}
          {paymentProblem ? <p className="text-xs text-muted">{paymentProblem}</p> : null}
        </>
      ) : null}
      <TextAreaField label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <Button isLoading={isSaving} disabled={!canSubmit} onClick={() => void submit()}>
        {isManager ? `Transfer ${preview?.transferDays ?? ""} days` : "Send request"}
      </Button>
    </Card>
  );
}
