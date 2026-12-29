"use client";

import { useCallback, useEffect, useState } from "react";
import type { GuestReportMonth, GuestTopHost } from "@9thround/reception";
import { useAuthStore } from "../../../src/features/auth/store";
import { getReceptionModule } from "../../../src/lib/composition-root";
import { translateErrorCode } from "../../../src/lib/translate-error";
import { exportToExcel } from "../../../src/lib/export-xlsx";
import { StatCard } from "../../../src/components/ui/stat-card";
import { Card } from "../../../src/components/ui/card";
import { Button } from "../../../src/components/ui/button";
import { DateRangePicker, type DateRange } from "../../../src/components/date-range-picker";
import { monthRange } from "../../../src/components/receipts-calendar";

const today = new Date();

function pct(part: number, whole: number): string {
  return whole > 0 ? `${Math.round((part / whole) * 100)}%` : "—";
}

/** Guests per month, conversion rate to members, top hosts (guest_visit_report / guest_top_hosts). */
export function GuestsTab() {
  const branchId = useAuthStore((state) => state.branchId);
  const [range, setRange] = useState<DateRange>(monthRange(today.getUTCFullYear(), today.getUTCMonth()));
  const [months, setMonths] = useState<GuestReportMonth[]>([]);
  const [hosts, setHosts] = useState<GuestTopHost[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!branchId) return;
    setIsLoading(true);
    setErrorMessage(null);
    const [m, h] = await Promise.all([
      getReceptionModule().guestVisits.report(branchId, range.startDate, range.endDate),
      getReceptionModule().guestVisits.topHosts(branchId, range.startDate, range.endDate),
    ]);
    setIsLoading(false);
    if (m.isErr) {
      setErrorMessage(translateErrorCode(m.error.code));
      return;
    }
    setMonths(m.value);
    setHosts(h.isOk ? h.value : []);
  }, [branchId, range]);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = months.reduce(
    (acc, m) => ({ visits: acc.visits + m.visits, guests: acc.guests + m.uniqueGuests, converted: acc.converted + m.converted }),
    { visits: 0, guests: 0, converted: 0 },
  );

  function handleExport() {
    exportToExcel(`guests-report-${range.startDate}-to-${range.endDate}.xlsx`, [
      {
        name: "By month",
        rows: months.map((m) => ({
          Month: m.month.slice(0, 7),
          Visits: m.visits,
          "Unique guests": m.uniqueGuests,
          "Member invites": m.invites,
          "Free trials": m.freeTrials,
          "Day passes": m.dayPasses,
          "Became members": m.converted,
          "Conversion rate": pct(m.converted, m.uniqueGuests),
        })),
      },
      {
        name: "Top hosts",
        rows: hosts.map((h) => ({ Host: h.hostName, Guests: h.guests, "Became members": h.converted })),
      },
    ]);
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <DateRangePicker value={range} onChange={setRange} />
        <Button variant="secondary" onClick={handleExport} disabled={months.length === 0}>
          Export to Excel
        </Button>
      </div>

      {isLoading ? (
        <p className="text-muted">Loading…</p>
      ) : errorMessage ? (
        <p className="text-danger">{errorMessage}</p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label="Guest visits" value={totals.visits} />
            <StatCard label="Unique guests" value={totals.guests} />
            <StatCard label="Became members" value={`${totals.converted} (${pct(totals.converted, totals.guests)})`} />
          </div>
          <Card>
            <h2 className="mb-3 text-sm font-semibold text-ink">By month</h2>
            {months.length === 0 ? (
              <p className="text-sm text-muted">No guest visits in this period.</p>
            ) : (
              <table className="ui-table w-full text-left text-sm">
                <thead className="text-xs uppercase text-muted">
                  <tr>
                    <th className="px-3 py-2">Month</th>
                    <th className="px-3 py-2">Visits</th>
                    <th className="px-3 py-2">Guests</th>
                    <th className="px-3 py-2">Invites / Trials / Day passes</th>
                    <th className="px-3 py-2">Became members</th>
                  </tr>
                </thead>
                <tbody>
                  {months.map((m) => (
                    <tr key={m.month} className="border-t border-line">
                      <td className="px-3 py-2">{m.month.slice(0, 7)}</td>
                      <td className="px-3 py-2 tabular-nums">{m.visits}</td>
                      <td className="px-3 py-2 tabular-nums">{m.uniqueGuests}</td>
                      <td className="px-3 py-2 tabular-nums">{m.invites} / {m.freeTrials} / {m.dayPasses}</td>
                      <td className="px-3 py-2 tabular-nums">{m.converted} ({pct(m.converted, m.uniqueGuests)})</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
          <Card>
            <h2 className="mb-3 text-sm font-semibold text-ink">Top hosts</h2>
            {hosts.length === 0 ? (
              <p className="text-sm text-muted">No member invites in this period.</p>
            ) : (
              <ul className="divide-y divide-line">
                {hosts.map((h) => (
                  <li key={h.hostMemberId} className="flex items-center justify-between py-2 text-sm">
                    <span className="font-medium text-ink">{h.hostName}</span>
                    <span className="text-muted">{h.guests} guests · {h.converted} joined</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
