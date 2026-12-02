"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { getReceptionModule } from "../../../../src/lib/composition-root";
import { translateErrorCode } from "../../../../src/lib/translate-error";
import { Card } from "../../../../src/components/ui/card";
import { PageHeader } from "../../../../src/components/ui/page-header";
import { SkeletonCardRow } from "../../../../src/components/ui/loading-skeleton";
import { ExpenseForm, type ExpenseFormValues } from "../../../../src/features/expenses/expense-form";
import { BranchPicker, NoAccess, useExpenseAccess, useExpenseBranch } from "../../../../src/features/expenses/shared";

export default function NewExpensePage() {
  const router = useRouter();
  const access = useExpenseAccess();
  const { branchId, branches, setBranchId } = useExpenseBranch();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(v: ExpenseFormValues) {
    setBusy(true); setError(null);
    const attachment = v.attachment ? { fileName: v.attachment.name, contentType: v.attachment.type, data: v.attachment } : null;
    const r = await getReceptionModule().expenses.create(v, { attachment, markPaid: v.markPaid });
    setBusy(false);
    if (r.isErr) { setError(r.error.code === "EXPENSE_INVALID" ? r.error.message : translateErrorCode(r.error.code)); return; }
    router.replace(`/expenses/${r.value.id}?created=1`);
  }

  if (access.loading) return <SkeletonCardRow count={2} />;
  if (!access.create) return <NoAccess message="You don't have permission to record expenses." />;
  return (
    <div className="space-y-5">
      <PageHeader title="New Expense" subtitle="Saved as Pending until approved and paid — only paid expenses count in the totals." />
      <BranchPicker branchId={branchId} branches={branches} onChange={setBranchId} />
      <Card>
        {branchId ? (
          <ExpenseForm branchId={branchId} allowAttachment allowMarkPaid={access.approve} submitLabel="Save Expense" busy={busy} error={error}
            onSubmit={(v) => void save(v)} onCancel={() => router.push("/expenses")} />
        ) : <p className="text-sm text-muted">No branch available for your account.</p>}
      </Card>
    </div>
  );
}
