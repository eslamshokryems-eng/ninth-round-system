"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { EXPENSE_PAYMENT_METHODS, PAID_FROM_LABEL, type ExpenseCategoryItem, type ExpensePaymentMethod, type ExpenseRecord, type ExpenseStatus } from "@9thround/reception";
import { getReceptionModule } from "../../../src/lib/composition-root";
import { translateErrorCode } from "../../../src/lib/translate-error";
import { addDaysIso, formatDate, isIsoDate, todayIso } from "../../../src/lib/dates";
import { PageHeader } from "../../../src/components/ui/page-header";
import { Button } from "../../../src/components/ui/button";
import { KpiCard } from "../../../src/components/ui/kpi-card";
import { StatusBadge } from "../../../src/components/ui/status-badge";
import { SelectField } from "../../../src/components/ui/select-field";
import { SearchInput } from "../../../src/components/ui/search-input";
import { DateField } from "../../../src/components/ui/date-field";
import { EmptyState } from "../../../src/components/ui/empty-state";
import { SkeletonCardRow } from "../../../src/components/ui/loading-skeleton";
import { DropdownMenu } from "../../../src/components/ui/dropdown-menu";
import { Pagination } from "../../../src/components/ui/pagination";
import { DailyBars } from "../../../src/components/ui/daily-bars";
import { exportToCsv, type ExportColumn } from "../../../src/lib/export-xlsx";
import { ExportExcelButton, useExcelExport } from "../../../src/components/ui/export-excel-button";
import { ExpensesTabs, NoAccess, STATUS_META, egp, useExpenseAccess, useExpenseBranch } from "../../../src/features/expenses/shared";
import { ExpenseDrawer } from "../../../src/features/expenses/expense-drawer";
import {
  Banknote, CheckCircle2, Download, ExternalLink, Eye, FileSpreadsheet, FileText, Hourglass, Landmark, MoreHorizontal,
  Paperclip, PieChart, Plus, Smartphone, Wallet, type Icon,
} from "../../../src/components/ui/icons";

const METHOD_LABEL = Object.fromEntries(EXPENSE_PAYMENT_METHODS.map((m) => [m.value, m.label])) as Record<ExpensePaymentMethod, string>;
const METHOD_ICON: Record<ExpensePaymentMethod, Icon> = { cash: Banknote, card: Wallet, bank_transfer: Landmark, instapay: Smartphone, vodafone_cash: Smartphone };
const monthStart = () => `${todayIso().slice(0, 8)}01`;
const PAGE_SIZE = 10;

type Period = "month" | "last_month" | "30d" | "custom";
function periodRange(p: Exclude<Period, "custom">): [string, string] {
  const today = todayIso();
  if (p === "month") return [monthStart(), today];
  if (p === "30d") return [addDaysIso(today, -29) ?? today, today];
  const lastPrev = addDaysIso(monthStart(), -1) ?? monthStart();
  return [`${lastPrev.slice(0, 8)}01`, lastPrev];
}
const dayDiff = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

const EXPORT_COLUMNS: ExportColumn<ExpenseRecord>[] = [
  { header: "Expense Number", value: (r) => r.expenseNumber, width: 16 },
  { header: "Date", value: (r) => r.expenseDate, type: "date" },
  { header: "Branch", value: (r) => r.branchName ?? "", width: 16 },
  { header: "Category", value: (r) => r.categoryName, width: 22 },
  { header: "Description", value: (r) => r.description, width: 36 },
  { header: "Amount (EGP)", value: (r) => r.amount, type: "money" },
  { header: "Payment Method", value: (r) => METHOD_LABEL[r.paymentMethod] ?? r.paymentMethod, width: 16 },
  { header: "Status", value: (r) => STATUS_META[r.status].label, width: 12 },
  { header: "Vendor", value: (r) => r.vendorName ?? "", width: 22 },
  { header: "Created By", value: (r) => r.createdByName ?? "", width: 20 },
];

/** Expenses: KPIs, spending analytics, a filter toolbar and the expense table for one branch. Totals count PAID expenses only. */
export default function ExpensesPage() {
  const access = useExpenseAccess();
  const { branchId, branches, setBranchId } = useExpenseBranch();
  const [categories, setCategories] = useState<ExpenseCategoryItem[]>([]);
  const [rows, setRows] = useState<ExpenseRecord[] | null>(null);
  const [prevPaid, setPrevPaid] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fromRaw, setFrom] = useState(monthStart());
  const [toRaw, setTo] = useState(todayIso());
  const [status, setStatus] = useState<ExpenseStatus | "">("");
  const [categoryId, setCategoryId] = useState("");
  const [method, setMethod] = useState<ExpensePaymentMethod | "">("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<ExpenseRecord | null>(null);
  const from = isIsoDate(fromRaw) ? fromRaw : null;
  const to = isIsoDate(toRaw) ? toRaw : null;

  useEffect(() => {
    if (!access.view) return;
    void getReceptionModule().expenses.listCategories(true).then((r) => r.isOk && setCategories(r.value));
  }, [access.view]);

  const load = useCallback(async () => {
    if (!branchId || !access.view) return;
    setError(null);
    const filters = { branchId, categoryId: categoryId || null, paymentMethod: method || null, search };
    const r = await getReceptionModule().expenses.list({ ...filters, from, to, status: status || null });
    if (r.isOk) setRows(r.value); else { setRows([]); setError(translateErrorCode(r.error.code)); }
    // previous period of the same length with the same filters: the comparison comes from the same kind of records as the view
    setPrevPaid(null);
    if (from && to && (!status || status === "paid")) {
      const prevTo = addDaysIso(from, -1);
      const prevFrom = prevTo ? addDaysIso(prevTo, -dayDiff(from, to)) : null;
      if (prevFrom && prevTo) {
        const p = await getReceptionModule().expenses.list({ ...filters, from: prevFrom, to: prevTo, status: "paid" });
        if (p.isOk) setPrevPaid(p.value.reduce((a, x) => a + x.amount, 0));
      }
    }
  }, [branchId, access.view, from, to, status, categoryId, method, search]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => setPage(1), [branchId, fromRaw, toRaw, status, categoryId, method, search]);

  const stats = useMemo(() => {
    const list = rows ?? [];
    const by = (s: ExpenseStatus) => list.filter((r) => r.status === s);
    const sum = (xs: ExpenseRecord[]) => xs.reduce((a, r) => a + r.amount, 0);
    const paid = by("paid");
    const byCat = new Map<string, number>();
    for (const r of paid) byCat.set(r.categoryName, (byCat.get(r.categoryName) ?? 0) + r.amount);
    const daily: { date: string; total: number }[] = [];
    if (from && to && dayDiff(from, to) <= 92) {
      const byDay = new Map<string, number>();
      for (const r of paid) byDay.set(r.expenseDate, (byDay.get(r.expenseDate) ?? 0) + r.amount);
      for (let d: string | null = from; d && d <= to; d = addDaysIso(d, 1)) daily.push({ date: d, total: byDay.get(d) ?? 0 });
    }
    return {
      paid: sum(paid), paidN: paid.length, approved: sum(by("approved")), approvedN: by("approved").length,
      pending: sum(by("pending")), pendingN: by("pending").length, categories: [...byCat.entries()].sort((a, b) => b[1] - a[1]), daily,
    };
  }, [rows, from, to]);

  // Export to Excel: every expense matching the current branch + filters + search (not just the 1,000 loaded for the view).
  // Each expense appears once, with its own amount and status; nothing is summed or recalculated.
  const excel = useExcelExport<ExpenseRecord>({
    page: "Expenses",
    columns: EXPORT_COLUMNS,
    fetchRows: async () => {
      if (!branchId) return { error: "No branch selected." };
      const r = await getReceptionModule().expenses.listAll({ branchId, from, to, status: status || null, categoryId: categoryId || null, paymentMethod: method || null, search });
      return r.isOk ? r.value : { error: translateErrorCode(r.error.code) };
    },
  });

  if (access.loading) return <SkeletonCardRow count={4} />;
  if (!access.view) return <NoAccess />;

  const period: Period = (["month", "last_month", "30d"] as const).find((p) => { const [a, b] = periodRange(p); return a === fromRaw && b === toRaw; }) ?? "custom";
  const filtersActive = !!(status || categoryId || method || search || fromRaw !== monthStart() || toRaw !== todayIso());
  const clearFilters = () => { setStatus(""); setCategoryId(""); setMethod(""); setSearch(""); setFrom(monthStart()); setTo(todayIso()); };
  const exportRows = (rows ?? []).map((r) => ({
    Number: r.expenseNumber, Date: formatDate(r.expenseDate), Category: r.categoryName, Description: r.description, Vendor: r.vendorName ?? "",
    Amount: r.amount, Method: METHOD_LABEL[r.paymentMethod] ?? r.paymentMethod, "Paid from": PAID_FROM_LABEL[r.paidFrom], Status: STATUS_META[r.status].label,
    "Created by": r.createdByName ?? "",
  }));
  const delta = prevPaid && prevPaid > 0 ? { percent: ((stats.paid - prevPaid) / prevPaid) * 100, label: "vs previous period", goodWhenUp: false } : null;
  const top = stats.categories[0];
  const pageRows = (rows ?? []).slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const branchName = branches.find((b) => b.id === branchId)?.name;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Expenses"
        subtitle={`Record, approve and track ${branchName ? `${branchName}'s` : "the branch's"} expenses. Totals count paid expenses only.`}
        action={
          <>
            <DropdownMenu
              items={[
                { label: "Export to Excel", icon: FileSpreadsheet, onSelect: () => void excel.run() },
                { label: "Export to CSV", icon: FileText, onSelect: () => exportToCsv(`expenses-${fromRaw}-to-${toRaw}.csv`, exportRows) },
              ]}
              trigger={({ toggle, open: o }) => (
                <Button variant="secondary" onClick={toggle} aria-expanded={o} disabled={!rows?.length} isLoading={excel.busy}>
                  <Download className="h-4 w-4" aria-hidden="true" /> Export
                </Button>
              )}
            />
            {access.create ? (
              <Link href="/expenses/new"><Button><Plus className="h-4 w-4" aria-hidden="true" /> New Expense</Button></Link>
            ) : null}
          </>
        }
      />
      <ExpensesTabs access={access} />

      {rows === null ? <SkeletonCardRow count={4} /> : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard label="Paid in this view" value={egp(stats.paid)} icon={Wallet} tone="neutral"
            caption={`${stats.paidN} expense${stats.paidN === 1 ? "" : "s"}`} delta={delta}
            trend={stats.daily.length > 1 ? stats.daily.map((d) => d.total) : null} trendColor="#4A5866" />
          <KpiCard label="Approved, not paid yet" value={egp(stats.approved)} icon={CheckCircle2} tone="info"
            caption={stats.approvedN ? `${stats.approvedN} ready to be paid` : "Nothing waiting for payment"} />
          <KpiCard label="Pending approval" value={egp(stats.pending)} icon={Hourglass} tone="warning"
            caption={stats.pendingN ? `${stats.pendingN} ${access.approve ? "awaiting your approval" : "awaiting approval"}` : "Nothing waiting"} />
          <KpiCard label="Top category" value={top ? egp(top[1]) : "—"} icon={PieChart} tone="neutral"
            caption={top ? `${top[0]} · ${Math.round((top[1] / Math.max(stats.paid, 1)) * 100)}% of paid` : "No paid expenses yet"} />
        </div>
      )}

      {rows && stats.paidN > 0 ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <section className="rounded-card border border-line bg-surface p-5 shadow-sm lg:col-span-2">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-ink">Paid expenses by day</h2>
                <p className="text-13 text-muted">{from && to ? `${formatDate(from)} – ${formatDate(to)}` : "Selected period"}</p>
              </div>
              <p className="text-right text-lg font-semibold tabular-nums text-ink">{egp(stats.paid)}</p>
            </div>
            {stats.daily.length > 1 ? <DailyBars points={stats.daily} format={egp} />
              : <p className="py-10 text-center text-sm text-muted">Choose a range of up to 3 months to see the daily trend.</p>}
          </section>
          <section className="rounded-card border border-line bg-surface p-5 shadow-sm">
            <h2 className="text-base font-semibold text-ink">Where the money went</h2>
            <p className="mb-4 text-13 text-muted">Paid expenses by category</p>
            <ul className="space-y-3.5">
              {stats.categories.slice(0, 6).map(([name, total], i) => {
                const pct = (total / Math.max(stats.paid, 1)) * 100;
                return (
                  <li key={name}>
                    <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                      <span className="truncate text-ink">{name}</span>
                      <span className="flex-shrink-0 tabular-nums text-ink-2"><span className="font-semibold text-ink">{egp(total)}</span> · {pct.toFixed(0)}%</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-pill bg-subtle">
                      <div className={`h-full rounded-pill ${i === 0 ? "bg-brand" : "bg-ink/70"}`} style={{ width: `${Math.max(pct, 2)}%` }} />
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </div>
      ) : null}

      <section className="rounded-card border border-line bg-surface shadow-sm" aria-label="Filters">
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-4">
          <SearchInput label="Search" placeholder="Search number, description or vendor…" value={search} onChange={(e) => setSearch(e.target.value)} className="w-full sm:w-80" />
          <div className="flex max-w-full overflow-x-auto rounded-control border border-line bg-surface-subtle p-0.5" role="group" aria-label="Period">
            {([["month", "This month"], ["last_month", "Last month"], ["30d", "Last 30 days"]] as const).map(([p, label]) => (
              <button key={p} type="button" aria-pressed={period === p}
                onClick={() => { const [a, b] = periodRange(p); setFrom(a); setTo(b); }}
                className={`whitespace-nowrap rounded-[6px] px-3 py-1.5 text-13 font-medium transition-colors ${period === p ? "bg-surface text-ink shadow-xs" : "text-muted hover:text-ink"}`}>
                {label}
              </button>
            ))}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-3">
            {filtersActive ? (
              <button type="button" onClick={clearFilters} className="text-13 font-medium text-brand hover:text-brand-hover">Clear filters</button>
            ) : null}
            {branches.length > 1 ? (
              <label className="flex items-center gap-2 text-13 font-medium text-ink-2">
                Branch
                <select aria-label="Branch" value={branchId ?? ""} onChange={(e) => setBranchId(e.target.value)} className="ui-field w-44 cursor-pointer pr-8">
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>
            ) : null}
            <ExportExcelButton page="Expenses" columns={EXPORT_COLUMNS} fetchRows={async () => []} exporter={excel} disabled={!rows?.length} />
          </div>
        </div>
        <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-[auto_auto_1fr_1fr_1fr] lg:items-start">
          <DateField label="From" testId="exp-list-from" value={fromRaw} onChange={setFrom} />
          <DateField label="To" testId="exp-list-to" value={toRaw} onChange={setTo} />
          <SelectField label="Status" value={status} onChange={(e) => setStatus(e.target.value as ExpenseStatus | "")}>
            <option value="">All statuses</option>
            {(Object.keys(STATUS_META) as ExpenseStatus[]).map((s) => <option key={s} value={s}>{STATUS_META[s].label}</option>)}
          </SelectField>
          <SelectField label="Category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
            <option value="">All categories</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}{c.isActive ? "" : " (inactive)"}</option>)}
          </SelectField>
          <SelectField label="Payment method" value={method} onChange={(e) => setMethod(e.target.value as ExpensePaymentMethod | "")}>
            <option value="">All methods</option>
            {EXPENSE_PAYMENT_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </SelectField>
        </div>
      </section>

      {error ? <EmptyState variant="error" message={error} actionLabel="Try again" onAction={() => void load()} /> : null}

      {rows === null ? null : rows.length === 0 && !error ? (
        <EmptyState message={filtersActive ? "No expenses match these filters." : "No expenses recorded in this period yet."}
          {...(filtersActive ? { actionLabel: "Clear filters", onAction: clearFilters } : {})} />
      ) : rows.length > 0 ? (
        <section className="overflow-hidden rounded-card border border-line bg-surface shadow-sm">
          <div className="border-b border-line px-5 py-4">
            <h2 className="text-base font-semibold text-ink">Expense records</h2>
            <p className="text-13 text-muted">{rows.length} in this view · select a row for details</p>
          </div>

          <div className="hidden overflow-x-auto md:block">
            <table className="ui-table min-w-[860px]" data-testid="expenses-table">
              <thead>
                <tr className="text-left">
                  <th className="px-5 py-3">Expense</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="num px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="w-12 px-3 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((r) => {
                  const MIcon = METHOD_ICON[r.paymentMethod] ?? Wallet;
                  return (
                    <tr key={r.id} className="cursor-pointer border-t border-line" onClick={() => setOpen(r)}>
                      <td className="max-w-[340px] px-5 py-3.5">
                        <button type="button" className="block max-w-full text-left" onClick={(ev) => { ev.stopPropagation(); setOpen(r); }}>
                          <span className="flex items-center gap-1.5 font-medium text-ink">
                            <span className="truncate">{r.description}</span>
                            {r.attachment ? <Paperclip className="h-3.5 w-3.5 flex-shrink-0 text-muted" aria-label="Invoice attached" /> : null}
                          </span>
                          <span className="mt-0.5 block truncate text-xs text-muted">
                            <span className="font-mono">{r.expenseNumber}</span>{r.vendorName ? ` · ${r.vendorName}` : ""}
                          </span>
                        </button>
                      </td>
                      <td className="px-4 py-3.5 text-ink-2">{r.categoryName}</td>
                      <td className="whitespace-nowrap px-4 py-3.5 tabular-nums text-ink-2">{formatDate(r.expenseDate)}</td>
                      <td className="px-4 py-3.5">
                        <span className="flex items-center gap-2.5">
                          <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-control bg-subtle"><MIcon className="h-3.5 w-3.5 text-ink-2" aria-hidden="true" /></span>
                          <span className="leading-tight">
                            <span className="block whitespace-nowrap text-ink">{METHOD_LABEL[r.paymentMethod] ?? r.paymentMethod}</span>
                            <span className="block whitespace-nowrap text-xs text-muted">{PAID_FROM_LABEL[r.paidFrom]}</span>
                          </span>
                        </span>
                      </td>
                      <td className="num whitespace-nowrap px-4 py-3.5 font-semibold text-ink">{egp(r.amount)}</td>
                      <td className="px-4 py-3.5"><StatusBadge label={STATUS_META[r.status].label} tone={STATUS_META[r.status].tone} /></td>
                      <td className="px-3 py-3.5" onClick={(ev) => ev.stopPropagation()}>
                        <DropdownMenu
                          items={[
                            { label: "View details", icon: Eye, onSelect: () => setOpen(r) },
                            { label: "Open full record", icon: ExternalLink, href: `/expenses/${r.id}` },
                          ]}
                          trigger={({ toggle, open: o }) => (
                            <button type="button" onClick={toggle} aria-expanded={o} aria-haspopup="menu" aria-label={`Actions for ${r.expenseNumber}`}
                              className="flex h-8 w-8 items-center justify-center rounded-control text-muted hover:bg-subtle hover:text-ink">
                              <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                            </button>
                          )}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <ul className="divide-y divide-line md:hidden">
            {pageRows.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setOpen(r)} className="flex w-full items-start gap-3 px-4 py-3.5 text-left active:bg-surface-subtle">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">{r.description}</span>
                    <span className="mt-0.5 block truncate text-xs text-muted">{r.categoryName} · {formatDate(r.expenseDate)}</span>
                    <span className="mt-2 block"><StatusBadge label={STATUS_META[r.status].label} tone={STATUS_META[r.status].tone} /></span>
                  </span>
                  <span className="flex-shrink-0 text-right">
                    <span className="block text-sm font-semibold tabular-nums text-ink">{egp(r.amount)}</span>
                    <span className="mt-0.5 block text-xs text-muted">{METHOD_LABEL[r.paymentMethod]}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <Pagination page={page} pageSize={PAGE_SIZE} total={rows.length} onPage={setPage} noun="expenses" />
        </section>
      ) : null}

      <ExpenseDrawer expense={open} access={access} onClose={() => setOpen(null)} onChanged={(u) => { setOpen(u); void load(); }} />
    </div>
  );
}
