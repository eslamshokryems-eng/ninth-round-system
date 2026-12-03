"use client";

import { useEffect, useState } from "react";
import { useAuthStore } from "../../features/auth/store";
import { getIdentityModule, getReceptionModule, getSalesModule } from "../../lib/composition-root";

/** Name of the branch the signed-in user works in (Super Admins without a branch see all branches). Read-only. */
export function useBranchName(): string | null {
  const branchId = useAuthStore((s) => s.branchId);
  const role = useAuthStore((s) => s.role);
  const [name, setName] = useState<string | null>(null);
  useEffect(() => {
    if (!branchId) { setName(role === "super_admin" ? "All branches" : null); return; }
    let alive = true;
    void getReceptionModule().expenses.listBranches().then((r) => {
      if (alive && r.isOk) setName(r.value.find((b) => b.id === branchId)?.name ?? null);
    });
    return () => { alive = false; };
  }, [branchId, role]);
  return name;
}

export interface ShellNotification { id: string; title: string; detail: string; href: string; tone: "warning" | "danger" | "info" }

/**
 * "Needs attention" items, built only from data the app already reads elsewhere (no new queries, nothing invented):
 * memberships expiring soon (Expiring page), overdue / today's follow-ups (Follow-ups page, sales roles only), and
 * expenses waiting for approval (only for users who may approve).
 */
export function useShellNotifications(): { items: ShellNotification[]; loading: boolean } {
  const branchId = useAuthStore((s) => s.branchId);
  const role = useAuthStore((s) => s.role);
  const profileId = useAuthStore((s) => s.profileId);
  const [items, setItems] = useState<ShellNotification[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!profileId || !role || role === "coach") { setLoading(false); return; }
    let alive = true;
    void (async () => {
      const out: ShellNotification[] = [];
      const jobs: Promise<void>[] = [];
      if (branchId) {
        jobs.push(getReceptionModule().listExpiringMemberships.execute(branchId).then((r) => {
          if (r.isOk && r.value.length) out.push({ id: "expiring", title: `${r.value.length} membership${r.value.length === 1 ? "" : "s"} expiring soon`, detail: "Follow up before they lapse", href: "/expiring", tone: "warning" });
        }));
      }
      if (role === "sales_employee" || role === "branch_manager" || role === "super_admin") {
        jobs.push(Promise.all([getSalesModule().listOverdueFollowups.execute(), getSalesModule().listTodaysFollowups.execute()]).then(([o, t]) => {
          if (o.isOk && o.value.length) out.push({ id: "overdue", title: `${o.value.length} overdue follow-up${o.value.length === 1 ? "" : "s"}`, detail: "Past their scheduled time", href: "/sales/followups", tone: "danger" });
          if (t.isOk && t.value.length) out.push({ id: "today", title: `${t.value.length} follow-up${t.value.length === 1 ? "" : "s"} due today`, detail: "Leads to contact today", href: "/sales/followups", tone: "info" });
        }));
      }
      if (branchId) {
        jobs.push(getIdentityModule().checkPermission.execute("expenses.approve").then(async (p) => {
          if (!(p.isOk && p.value)) return;
          const r = await getReceptionModule().expenses.list({ branchId, status: "pending" });
          if (r.isOk && r.value.length) out.push({ id: "expenses", title: `${r.value.length} expense${r.value.length === 1 ? "" : "s"} awaiting approval`, detail: "Review and approve or reject", href: "/expenses", tone: "warning" });
        }));
      }
      await Promise.allSettled(jobs);
      const order = ["overdue", "expenses", "today", "expiring"];
      if (alive) { setItems(out.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))); setLoading(false); }
    })();
    return () => { alive = false; };
  }, [branchId, role, profileId]);
  return { items, loading };
}
