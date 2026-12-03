"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import type { ExpiringMembership, ExpiringMembershipExport } from "@9thround/reception";
import { useAuthStore } from "../../../src/features/auth/store";
import { getReceptionModule } from "../../../src/lib/composition-root";
import { formatDate } from "../../../src/lib/dates";
import { translateErrorCode } from "../../../src/lib/translate-error";
import { deriveMembershipStatus } from "../../../src/lib/membership-status";
import { usePermission } from "../../../src/lib/use-permission";
import { PageHeader } from "../../../src/components/ui/page-header";
import { ExportExcelButton } from "../../../src/components/ui/export-excel-button";
import type { ExportColumn } from "../../../src/lib/export-xlsx";

function daysRemaining(endDate: string): number {
  return Math.ceil((new Date(endDate).getTime() - Date.now()) / (1000 * 60 * 60 * 24));
}

const EXPORT_COLUMNS: ExportColumn<ExpiringMembershipExport>[] = [
  { header: "Member Code", value: (r) => r.memberCode, width: 12 },
  { header: "Member Name", value: (r) => r.memberFullName, width: 28 },
  { header: "Phone", value: (r) => r.memberPhone, width: 16 },
  { header: "Membership Type", value: (r) => r.membershipTypeName ?? "", width: 20 },
  { header: "Start Date", value: (r) => r.startDate, type: "date" },
  { header: "Expiry Date", value: (r) => r.endDate, type: "date" },
  { header: "Days Remaining", value: (r) => Math.max(daysRemaining(r.endDate), 0), type: "int", width: 15 },
  { header: "Membership Status", value: (r) => deriveMembershipStatus(r.status, r.endDate).text, width: 18 },
  { header: "Branch", value: (r) => r.branchName ?? "", width: 18 },
];

/** Expiring (Phase 5) — every active membership ending within 7 days, real data (matches the Dashboard's "Expiring This Week" count). */
export default function ExpiringPage() {
  const branchId = useAuthStore((state) => state.branchId);
  const [memberships, setMemberships] = useState<ExpiringMembership[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const role = useAuthStore((state) => state.role);
  const canExport = usePermission("memberships.view") && role !== "coach";

  async function fetchExportRows(): Promise<ExpiringMembershipExport[] | { error: string }> {
    if (!branchId) return { error: "No branch selected." };
    const result = await getReceptionModule().exportExpiringMemberships.execute(branchId);
    return result.isOk ? result.value : { error: translateErrorCode(result.error.code) };
  }

  const load = useCallback(async () => {
    if (!branchId) return;
    setIsLoading(true);
    setErrorMessage(null);
    const result = await getReceptionModule().listExpiringMemberships.execute(branchId);
    setIsLoading(false);
    if (result.isErr) {
      setErrorMessage("Could not load expiring memberships.");
      return;
    }
    setMemberships(result.value);
  }, [branchId]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Expiring This Week" subtitle="Active memberships ending in the next 7 days." />

      {!isLoading && !errorMessage ? (
        <div className="mb-3 flex items-center justify-between gap-3">
          <p className="text-13 text-ink-2" data-testid="expiring-count">
            {memberships.length >= 100
              ? "Showing the first 100 memberships · Export to Excel includes all of them"
              : `${memberships.length} membership${memberships.length === 1 ? "" : "s"}`}
          </p>
          {canExport ? <ExportExcelButton page="Expiring_Members" columns={EXPORT_COLUMNS} fetchRows={fetchExportRows} disabled={memberships.length === 0} /> : null}
        </div>
      ) : null}

      {isLoading ? (
        <p className="text-muted">Loading…</p>
      ) : errorMessage ? (
        <p className="text-danger">{errorMessage}</p>
      ) : memberships.length === 0 ? (
        <p className="text-muted">No memberships expiring in the next 7 days.</p>
      ) : (
        <div className="overflow-x-auto rounded-card border border-line bg-surface shadow-sm">
          <table className="ui-table w-full text-left text-sm">
            <thead className="bg-surface text-xs uppercase text-muted">
              <tr>
                <th className="px-4 py-3">Member</th>
                <th className="px-4 py-3">Membership #</th>
                <th className="px-4 py-3">Expires</th>
                <th className="px-4 py-3">Days Left</th>
                <th className="px-4 py-3">Action</th>
              </tr>
            </thead>
            <tbody>
              {memberships.map((membership) => {
                const remaining = daysRemaining(membership.endDate);
                return (
                  <tr key={membership.membershipId} className="border-t border-line">
                    <td className="px-4 py-3">
                      <p className="font-medium text-ink">{membership.memberFullName}</p>
                      <p className="text-xs text-muted">{membership.memberPhone}</p>
                    </td>
                    <td className="px-4 py-3 text-muted">{membership.membershipNumber}</td>
                    <td className="px-4 py-3 text-muted">{formatDate(membership.endDate)}</td>
                    <td className={`px-4 py-3 font-medium ${remaining <= 3 ? "text-danger" : "text-warning"}`}>
                      {remaining <= 0 ? "Today" : `${remaining} day${remaining === 1 ? "" : "s"}`}
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/members/${membership.memberId}?action=renew`} className="text-xs font-medium text-brand hover:text-brand-hover">
                        Renew
                      </Link>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
