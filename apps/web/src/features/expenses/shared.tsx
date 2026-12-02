"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { ExpenseStatus } from "@9thround/reception";
import { useAuthStore } from "../auth/store";
import { getIdentityModule, getReceptionModule } from "../../lib/composition-root";
import type { StatusTone } from "../../components/ui/status-badge";

export interface ExpenseAccess {
  loading: boolean;
  view: boolean;
  create: boolean;
  edit: boolean;
  approve: boolean;
  cancel: boolean;
  manageCategories: boolean;
  revenue: boolean;
}
const KEYS = { view: "expenses.view", create: "expenses.create", edit: "expenses.edit", approve: "expenses.approve",
  cancel: "expenses.cancel", manageCategories: "expenses.manage_categories", revenue: "reports.view" } as const;

/** UI convenience only: every action is enforced again by the database functions (permission + branch). */
export function useExpenseAccess(): ExpenseAccess {
  const profileId = useAuthStore((s) => s.profileId);
  const [access, setAccess] = useState<ExpenseAccess>({ loading: true, view: false, create: false, edit: false, approve: false,
    cancel: false, manageCategories: false, revenue: false });
  useEffect(() => {
    if (!profileId) return;
    let alive = true;
    void (async () => {
      const entries = await Promise.all(Object.entries(KEYS).map(async ([k, key]) => {
        const r = await getIdentityModule().checkPermission.execute(key);
        return [k, r.isOk && r.value === true] as const;
      }));
      if (alive) setAccess({ loading: false, ...(Object.fromEntries(entries) as Omit<ExpenseAccess, "loading">) });
    })();
    return () => { alive = false; };
  }, [profileId]);
  return access;
}

const BRANCH_KEY = "expenses.branch";
/** Staff work in their own branch; a Super Admin (no branch) picks one, remembered on this device. */
export function useExpenseBranch() {
  const role = useAuthStore((s) => s.role);
  const ownBranch = useAuthStore((s) => s.branchId);
  const [branches, setBranches] = useState<{ id: string; name: string }[]>([]);
  const [picked, setPicked] = useState<string | null>(null);
  const canPick = role === "super_admin";
  useEffect(() => {
    if (!canPick) return;
    void (async () => {
      const r = await getReceptionModule().expenses.listBranches();
      if (!r.isOk) return;
      setBranches(r.value);
      let saved: string | null = null;
      try { saved = localStorage.getItem(BRANCH_KEY); } catch { /* storage unavailable */ }
      setPicked(r.value.some((b) => b.id === saved) ? saved : (ownBranch ?? r.value[0]?.id ?? null));
    })();
  }, [canPick, ownBranch]);
  const branchId = canPick ? picked : ownBranch;
  function setBranchId(id: string) {
    setPicked(id);
    try { localStorage.setItem(BRANCH_KEY, id); } catch { /* storage unavailable */ }
  }
  return { branchId, branches, canPick, setBranchId };
}

export function BranchPicker({ branchId, branches, onChange }: { branchId: string | null; branches: { id: string; name: string }[]; onChange: (id: string) => void }) {
  if (branches.length < 2) return null;
  return (
    <label className="flex items-center gap-2 text-sm text-muted">
      Branch
      <select aria-label="Branch" value={branchId ?? ""} onChange={(e) => onChange(e.target.value)}
        className="rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-sm text-ink focus:border-gold focus:outline-none">
        {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
    </label>
  );
}

export const STATUS_META: Record<ExpenseStatus, { label: string; tone: StatusTone }> = {
  pending: { label: "Pending", tone: "warning" },
  approved: { label: "Approved", tone: "info" },
  paid: { label: "Paid", tone: "success" },
  rejected: { label: "Rejected", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};

export const egp = (v: number) => `${v.toLocaleString("en-US", { maximumFractionDigits: 2 })} EGP`;

export function ExpensesTabs({ access }: { access: ExpenseAccess }) {
  const pathname = usePathname();
  const tabs = [
    { href: "/expenses", label: "Expenses", show: true },
    { href: "/expenses/reports", label: "Reports", show: true },
    { href: "/expenses/categories", label: "Categories", show: access.manageCategories },
  ].filter((t) => t.show);
  return (
    <nav className="flex gap-1 border-b border-white/5" aria-label="Expenses sections">
      {tabs.map((t) => {
        const active = t.href === "/expenses" ? pathname === "/expenses" : pathname?.startsWith(t.href);
        return (
          <Link key={t.href} href={t.href}
            className={`border-b-2 px-4 py-2.5 text-sm ${active ? "border-gold text-gold" : "border-transparent text-muted hover:text-ink"}`}>
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function NoAccess({ message = "You don't have access to expenses. Ask a Super Admin to grant the permission." }: { message?: string }) {
  return <div className="rounded-card border border-white/5 bg-surface p-6 text-sm text-muted">{message}</div>;
}
