"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EXPENSE_PAYMENT_METHODS, PAID_FROM_LABEL, type ExpenseCategoryItem, type ExpensePaymentMethod, type ExpenseRecord, type ExpenseStatus } from "@9thround/reception";
import { getReceptionModule } from "../../../src/lib/composition-root";
import { translateErrorCode } from "../../../src/lib/translate-error";
import { formatDate, todayIso } from "../../../src/lib/dates";
import { PageHeader } from "../../../src/components/ui/page-header";
import { Button } from "../../../src/components/ui/button";
import { StatCard } from "../../../src/components/ui/stat-card";
import { StatusBadge } from "../../../src/components/ui/status-badge";
import { FilterBar } from "../../../src/components/ui/filter-bar";
import { SelectField } from "../../../src/components/ui/select-field";
import { TextField } from "../../../src/components/ui/text-field";
import { DateField } from "../../../src/components/ui/date-field";
import { EmptyState } from "../../../src/components/ui/empty-state";
import { SkeletonCardRow } from "../../../src/components/ui/loading-skeleton";
import { exportToCsv, exportToExcel } from "../../../src/lib/export-xlsx";
import { BranchPicker, ExpensesTabs, NoAccess, STATUS_META, egp, useExpenseAccess, useExpenseBranch } from "../../../src/features/expenses/shared";
import { isIsoDate } from "../../../src/lib/dates";

const METHOD_LABEL = Object.fromEntries(EXPENSE_PAYMENT_METHODS.map((m) => [m.value, m.label])) as Record<ExpensePaymentMethod, string>;
const monthStart = () => `${todayIso().slice(0, 8)}01`;

/** Expenses — searchable, filterable list per branch. Totals count PAID expenses only (pending / approved are commitments). */
export default function ExpensesPage() {
  const access = useExpenseAccess();
  const { branchId, branches, setBranchId } = useExpenseBranch();
  const [categories, setCategories] = useState<ExpenseCategoryItem[]>([]);
  const [rows, setRows] = useState<ExpenseRecord[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fromRaw, setFrom] = useState(monthStart());
  const [toRaw, setTo] = useState(todayIso());
  const [status, setStatus] = useState<ExpenseStatus | "">("");
  const [categoryId, setCategoryId] = useState("");
  const [method, setMethod] = useState<ExpensePaymentMethod | "">("");
  const [search, setSearch] = useState("");
  const from = isIsoDate(fromRaw) ? fromRaw : null;
  const to = isIsoDate(toRaw) ? toRaw : null;

  useEffect(() => {
    if (!access.view) return;
    void getReceptionModule().expenses.listCategories(true).then((r) => r.isOk && setCategories(r.value));
  }, [access.view]);

  const load = useCallback(async () => {
    if (!branchId || !access.view) return;
    setError(null);
    const r = await getReceptionModule().expenses.list({ branchId, from, to, status: status || null, categoryId: categoryId || null,
      paymentMethod: method || null, search });
    if (r.isOk) setRows(r.value); else { setRows([]); setError(translateErrorCode(r.error.code)); }
  }, [branchId, access.view, from, to, status, categoryId, method, search]);
  useEffect(() => { void load(); }, [load]);

  const totals = useMemo(() => {
    const sum = (s: ExpenseStatus) => (rows ?? []).filter((r) => r.status === s).reduce((a, r) => a + r.amount, 0);
    const count = (s: ExpenseStatus) => (rows ?? []).filter((r) => r.status === s).length;
    return { paid: sum("paid"), pending: sum("pending"), approved: sum("approved"), pendingN: count("pending"), approvedN: count("approved"), paidN: count("paid") };
  }, [rows]);

  if (access.loading) return <SkeletonCardRow count={3} />;
  if (!access.view) return <NoAccess />;

  const filtersActive = !!(status || categoryId || method || search || fromRaw !== monthStart() || toRaw !== todayIso());
  const exportRows = (rows ?? []).map((r) => ({
    Number: r.expenseNumber, Date: formatDate(r.expenseDate), Category: r.categoryName, Description: r.description, Vendor: r.vendorName ?? "",
    Amount: r.amount, Method: METHOD_LABEL[r.paymentMethod] ?? r.paymentMethod, "Paid from": PAID_FROM_LABEL[r.paidFrom], Status: STATUS_META[r.status].label,
    "Created by": r.createdByName ?? "",
  }));

  return (
    <div className="space-y-5">
      <PageHeader title="Expenses" subtitle="Record, approve and track the branch's expenses. Totals count paid expenses only."
        action={access.create ? <Link href="/expenses/new"><Button>+ New Expense</Button></Link> : undefined} />
      <ExpensesTabs access={access} />
      <BranchPicker branchId={branchId} branches={branches} onChange={setBranchId} />

      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Paid in this view" value={egp(totals.paid)} tone="danger" hint={`${totals.paidN} expense(s)`} />
        <StatCard label="Approved, not paid yet" value={egp(totals.approved)} tone="info" hint={`${totals.approvedN} expense(s)`} />
        <StatCard label="Pending approval" value={egp(totals.pending)} tone="warning" hint={`${totals.pendingN} expense(s)`} />
      </div>

      <FilterBar hasActiveFilters={filtersActive} onClear={() => { setStatus(""); setCategoryId(""); setMethod(""); setSearch(""); setFrom(monthStart()); setTo(todayIso()); }}>
        <TextField label="Search" placeholder="Number, description, vendor…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-56" />
        <DateField label="From" testId="exp-list-from" value={fromRaw} onChange={setFrom} />
        <DateField label="To" testId="exp-list-to" value={toRaw} onChange={setTo} />
        <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value as ExpenseStatus | "")} className="w-40">
          <option value="">All statuses</option>
          {(Object.keys(STATUS_META) as ExpenseStatus[]).map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}
        </SelectField>
        <SelectField label="Category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} className="w-52">
          <option value="">All categories</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}{c.isActive ? "" : " (inactive)"}</option>)}
        </SelectField>
        <SelectField label="Payment method" value={method} onChange={(e) => setMethod(e.target.value as ExpensePaymentMethod | "")} className="w-44">
          <option value="">All methods</option>
          {EXPENSE_PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
        </SelectField>
      </FilterBar>

      {error ? <EmptyState variant="error" message={error} actionLabel="Try again" onAction={() => void load()} /> : null}
      {rows === null ? <SkeletonCardRow count={3} /> : rows.length === 0 && !error ? (
        <EmptyState message="No expenses match these filters." />
      ) : (
        <div className="overflow-x-auto rounded-card border border-white/5 bg-surface">
          <div className="flex justify-end gap-2 px-4 pt-3">
            <Button variant="ghost" className="!px-3 !py-1.5 text-xs" onClick={() => exportToExcel(`expenses-${fromRaw}-to-${toRaw}.xlsx`, [{ name: "Expenses", rows: exportRows }])}>Export Excel</Button>
            <Button variant="ghost" className="!px-3 !py-1.5 text-xs" onClick={() => exportToCsv(`expenses-${fromRaw}-to-${toRaw}.csv`, exportRows)}>Export CSV</Button>
          </div>
          <table className="w-full min-w-[760px] text-sm" data-testid="expenses-table">
            <thead>
              <tr className="text-left text-xs uppercase tracking-wide text-muted">
                <th className="px-4 py-3">Number</th><th className="px-4 py-3">Date</th><th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Description</th><th className="px-4 py-3 text-right">Amount</th><th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-white/5 hover:bg-white/[0.02]">
                  <td className="px-4 py-3"><Link href={`/expenses/${r.id}`} className="font-medium text-gold hover:underline">{r.expenseNumber}</Link></td>
                  <td className="px-4 py-3 text-muted">{formatDate(r.expenseDate)}</td>
                  <td className="px-4 py-3 text-ink">{r.categoryName}</td>
                  <td className="px-4 py-3 text-ink">{r.description}{r.vendorName ? <span className="text-muted"> · {r.vendorName}</span> : null}{r.attachment ? <span className="ml-1 text-muted" title="Invoice attached">📎</span> : null}</td>
                  <td className="px-4 py-3 text-right font-medium text-ink">{egp(r.amount)}</td>
                  <td className="px-4 py-3 text-muted">{METHOD_LABEL[r.paymentMethod] ?? r.paymentMethod}</td>
                  <td className="px-4 py-3"><StatusBadge label={STATUS_META[r.status].label} tone={STATUS_META[r.status].tone} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
