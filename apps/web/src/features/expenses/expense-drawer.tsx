"use client";

import Link from "next/link";
import { useState } from "react";
import { PAID_FROM_LABEL, EXPENSE_PAYMENT_METHODS, type ExpensePaymentMethod, type ExpenseRecord } from "@9thround/reception";
import { getReceptionModule } from "../../lib/composition-root";
import { translateErrorCode } from "../../lib/translate-error";
import { formatDate, formatDateTime } from "../../lib/dates";
import { Drawer } from "../../components/ui/drawer";
import { Button } from "../../components/ui/button";
import { ConfirmDialog } from "../../components/ui/confirm-dialog";
import { StatusBadge } from "../../components/ui/status-badge";
import { useToast } from "../../components/ui/toast";
import { Ban, Check, CheckCircle2, Clock, ExternalLink, FileText, Paperclip, Plus, XCircle, type Icon } from "../../components/ui/icons";
import { STATUS_META, egp, type ExpenseAccess } from "./shared";

const METHOD_LABEL = Object.fromEntries(EXPENSE_PAYMENT_METHODS.map((m) => [m.value, m.label])) as Record<ExpensePaymentMethod, string>;

interface TimelineEvent { label: string; who: string | null; at: string | null; icon: Icon; tone: string; note?: string | null }

function timeline(e: ExpenseRecord): TimelineEvent[] {
  const ev: TimelineEvent[] = [{ label: "Recorded", who: e.createdByName, at: e.createdAt, icon: Plus, tone: "bg-subtle text-ink-2" }];
  if (e.approvedAt) ev.push({ label: "Approved", who: e.approvedByName, at: e.approvedAt, icon: Check, tone: "bg-info-soft text-info" });
  if (e.paidAt) ev.push({ label: "Paid", who: e.paidByName, at: e.paidAt, icon: CheckCircle2, tone: "bg-success-soft text-success" });
  if (e.rejectedAt) ev.push({ label: "Rejected", who: e.rejectedByName, at: e.rejectedAt, icon: XCircle, tone: "bg-danger-soft text-danger", note: e.rejectionReason });
  if (e.cancelledAt) ev.push({ label: e.cancelledFromStatus === "paid" ? "Voided after payment" : "Cancelled", who: e.cancelledByName, at: e.cancelledAt, icon: Ban, tone: "bg-subtle text-ink-2", note: e.cancelReason });
  return ev.sort((a, b) => (a.at ?? "").localeCompare(b.at ?? ""));
}

/** Who recorded, approved, paid, rejected or cancelled an expense, and when. Shared by the drawer and the full page. */
export function ExpenseActivity({ expense, testId }: { expense: ExpenseRecord; testId?: string }) {
  return (
    <ol data-testid={testId} className="relative space-y-4 before:absolute before:bottom-2 before:left-[15px] before:top-2 before:w-px before:bg-line">
      {timeline(expense).map((t) => (
        <li key={t.label} className="relative flex gap-3">
          <span className={`relative z-10 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-pill ring-4 ring-surface ${t.tone}`}>
            <t.icon className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 pt-1">
            <p className="text-sm font-medium text-ink">{t.label}{t.who ? <span className="font-normal text-ink-2"> by {t.who}</span> : null}</p>
            {t.at ? <p className="flex items-center gap-1 text-xs text-muted"><Clock className="h-3 w-3" aria-hidden="true" />{formatDateTime(new Date(t.at))}</p> : null}
            {t.note ? <p className="mt-1 rounded-control bg-surface-subtle px-2.5 py-1.5 text-13 text-ink-2">{t.note}</p> : null}
          </div>
        </li>
      ))}
    </ol>
  );
}

/**
 * Quick view of one expense from the list. Approve and Mark as paid can be done here (same module calls and the same
 * database checks as the full page, each behind a confirmation). Reject, cancel/void and edit need a reason or a form,
 * so they stay on the full page.
 */
export function ExpenseDrawer({ expense, access, onClose, onChanged }: {
  expense: ExpenseRecord | null;
  access: ExpenseAccess;
  onClose: () => void;
  onChanged: (updated: ExpenseRecord) => void;
}) {
  const toast = useToast();
  const [confirm, setConfirm] = useState<"approve" | "pay" | null>(null);
  const [busy, setBusy] = useState(false);
  if (!expense) return null;
  const e = expense;
  const canApprove = access.approve && e.status === "pending";
  const canPay = access.approve && e.status === "approved";

  async function run() {
    if (!confirm) return;
    setBusy(true);
    const m = getReceptionModule().expenses;
    const r = confirm === "approve" ? await m.approve(e.id) : await m.markPaid(e.id);
    setBusy(false);
    setConfirm(null);
    if (r.isOk) {
      toast.show(confirm === "approve" ? `${e.expenseNumber} approved.` : `${e.expenseNumber} marked as paid.`);
      const fresh = await m.get(e.id);
      if (fresh.isOk) onChanged(fresh.value);
    } else {
      toast.show(translateErrorCode(r.error.code), "error");
      const fresh = await m.get(e.id);
      if (fresh.isOk) onChanged(fresh.value);
    }
  }

  async function openAttachment() {
    if (!e.attachment) return;
    const r = await getReceptionModule().expenses.attachmentUrl(e.attachment.path);
    if (r.isOk) window.open(r.value, "_blank", "noopener"); else toast.show(translateErrorCode(r.error.code), "error");
  }

  const rows: [string, string][] = [
    ["Category", e.categoryName],
    ["Expense date", formatDate(e.expenseDate)],
    ["Payment method", METHOD_LABEL[e.paymentMethod] ?? e.paymentMethod],
    ["Paid from", PAID_FROM_LABEL[e.paidFrom]],
    ["Recipient / vendor", e.vendorName ?? "—"],
    ["Branch", e.branchName ?? "—"],
  ];

  return (
    <>
      <Drawer
        open
        onClose={onClose}
        label={`Expense ${e.expenseNumber}`}
        title={e.description}
        subtitle={<span className="font-mono text-xs">{e.expenseNumber}</span>}
        footer={
          <>
            <Link href={`/expenses/${e.id}`} className="mr-auto inline-flex items-center gap-1.5 text-13 font-medium text-ink-2 hover:text-ink">
              <ExternalLink className="h-4 w-4" aria-hidden="true" /> Open full record
            </Link>
            {canApprove ? <Button onClick={() => setConfirm("approve")}>Approve</Button> : null}
            {canPay ? <Button onClick={() => setConfirm("pay")}>Mark as paid</Button> : null}
          </>
        }
      >
        <div className="rounded-card border border-line bg-surface-subtle p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-medium text-muted">Amount</p>
              <p className="mt-1 text-[1.75rem] font-semibold leading-none tracking-tight tabular-nums text-ink">{egp(e.amount)}</p>
            </div>
            <StatusBadge label={STATUS_META[e.status].label} tone={STATUS_META[e.status].tone} />
          </div>
          <p className="mt-3 text-13 text-ink-2">
            {e.status === "paid" ? "Counted as money out." : e.status === "cancelled" ? (e.cancelledFromStatus === "paid" ? "Voided after payment, no longer counted." : "Cancelled, not counted.") : e.status === "rejected" ? "Rejected, not counted." : "Not counted until it is paid."}
          </p>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-x-4 gap-y-4">
          {rows.map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-xs font-medium text-muted">{k}</dt>
              <dd className="mt-0.5 truncate text-sm text-ink">{v}</dd>
            </div>
          ))}
        </dl>
        {e.notes ? (
          <div className="mt-4">
            <p className="text-xs font-medium text-muted">Notes</p>
            <p className="mt-0.5 whitespace-pre-wrap text-sm text-ink">{e.notes}</p>
          </div>
        ) : null}

        <div className="mt-6">
          <p className="mb-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted">Invoice / receipt</p>
          {e.attachment ? (
            <button type="button" onClick={() => void openAttachment()}
              className="flex w-full items-center gap-3 rounded-control border border-line px-3 py-2.5 text-left hover:bg-surface-subtle">
              <span className="flex h-9 w-9 items-center justify-center rounded-control bg-subtle text-ink-2"><FileText className="h-4 w-4" aria-hidden="true" /></span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-ink">{e.attachment.name ?? "Open file"}</span>
              <ExternalLink className="h-4 w-4 text-muted" aria-hidden="true" />
            </button>
          ) : (
            <p className="flex items-center gap-2 text-sm text-muted"><Paperclip className="h-4 w-4" aria-hidden="true" /> No file attached</p>
          )}
        </div>

        <div className="mt-6">
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.08em] text-muted">Activity</p>
          <ExpenseActivity expense={e} />
        </div>
      </Drawer>
      <ConfirmDialog
        open={confirm !== null}
        title={confirm === "approve" ? `Approve ${e.expenseNumber}?` : `Mark ${e.expenseNumber} as paid?`}
        description={confirm === "approve"
          ? <>Approving does not count it as money out yet. It becomes <strong>Approved</strong> and can then be paid.</>
          : <>{egp(e.amount)} will be counted as money out from the <strong>{PAID_FROM_LABEL[e.paidFrom].toLowerCase()}</strong>. This happens only once.</>}
        confirmLabel={confirm === "approve" ? "Approve expense" : "Confirm payment"}
        isLoading={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void run()}
      />
    </>
  );
}
