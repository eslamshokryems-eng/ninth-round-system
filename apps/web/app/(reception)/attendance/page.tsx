"use client";

import { PageHeader } from "../../../src/components/ui/page-header";
import { AttendanceTab } from "../hr/attendance-tab";

/**
 * Employee attendance (clock in / out at the branch location) as its own page, so a coach — whose menu is only Smart
 * Coach and this — keeps the clock-in they had before Smart Coach. HR attendance is separate from Smart Coach shifts:
 * starting a coach shift never clocks anyone in (decision 2026-12-21).
 */
export default function AttendancePage() {
  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader title="My Attendance" subtitle="Clock in and out at the branch. This is separate from your Smart Coach shift." />
      <AttendanceTab />
    </div>
  );
}
