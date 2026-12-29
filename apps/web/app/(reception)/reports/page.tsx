"use client";

import { useState } from "react";
import { useAuthStore } from "../../../src/features/auth/store";
import { Card } from "../../../src/components/ui/card";
import { RevenueTab } from "./revenue-tab";
import { MembershipsTab } from "./memberships-tab";
import { SalesTab } from "./sales-tab";
import { GuestsTab } from "./guests-tab";
import { SourcesTab } from "./sources-tab";
import { TAB_LIST_CLASS, tabClass } from "../../../src/components/ui/tabs";

type Tab = "revenue" | "memberships" | "sales" | "guests" | "sources";

const TABS: { id: Tab; label: string }[] = [
  { id: "revenue", label: "Revenue" },
  { id: "memberships", label: "Memberships" },
  { id: "sales", label: "Sales" },
  { id: "guests", label: "Guests" },
  { id: "sources", label: "Members by source" },
];

/** Sales employees open Reports for their own sales by source only (members_by_source_report scopes it to them). */
const SALES_TABS = TABS.filter((t) => t.id === "sources");

/**
 * Reports — real data, date-range filtered, exportable to Excel. Branch
 * Manager/Super Admin only, matching every other financial page (Receipts,
 * Payroll, Dashboard's revenue cards) — Reports mixes membership revenue
 * and sales-team performance, both money-adjacent data Reception/Sales
 * Employee accounts don't see elsewhere either.
 */
export default function ReportsPage() {
  const role = useAuthStore((state) => state.role);
  const isSales = role === "sales_employee";
  const [tab, setTab] = useState<Tab>(isSales ? "sources" : "revenue");
  const tabs = isSales ? SALES_TABS : TABS;

  if (role !== "branch_manager" && role !== "super_admin" && !isSales) {
    return (
      <div className="mx-auto max-w-2xl">
        <Card>
          <p className="text-ink">Reports are only available to Branch Manager and Super Admin accounts.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl">
      <h1 className="mb-6 text-2xl font-semibold text-ink">Reports</h1>

      <div className={TAB_LIST_CLASS}>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={tabClass(tab === t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "revenue" && !isSales ? <RevenueTab /> : null}
      {tab === "memberships" && !isSales ? <MembershipsTab /> : null}
      {tab === "sales" && !isSales ? <SalesTab /> : null}
      {tab === "guests" && !isSales ? <GuestsTab /> : null}
      {tab === "sources" ? <SourcesTab /> : null}
    </div>
  );
}
