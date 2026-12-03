"use client";

import { useEffect, useState } from "react";
import { EXPENSE_PAYMENT_METHODS, PAID_FROM_LABEL, type ExpenseSummary } from "@9thround/reception";
import { getReceptionModule } from "../../../../src/lib/composition-root";
import { translateErrorCode } from "../../../../src/lib/translate-error";
import { formatDate } from "../../../../src/lib/dates";
import { exportToCsv, exportToExcel } from "../../../../src/lib/export-xlsx";
import { Button } from "../../../../src/components/ui/button";
import { Card } from "../../../../src/components/ui/card";
import { PageHeader } from "../../../../src/components/ui/page-header";
import { StatCard } from "../../../../src/components/ui/stat-card";
import { BreakdownBars } from "../../../../src/components/breakdown-bars";
import { DateRangePicker, type DateRange } from "../../../../src/components/date-range-picker";
import { toDateKey } from "../../../../src/components/receipts-calendar";
import { EmptyState } from "../../../../src/components/ui/empty-state";
import { SkeletonCardRow } from "../../../../src/components/ui/loading-skeleton";
import { BranchPicker, ExpensesTabs, NoAccess, egp, useExpenseAccess, useExpenseBranch } from "../../../../src/features/expenses/shared";
import { Coins, Hourglass, TrendingUp, Wallet } from "../../../../src/components/ui/icons";

const METHOD_LABEL: Record<string, string> = { ...Object.fromEntries(EXPENSE_PAYMENT_METHODS.map((m) => [m.value, m.label])), visa: "Card (Visa)" };
const monthRange = (): DateRange => { const n = new Date(); return { startDate: toDateKey(new Date(Date.UTC(n.getFullYear(), n.getMonth(), 1))), endDate: toDateKey(n) }; };
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

/** Expense reports — paid expenses only; revenue uses the existing definitions (membership payments + other sales). */
export default function ExpenseReportsPage() {
  const access = useExpenseAccess();
  const { branchId, branches, setBranchId } = useExpenseBranch();
  const [range, setRange] = useState<DateRange>(monthRange);
  const [s, setS] = useState<ExpenseSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!branchId || !access.view) return;
    setS(null); setError(null);
    void getReceptionModule().expenses.summary(branchId, range.startDate, range.endDate).then((r) => {
      if (r.isOk) setS(r.value); else setError(r.error.code === "EXPENSE_INVALID" ? r.error.message : translateErrorCode(r.error.code));
    });
  }, [branchId, access.view, range]);

  if (access.loading) return <SkeletonCardRow count={3} />;
  if (!access.view) return <NoAccess />;

  function exportAll(kind: "xlsx" | "csv") {
    if (!s) return;
    const name = `expenses-report-${range.startDate}-to-${range.endDate}`;
    const summary = [
      { Metric: "Period", Value: `${formatDate(range.startDate)} - ${formatDate(range.endDate)}` },
      { Metric: "Paid expenses", Value: s.paidTotal }, { Metric: "Paid count", Value: s.paidCount },
      { Metric: "Approved, not paid", Value: s.approvedTotal }, { Metric: "Pending approval", Value: s.pendingTotal },
      ...(s.revenueVisible ? [{ Metric: "Revenue", Value: s.revenueTotal ?? 0 }, { Metric: "Net operating balance", Value: s.netOperating ?? 0 }] : []),
      ...s.byCategory.map((c) => ({ Metric: `Category: ${c.label}`, Value: c.total })),
      ...s.byMethod.map((c) => ({ Metric: `Method: ${METHOD_LABEL[c.label] ?? c.label}`, Value: c.total })),
    ];
    if (kind === "csv") { exportToCsv(`${name}.csv`, summary); return; }
    exportToExcel(`${name}.xlsx`, [
      { name: "Summary", rows: summary },
      { name: "Daily", rows: s.daily.map((d) => ({ Date: formatDate(d.date), Paid: d.total })) },
      { name: "Weekly", rows: s.weekly.map((d) => ({ "Week starting": formatDate(d.weekStart), Paid: d.total })) },
      { name: "Monthly", rows: s.monthly.map((d) => ({ Month: monthName(d.month), Paid: d.total })) },
    ]);
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Expense Reports" subtitle="Paid expenses only. Pending and approved expenses are shown separately as commitments." />
      <ExpensesTabs access={access} />
      <BranchPicker branchId={branchId} branches={branches} onChange={setBranchId} />
      <DateRangePicker value={range} onChange={setRange} />
      {error ? <EmptyState variant="error" message={error} /> : !s ? <SkeletonCardRow count={4} /> : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" data-testid="expense-kpis">
            {s.revenueVisible ? <StatCard label="Revenue" icon={TrendingUp} value={egp(s.revenueTotal ?? 0)} tone="success"
              hint={`Memberships ${egp(s.membershipRevenue ?? 0)} · Other sales ${egp(s.otherSalesRevenue ?? 0)}`} /> : null}
            <StatCard label="Expenses paid" icon={Wallet} value={egp(s.paidTotal)} tone="danger" hint={`${s.paidCount} expense(s)`} />
            {s.revenueVisible ? <StatCard label="Net operating balance" icon={Coins} value={egp(s.netOperating ?? 0)} tone={(s.netOperating ?? 0) >= 0 ? "success" : "danger"}
              hint="Revenue − paid expenses" /> : null}
            <StatCard label="Committed, not paid" icon={Hourglass} value={egp(s.approvedTotal + s.pendingTotal)} tone="warning"
              hint={`${s.approvedCount} approved · ${s.pendingCount} pending`} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" className="!px-3 !py-1.5 text-xs" onClick={() => exportAll("xlsx")}>Export Excel</Button>
            <Button variant="ghost" className="!px-3 !py-1.5 text-xs" onClick={() => exportAll("csv")}>Export CSV</Button>
          </div>
          {s.paidCount === 0 ? <EmptyState message="No paid expenses in this period." /> : (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card><h2 className="mb-3 text-sm font-semibold text-ink">By category</h2>
                <BreakdownBars entries={s.byCategory.map((c) => ({ label: c.label, value: c.total }))} formatValue={egp} /></Card>
              <Card><h2 className="mb-3 text-sm font-semibold text-ink">By payment method</h2>
                <BreakdownBars entries={s.byMethod.map((c) => ({ label: METHOD_LABEL[c.label] ?? c.label, value: c.total }))} formatValue={egp} />
                <h3 className="mb-2 mt-4 text-xs font-semibold uppercase tracking-wide text-muted">Paid from</h3>
                <BreakdownBars entries={s.byPaidFrom.map((c) => ({ label: PAID_FROM_LABEL[c.label as keyof typeof PAID_FROM_LABEL] ?? c.label, value: c.total }))} formatValue={egp} /></Card>
              <Card><h2 className="mb-3 text-sm font-semibold text-ink">Monthly</h2>
                <SummaryTable head={["Month", ...(s.revenueVisible ? ["Revenue"] : []), "Expenses", ...(s.revenueVisible ? ["Net"] : [])]}
                  rows={s.monthly.map((m) => {
                    const rev = s.monthlyRevenue.find((r) => r.month === m.month)?.total ?? 0;
                    return [monthName(m.month), ...(s.revenueVisible ? [egp(rev)] : []), egp(m.total), ...(s.revenueVisible ? [egp(rev - m.total)] : [])];
                  })} /></Card>
              <Card><h2 className="mb-3 text-sm font-semibold text-ink">Weekly</h2>
                <SummaryTable head={["Week starting", "Expenses"]} rows={s.weekly.map((w) => [formatDate(w.weekStart), egp(w.total)])} /></Card>
              <Card className="lg:col-span-2"><h2 className="mb-3 text-sm font-semibold text-ink">Daily</h2>
                <SummaryTable head={["Date", "Expenses"]} rows={s.daily.map((d) => [formatDate(d.date), egp(d.total)])} /></Card>
            </div>
          )}
          {!s.revenueVisible ? <p className="text-xs text-muted">Revenue and net balance are shown only to accounts with the Reports permission.</p> : null}
        </>
      )}
    </div>
  );
}

function SummaryTable({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="ui-table w-full text-sm">
        <thead><tr className="text-left text-xs uppercase tracking-wide text-muted">{head.map((h, i) => <th key={h} className={`py-2 pr-4 ${i ? "text-right" : ""}`}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r) => <tr key={r[0]} className="border-t border-line">{r.map((c, i) => <td key={i} className={`py-2 pr-4 ${i ? "text-right text-ink" : "text-muted"}`}>{c}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
