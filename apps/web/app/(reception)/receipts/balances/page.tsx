"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { MembershipBalance } from "@9thround/reception";
import { useAuthStore } from "../../../../src/features/auth/store";
import { getReceptionModule } from "../../../../src/lib/composition-root";
import { translateErrorCode } from "../../../../src/lib/translate-error";
import { formatDate } from "../../../../src/lib/dates";
import { Card } from "../../../../src/components/ui/card";
import { ExportExcelButton } from "../../../../src/components/ui/export-excel-button";
import type { ExportColumn } from "../../../../src/lib/export-xlsx";

const EXPORT_COLUMNS: ExportColumn<MembershipBalance>[] = [
  { header: "Member Code", value: (b) => b.memberCode, width: 12 },
  { header: "Name", value: (b) => b.memberName, width: 28 },
  { header: "Phone", value: (b) => b.memberPhone, width: 16 },
  { header: "Receipt", value: (b) => b.receiptNumber, width: 16 },
  { header: "Final Price", value: (b) => b.finalPrice, width: 12 },
  { header: "Paid", value: (b) => b.paid, width: 12 },
  { header: "Balance Due", value: (b) => b.balance, width: 12 },
  { header: "Start Date", value: (b) => b.startDate, type: "date" },
  { header: "End Date", value: (b) => b.endDate, type: "date" },
  { header: "Sold By", value: (b) => b.soldByName ?? "", width: 20 },
];

/** Balances due (flexible sale form): every membership sold with part of the price still unpaid. Same audience as Payments / Receipts. */
export default function BalancesDuePage() {
  const role = useAuthStore((state) => state.role);
  const [rows, setRows] = useState<MembershipBalance[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      const result = await getReceptionModule().membershipBalances.listDue();
      setIsLoading(false);
      if (result.isErr) {
        setError(translateErrorCode(result.error.code));
        return;
      }
      setRows(result.value);
    })();
  }, []);

  const total = useMemo(() => rows.reduce((sum, r) => sum + r.balance, 0), [rows]);

  if (role !== "branch_manager" && role !== "super_admin") {
    return (
      <div className="mx-auto max-w-2xl">
        <Card>
          <p className="text-ink">Balances due is only available to Branch Manager and Super Admin accounts.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/receipts" className="text-sm text-muted hover:text-ink">
            ← Payments / Receipts
          </Link>
          <h1 className="text-2xl font-semibold text-ink">Balances Due</h1>
        </div>
        <ExportExcelButton page="Balances_Due" columns={EXPORT_COLUMNS} fetchRows={async () => rows} disabled={isLoading || rows.length === 0} />
      </div>

      <Card className="flex items-center justify-between">
        <span className="text-sm text-muted">{rows.length} membership{rows.length === 1 ? "" : "s"} with money due</span>
        <span className="text-lg font-semibold tabular-nums text-warning" data-testid="balances-total">
          {total.toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP
        </span>
      </Card>

      {error ? <p className="text-sm text-danger">{error}</p> : null}

      <Card className="overflow-x-auto p-0">
        <table className="ui-table w-full text-left text-sm">
          <thead className="bg-surface text-xs uppercase text-muted">
            <tr>
              <th className="px-4 py-3">Member</th>
              <th className="px-4 py-3">Receipt</th>
              <th className="px-4 py-3">Paid / Price</th>
              <th className="px-4 py-3">Balance</th>
              <th className="px-4 py-3">Period</th>
              <th className="px-4 py-3">Sold By</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td className="px-4 py-6 text-muted" colSpan={6}>
                  Loading…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td className="px-4 py-6 text-muted" colSpan={6}>
                  Nothing due. Every membership is fully paid.
                </td>
              </tr>
            ) : (
              rows.map((b) => (
                <tr key={b.membershipId} className="border-t border-line">
                  <td className="px-4 py-3">
                    <Link href={`/members/${b.memberId}`} className="font-medium text-ink hover:text-brand">
                      {b.memberName}
                    </Link>
                    <p className="text-xs text-muted">{b.memberPhone}</p>
                  </td>
                  <td className="px-4 py-3 text-muted">{b.receiptNumber}</td>
                  <td className="px-4 py-3 tabular-nums text-muted">
                    {b.paid.toLocaleString()} / {b.finalPrice.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-medium tabular-nums text-warning">{b.balance.toLocaleString()} EGP</td>
                  <td className="px-4 py-3 text-muted">
                    {formatDate(b.startDate)} → {formatDate(b.endDate)}
                  </td>
                  <td className="px-4 py-3 text-muted">{b.soldByName ?? "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
