"use client";

import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { ATTACHMENT_TYPES, EXPENSE_PAYMENT_METHODS, PAID_FROM_LABEL, type ExpenseRecord } from "@9thround/reception";
import { getReceptionModule } from "../../../../src/lib/composition-root";
import { translateErrorCode } from "../../../../src/lib/translate-error";
import { formatDate } from "../../../../src/lib/dates";
import { Button } from "../../../../src/components/ui/button";
import { Card } from "../../../../src/components/ui/card";
import { PageHeader } from "../../../../src/components/ui/page-header";
import { StatusBadge } from "../../../../src/components/ui/status-badge";
import { TextAreaField } from "../../../../src/components/ui/text-field";
import { EmptyState } from "../../../../src/components/ui/empty-state";
import { SkeletonCardRow } from "../../../../src/components/ui/loading-skeleton";
import { ExpenseForm, type ExpenseFormValues } from "../../../../src/features/expenses/expense-form";
import { NoAccess, STATUS_META, egp, useExpenseAccess } from "../../../../src/features/expenses/shared";
import { ExpenseActivity } from "../../../../src/features/expenses/expense-drawer";
import { Paperclip } from "../../../../src/components/ui/icons";

const METHOD_LABEL = Object.fromEntries(EXPENSE_PAYMENT_METHODS.map((m) => [m.value, m.label])) as Record<string, string>;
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
    <div className="min-w-0"><p className="text-xs font-medium text-muted">{label}</p><div className="mt-0.5 break-words text-sm text-ink">{value}</div></div>
  );

  return (
    <div className="space-y-5" data-testid="expense-detail">
      <PageHeader title={`Expense ${e.expenseNumber}`} subtitle={`${e.categoryName} · ${formatDate(e.expenseDate)}`}
        action={<Link href="/expenses" className="text-sm font-medium text-brand hover:underline">← All expenses</Link>} />
      {notice ? <p className="rounded-control border border-success/20 bg-success-soft px-4 py-2.5 text-sm text-success" role="status">{notice}</p> : null}
      {error ? <p className="rounded-control border border-danger/20 bg-danger-soft px-4 py-2.5 text-sm text-danger" role="alert">{error}</p> : null}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">

      {editing ? (
        <Card>
          <h2 className="mb-4 text-sm font-semibold text-ink">Edit pending expense</h2>
          <ExpenseForm branchId={e.branchId} initial={{ ...e }} allowAttachment={false} allowMarkPaid={false} submitLabel="Save Changes"
            busy={busy} error={null} onSubmit={save} onCancel={() => setEditing(false)} />
        </Card>
      ) : (
        <Card className="space-y-5">
          <div className="rounded-card border border-line bg-surface-subtle p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-medium text-muted">Amount</p>
                <p className="mt-1 text-[1.75rem] font-semibold leading-none tracking-tight tabular-nums text-ink">{egp(e.amount)}</p>
              </div>
              <StatusBadge label={meta.label} tone={meta.tone} />
            </div>
            <p className="mt-3 text-13 text-ink-2">
              {e.status === "paid" ? "Counts as money out." : e.status === "cancelled" && e.cancelledFromStatus === "paid" ? "Voided after payment — no longer counts."
                : e.status === "pending" || e.status === "approved" ? "Not counted until it is paid." : "Does not count."}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3">
            {field("Description", e.description)}
            {field("Category", e.categoryName)}
            {field("Expense date", formatDate(e.expenseDate))}
            {field("Payment method", METHOD_LABEL[e.paymentMethod] ?? e.paymentMethod)}
            {field("Paid from", PAID_FROM_LABEL[e.paidFrom])}
            {field("Recipient / Vendor", e.vendorName ?? "—")}
            {field("Branch", e.branchName ?? "—")}
            {field("Notes", e.notes ?? "—")}
            {field("Invoice / Receipt", e.attachment ? (
              <button type="button" className="inline-flex max-w-full items-center gap-1.5 font-medium text-brand hover:underline" onClick={() => void openAttachment()}><Paperclip className="h-3.5 w-3.5 flex-shrink-0" aria-hidden="true" /><span className="truncate">{e.attachment.name ?? "Open file"}</span></button>
            ) : "None")}
          </div>
          {canAttach ? (
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted">{e.attachment ? "Replace invoice / receipt" : "Attach invoice / receipt"} (JPG, PNG, WEBP or PDF, up to 10 MB)</span>
              <input type="file" aria-label="Attach invoice or receipt" accept={ATTACHMENT_TYPES.join(",")} disabled={busy}
                onChange={(ev) => { const f = ev.target.files?.[0]; if (f) void run(() => getReceptionModule().expenses.replaceAttachment(e, { fileName: f.name, contentType: f.type, data: f }), "Attachment saved."); }}
                className="ui-file" />
            </label>
          ) : null}

          <div className="flex flex-wrap gap-2 border-t border-line pt-4">
            {canEdit ? <Button variant="secondary" onClick={() => setEditing(true)} disabled={busy}>Edit</Button> : null}
            {access.approve && e.status === "pending" ? <Button onClick={() => void run(() => getReceptionModule().expenses.approve(e.id), "Expense approved.")} isLoading={busy} disabled={busy}>Approve</Button> : null}
            {access.approve && e.status === "pending" ? <Button variant="secondary" onClick={() => { setReasonFor("reject"); setConfirmPay(false); }} disabled={busy}>Reject</Button> : null}
            {access.approve && e.status === "approved" ? <Button onClick={() => { setConfirmPay(true); setReasonFor(null); }} disabled={busy}>Mark as Paid</Button> : null}
            {access.cancel && ["pending", "approved", "paid"].includes(e.status) ? (
              <Button variant="danger" onClick={() => { setReasonFor("cancel"); setConfirmPay(false); }} disabled={busy}>{e.status === "paid" ? "Void (cancel paid expense)" : "Cancel Expense"}</Button>
            ) : null}
          </div>

          {confirmPay ? (
            <div className="space-y-3 rounded-card border border-gold/30 bg-gold-soft/40 p-4">
              <p className="text-sm text-ink">Mark <b>{egp(e.amount)}</b> as paid from <b>{PAID_FROM_LABEL[e.paidFrom]}</b>? It will count as money out once.</p>
              <div className="flex gap-2">
                <Button onClick={() => void run(() => getReceptionModule().expenses.markPaid(e.id), "Marked as paid.")} isLoading={busy} disabled={busy}>Confirm Payment</Button>
                <Button variant="ghost" onClick={() => setConfirmPay(false)} disabled={busy}>Back</Button>
              </div>
            </div>
          ) : null}
          {reasonFor ? (
            <div className="space-y-3 rounded-card border border-line bg-surface-subtle p-4">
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

      <Card className="lg:sticky lg:top-20">
        <h2 className="mb-4 text-sm font-semibold text-ink">History</h2>
        <ExpenseActivity expense={e} testId="expense-history" />
        <p className="mt-4 border-t border-line pt-3 text-xs text-muted">Every change is also recorded in the Audit Log. Expenses are never deleted.</p>
      </Card>
      </div>
    </div>
  );
}
