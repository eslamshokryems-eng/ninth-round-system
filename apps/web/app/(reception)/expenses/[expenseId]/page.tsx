"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ATTACHMENT_TYPES, EXPENSE_PAYMENT_METHODS, PAID_FROM_LABEL, type ExpenseRecord } from "@9thround/reception";
import { getReceptionModule } from "../../../../src/lib/composition-root";
import { translateErrorCode } from "../../../../src/lib/translate-error";
import { formatDate, formatDateTime } from "../../../../src/lib/dates";
import { Button } from "../../../../src/components/ui/button";
import { Card } from "../../../../src/components/ui/card";
import { PageHeader } from "../../../../src/components/ui/page-header";
import { StatusBadge } from "../../../../src/components/ui/status-badge";
import { TextAreaField } from "../../../../src/components/ui/text-field";
import { EmptyState } from "../../../../src/components/ui/empty-state";
import { SkeletonCardRow } from "../../../../src/components/ui/loading-skeleton";
import { ExpenseForm, type ExpenseFormValues } from "../../../../src/features/expenses/expense-form";
import { NoAccess, STATUS_META, egp, useExpenseAccess } from "../../../../src/features/expenses/shared";

const METHOD_LABEL = Object.fromEntries(EXPENSE_PAYMENT_METHODS.map((m) => [m.value, m.label])) as Record<string, string>;
const when = (iso: string | null) => (iso ? formatDateTime(new Date(iso)) : "—");
type ReasonAction = "reject" | "cancel" | null;

export default function ExpenseDetailPage() {
  const { expenseId } = useParams<{ expenseId: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const access = useExpenseAccess();
  const [e, setE] = useState<ExpenseRecord | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(search.get("created") ? "Expense saved." : null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(false);
  const [reasonFor, setReasonFor] = useState<ReasonAction>(null);
  const [reason, setReason] = useState("");
  const [confirmPay, setConfirmPay] = useState(false);

  const load = useCallback(async () => {
    const r = await getReceptionModule().expenses.get(expenseId);
    if (r.isOk) { setE(r.value); setLoadError(null); } else setLoadError(translateErrorCode(r.error.code));
  }, [expenseId]);
  useEffect(() => { if (access.view) void load(); }, [access.view, load]);

  async function run(action: () => Promise<{ isOk: boolean; isErr: boolean; value?: ExpenseRecord; error?: { code: string; message: string } }>, done: string) {
    setBusy(true); setError(null); setNotice(null);
    const r = await action();
    setBusy(false);
    if (r.isErr) {
      setError(r.error?.code === "EXPENSE_INVALID" ? r.error.message : translateErrorCode(r.error?.code ?? ""));
      void load();   // someone may have changed it: show the current state
      return;
    }
    setE(r.value as ExpenseRecord); setNotice(done); setReasonFor(null); setReason(""); setConfirmPay(false); setEditing(false);
  }

  async function openAttachment() {
    if (!e?.attachment) return;
    const r = await getReceptionModule().expenses.attachmentUrl(e.attachment.path);
    if (r.isOk) window.open(r.value, "_blank", "noopener"); else setError(translateErrorCode(r.error.code));
  }

  function save(v: ExpenseFormValues) {
    if (!e) return;
    void run(() => getReceptionModule().expenses.update(e.id, e.updatedAt, v), "Changes saved.");
  }

  if (access.loading) return <SkeletonCardRow count={2} />;
  if (!access.view) return <NoAccess />;
  if (loadError) return <EmptyState variant="error" message={loadError} actionLabel="Back to expenses" onAction={() => router.push("/expenses")} />;
  if (!e) return <SkeletonCardRow count={2} />;

  const meta = STATUS_META[e.status];
  const canEdit = access.edit && e.status === "pending";
  const canAttach = access.edit && ["pending", "approved", "paid"].includes(e.status);
  const field = (label: string, value: React.ReactNode) => (
    <div><p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p><div className="mt-1 text-sm text-ink">{value}</div></div>
  );

  return (
    <div className="space-y-5" data-testid="expense-detail">
      <PageHeader title={`Expense ${e.expenseNumber}`} subtitle={`${e.categoryName} · ${formatDate(e.expenseDate)}`}
        action={<Link href="/expenses" className="text-sm text-gold hover:underline">← All expenses</Link>} />
      {notice ? <p className="rounded-lg bg-success/10 px-4 py-2 text-sm text-success" role="status">{notice}</p> : null}
      {error ? <p className="rounded-lg bg-danger/10 px-4 py-2 text-sm text-red-400" role="alert">{error}</p> : null}

      {editing ? (
        <Card>
          <h2 className="mb-4 text-sm font-semibold text-ink">Edit pending expense</h2>
          <ExpenseForm branchId={e.branchId} initial={{ ...e }} allowAttachment={false} allowMarkPaid={false} submitLabel="Save Changes"
            busy={busy} error={null} onSubmit={save} onCancel={() => setEditing(false)} />
        </Card>
      ) : (
        <Card className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="text-2xl font-semibold text-ink">{egp(e.amount)}</span>
              <StatusBadge label={meta.label} tone={meta.tone} />
            </div>
            <p className="text-xs text-muted">
              {e.status === "paid" ? "Counts as money out." : e.status === "cancelled" && e.cancelledFromStatus === "paid" ? "Voided after payment — no longer counts."
                : e.status === "pending" || e.status === "approved" ? "Not counted until it is paid." : "Does not count."}
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            {field("Description", e.description)}
            {field("Category", e.categoryName)}
            {field("Expense date", formatDate(e.expenseDate))}
            {field("Payment method", METHOD_LABEL[e.paymentMethod] ?? e.paymentMethod)}
            {field("Paid from", PAID_FROM_LABEL[e.paidFrom])}
            {field("Recipient / Vendor", e.vendorName ?? "—")}
            {field("Branch", e.branchName ?? "—")}
            {field("Notes", e.notes ?? "—")}
            {field("Invoice / Receipt", e.attachment ? (
              <button type="button" className="text-gold hover:underline" onClick={() => void openAttachment()}>📎 {e.attachment.name ?? "Open file"}</button>
            ) : "None")}
          </div>
          {canAttach ? (
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted">{e.attachment ? "Replace invoice / receipt" : "Attach invoice / receipt"} (JPG, PNG, WEBP or PDF, up to 10 MB)</span>
              <input type="file" aria-label="Attach invoice or receipt" accept={ATTACHMENT_TYPES.join(",")} disabled={busy}
                onChange={(ev) => { const f = ev.target.files?.[0]; if (f) void run(() => getReceptionModule().expenses.replaceAttachment(e, { fileName: f.name, contentType: f.type, data: f }), "Attachment saved."); }}
                className="text-sm text-muted file:mr-3 file:rounded-pill file:border-0 file:bg-white/10 file:px-4 file:py-2 file:text-ink" />
            </label>
          ) : null}

          <div className="flex flex-wrap gap-2 border-t border-white/5 pt-4">
            {canEdit ? <Button variant="secondary" onClick={() => setEditing(true)} disabled={busy}>Edit</Button> : null}
            {access.approve && e.status === "pending" ? <Button onClick={() => void run(() => getReceptionModule().expenses.approve(e.id), "Expense approved.")} isLoading={busy} disabled={busy}>Approve</Button> : null}
            {access.approve && e.status === "pending" ? <Button variant="secondary" onClick={() => { setReasonFor("reject"); setConfirmPay(false); }} disabled={busy}>Reject</Button> : null}
            {access.approve && e.status === "approved" ? <Button onClick={() => { setConfirmPay(true); setReasonFor(null); }} disabled={busy}>Mark as Paid</Button> : null}
            {access.cancel && ["pending", "approved", "paid"].includes(e.status) ? (
              <Button variant="danger" onClick={() => { setReasonFor("cancel"); setConfirmPay(false); }} disabled={busy}>{e.status === "paid" ? "Void (cancel paid expense)" : "Cancel Expense"}</Button>
            ) : null}
          </div>

          {confirmPay ? (
            <div className="space-y-3 rounded-lg border border-gold/30 p-4">
              <p className="text-sm text-ink">Mark <b>{egp(e.amount)}</b> as paid from <b>{PAID_FROM_LABEL[e.paidFrom]}</b>? It will count as money out once.</p>
              <div className="flex gap-2">
                <Button onClick={() => void run(() => getReceptionModule().expenses.markPaid(e.id), "Marked as paid.")} isLoading={busy} disabled={busy}>Confirm Payment</Button>
                <Button variant="ghost" onClick={() => setConfirmPay(false)} disabled={busy}>Back</Button>
              </div>
            </div>
          ) : null}
          {reasonFor ? (
            <div className="space-y-3 rounded-lg border border-white/10 p-4">
              <TextAreaField label={reasonFor === "reject" ? "Reason for rejecting (required)" : e.status === "paid" ? "Reason for voiding this paid expense (required)" : "Reason for cancelling (required)"}
                value={reason} onChange={(ev) => setReason(ev.target.value)} />
              <div className="flex gap-2">
                <Button variant={reasonFor === "cancel" ? "danger" : "primary"} isLoading={busy} disabled={busy || reason.trim().length < 3}
                  onClick={() => void run(() => reasonFor === "reject" ? getReceptionModule().expenses.reject(e.id, reason) : getReceptionModule().expenses.cancel(e.id, reason),
                    reasonFor === "reject" ? "Expense rejected." : "Expense cancelled.")}>
                  {reasonFor === "reject" ? "Confirm Reject" : "Confirm Cancel"}
                </Button>
                <Button variant="ghost" onClick={() => { setReasonFor(null); setReason(""); }} disabled={busy}>Back</Button>
              </div>
            </div>
          ) : null}
        </Card>
      )}

      <Card>
        <h2 className="mb-3 text-sm font-semibold text-ink">History</h2>
        <ol className="space-y-2 text-sm" data-testid="expense-history">
          <li className="text-ink">Created by {e.createdByName ?? "—"} · <span className="text-muted">{when(e.createdAt)}</span></li>
          {e.approvedAt ? <li className="text-ink">Approved by {e.approvedByName ?? "—"} · <span className="text-muted">{when(e.approvedAt)}</span></li> : null}
          {e.paidAt ? <li className="text-ink">Paid by {e.paidByName ?? "—"} · <span className="text-muted">{when(e.paidAt)}</span></li> : null}
          {e.rejectedAt ? <li className="text-ink">Rejected by {e.rejectedByName ?? "—"} · <span className="text-muted">{when(e.rejectedAt)}</span> — “{e.rejectionReason}”</li> : null}
          {e.cancelledAt ? <li className="text-ink">Cancelled by {e.cancelledByName ?? "—"} · <span className="text-muted">{when(e.cancelledAt)}</span>{e.cancelledFromStatus === "paid" ? " (was paid)" : ""} — “{e.cancelReason}”</li> : null}
        </ol>
        <p className="mt-3 text-xs text-muted">Every change is also recorded in the Audit Log. Expenses are never deleted.</p>
      </Card>
    </div>
  );
}
