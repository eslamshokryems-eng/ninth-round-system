"use client";

import { useCallback, useEffect, useState } from "react";
import { referralSourceLabel, sourceReportTotals, type ProgramType, type SourceReportRow } from "@9thround/reception";
import { useAuthStore } from "../../../src/features/auth/store";
import { getReceptionModule } from "../../../src/lib/composition-root";
import { translateErrorCode } from "../../../src/lib/translate-error";
import { exportToExcel } from "../../../src/lib/export-xlsx";
import { StatCard } from "../../../src/components/ui/stat-card";
import { Card } from "../../../src/components/ui/card";
import { Button } from "../../../src/components/ui/button";
import { SelectField } from "../../../src/components/ui/select-field";
import { DateRangePicker, type DateRange } from "../../../src/components/date-range-picker";
import { monthRange } from "../../../src/components/receipts-calendar";

const today = new Date();
const PROGRAMS: { value: ProgramType; label: string }[] = [
  { value: "ninth_round", label: "9th Round" },
  { value: "boxing", label: "Boxing" },
  { value: "kickboxing", label: "Kickboxing" },
  { value: "mma", label: "MMA" },
];

const egp = (n: number) => `${n.toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP`;

/**
 * Members by source (members_by_source_report): new members, memberships sold, sold value, average price, money
 * collected (same payments and dates as Payments / Receipts) and renewals after the first membership. The database
 * scopes it: branch manager = own branch, sales employee = own sales, super admin = this branch or all branches.
 */
export function SourcesTab() {
  const branchId = useAuthStore((state) => state.branchId);
  const role = useAuthStore((state) => state.role);
  const [range, setRange] = useState<DateRange>(monthRange(today.getUTCFullYear(), today.getUTCMonth()));
  const [program, setProgram] = useState<ProgramType | "">("");
  const [allBranches, setAllBranches] = useState(false);
  const [rows, setRows] = useState<SourceReportRow[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setErrorMessage(null);
    const result = await getReceptionModule().referralSources.report({
      from: range.startDate,
      to: range.endDate,
      branchId: role === "super_admin" && allBranches ? null : branchId,
      programType: program || null,
    });
    setIsLoading(false);
    if (result.isErr) {
      setErrorMessage(translateErrorCode(result.error.code));
      return;
    }
    setRows(result.value);
  }, [range, program, allBranches, branchId, role]);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = sourceReportTotals(rows);
  const bySource = [...new Set(rows.map((r) => r.source))]
    .map((source) => ({ source, ...sourceReportTotals(rows.filter((r) => r.source === source)) }))
    .sort((a, b) => b.collected - a.collected);

  function handleExport() {
    const line = (r: Omit<SourceReportRow, "month" | "source">) => ({
      "New members": r.newMembers,
      "Memberships sold": r.membershipsSold,
      "Sold value (EGP)": r.soldValue,
      "Average price (EGP)": r.averagePrice,
      "Collected (EGP)": r.collected,
      "Renewed after first": r.renewed,
      "Renewal rate %": r.renewalRate,
    });
    exportToExcel(`members-by-source-${range.startDate}-to-${range.endDate}.xlsx`, [
      { name: "By source", rows: bySource.map((r) => ({ Source: referralSourceLabel(r.source), ...line(r) })) },
      { name: "By month", rows: rows.map((r) => ({ Month: r.month.slice(0, 7), Source: referralSourceLabel(r.source), ...line(r) })) },
    ]);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-4">
          <DateRangePicker value={range} onChange={setRange} />
          <SelectField label="Program" value={program} onChange={(e) => setProgram(e.target.value as ProgramType | "")}>
            <option value="">All programs</option>
            {PROGRAMS.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </SelectField>
          {role === "super_admin" ? (
            <label className="flex items-center gap-2 pb-2 text-sm text-ink">
              <input type="checkbox" className="h-4 w-4 accent-gold" checked={allBranches} onChange={(e) => setAllBranches(e.target.checked)} />
              All branches
            </label>
          ) : null}
        </div>
        <Button variant="secondary" onClick={handleExport} disabled={rows.length === 0}>
          Export to Excel
        </Button>
      </div>
      {role === "sales_employee" ? <p className="text-sm text-muted">Showing the memberships you sold.</p> : null}

      {isLoading ? (
        <p className="text-muted">Loading…</p>
      ) : errorMessage ? (
        <p className="text-danger">{errorMessage}</p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-4">
            <StatCard label="New members" value={totals.newMembers} />
            <StatCard label="Sold value" value={egp(totals.soldValue)} />
            <StatCard label="Collected" value={egp(totals.collected)} />
            <StatCard label="Renewed after first" value={`${totals.renewed} (${totals.renewalRate}%)`} />
          </div>
          <Card className="overflow-x-auto">
            <h2 className="mb-3 text-sm font-semibold text-ink">By source</h2>
            {bySource.length === 0 ? (
              <p className="text-sm text-muted">No sales in this period.</p>
            ) : (
              <table className="ui-table w-full text-left text-sm" data-testid="sources-table">
                <thead className="text-xs uppercase text-muted">
                  <tr>
                    <th className="px-3 py-2">Source</th>
                    <th className="px-3 py-2">New members</th>
                    <th className="px-3 py-2">Sold</th>
                    <th className="px-3 py-2">Sold value</th>
                    <th className="px-3 py-2">Average price</th>
                    <th className="px-3 py-2">Collected</th>
                    <th className="px-3 py-2">Renewal rate</th>
                  </tr>
                </thead>
                <tbody>
                  {bySource.map((r) => (
                    <tr key={r.source} className="border-t border-line">
                      <td className="px-3 py-2 font-medium text-ink">{referralSourceLabel(r.source)}</td>
                      <td className="px-3 py-2 tabular-nums">{r.newMembers}</td>
                      <td className="px-3 py-2 tabular-nums">{r.membershipsSold}</td>
                      <td className="px-3 py-2 tabular-nums">{egp(r.soldValue)}</td>
                      <td className="px-3 py-2 tabular-nums">{egp(r.averagePrice)}</td>
                      <td className="px-3 py-2 tabular-nums">{egp(r.collected)}</td>
                      <td className="px-3 py-2 tabular-nums">
                        {r.renewed}/{r.newMembers} ({r.renewalRate}%)
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          <Card className="overflow-x-auto">
            <h2 className="mb-3 text-sm font-semibold text-ink">By month</h2>
            {rows.length === 0 ? (
              <p className="text-sm text-muted">Nothing in this period.</p>
            ) : (
              <table className="ui-table w-full text-left text-sm">
                <thead className="text-xs uppercase text-muted">
                  <tr>
                    <th className="px-3 py-2">Month</th>
                    <th className="px-3 py-2">Source</th>
                    <th className="px-3 py-2">New members</th>
                    <th className="px-3 py-2">Sold value</th>
                    <th className="px-3 py-2">Collected</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={`${r.month}-${r.source}`} className="border-t border-line">
                      <td className="px-3 py-2">{r.month.slice(0, 7)}</td>
                      <td className="px-3 py-2">{referralSourceLabel(r.source)}</td>
                      <td className="px-3 py-2 tabular-nums">{r.newMembers}</td>
                      <td className="px-3 py-2 tabular-nums">{egp(r.soldValue)}</td>
                      <td className="px-3 py-2 tabular-nums">{egp(r.collected)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
