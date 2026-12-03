"use client";

import { useState } from "react";
import { useAuthStore } from "../../../src/features/auth/store";
import { Card } from "../../../src/components/ui/card";
import { AttendanceTab } from "./attendance-tab";
import { ScheduleTab } from "./schedule-tab";
import { LeaveTab } from "./leave-tab";
import { PayrollTab } from "./payroll-tab";
import { EmployeesTab } from "./employees-tab";
import { TAB_LIST_CLASS, tabClass } from "../../../src/components/ui/tabs";

type Tab = "attendance" | "schedule" | "leave" | "payroll" | "employees";

const isAdmin = (role: string | null) => role === "branch_manager" || role === "super_admin";
/** coach/sales_employee never had a real reason to be here — the nav link is hidden for them too (reception-sidebar.tsx), this is the same defense-in-depth gate Reports already uses for direct-URL access. */
const CANNOT_VIEW_HR = new Set(["coach", "sales_employee"]);

const TABS: { id: Tab; label: string }[] = [
  { id: "attendance", label: "Attendance" },
  { id: "schedule", label: "Schedule" },
  { id: "leave", label: "Leave Requests" },
  { id: "payroll", label: "Payroll" },
  { id: "employees", label: "Employees" },
];

/** HR (attendance, schedule, leave, payroll, employees) — one page, tabbed, per docs/phase-1/15-reception-web-app.md §15.9. */
export default function HrPage() {
  const role = useAuthStore((state) => state.role);
  const [tab, setTab] = useState<Tab>("attendance");

  const visibleTabs = TABS.filter((t) => {
    if (t.id === "payroll") return role === "super_admin";
    if (t.id === "employees") return isAdmin(role);
    return true;
  });

  if (role && CANNOT_VIEW_HR.has(role)) {
    return (
      <div className="mx-auto max-w-2xl">
        <Card>
          <p className="text-ink">HR is not available for your account.</p>
        </Card>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="mb-6 text-2xl font-semibold text-ink">HR</h1>

      <div className={TAB_LIST_CLASS}>
        {visibleTabs.map((t) => (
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

      {tab === "attendance" ? <AttendanceTab /> : null}
      {tab === "schedule" ? <ScheduleTab /> : null}
      {tab === "leave" ? <LeaveTab /> : null}
      {tab === "payroll" && role === "super_admin" ? <PayrollTab /> : null}
      {tab === "employees" && isAdmin(role) ? <EmployeesTab /> : null}
    </div>
  );
}
