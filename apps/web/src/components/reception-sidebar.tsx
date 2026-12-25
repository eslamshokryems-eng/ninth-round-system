"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuthStore } from "../features/auth/store";
import { getIdentityModule } from "../lib/composition-root";
import { NAV_GROUPS, NAV_META } from "./app-shell/nav-meta";
import { PanelLeftClose, PanelLeftOpen } from "./ui/icons";

interface NavItem {
  href: string;
  label: string;
  icon?: () => JSX.Element;
}

const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Dashboard" },
  { href: "/members", label: "Members" },
  { href: "/members/new", label: "Add Member" },
  { href: "/memberships", label: "Memberships" },
  { href: "/expiring", label: "Expiring" },
  { href: "/trainers", label: "Trainers" },
  { href: "/challenges", label: "Competitions" },
  { href: "/hr", label: "HR" },
  { href: "/reports", label: "Reports" },
  { href: "/profile", label: "Profile" },
];

/**
 * Add Member requires entering price/discount (coach/sales_employee
 * shouldn't see membership pricing) and neither role can actually complete
 * it anyway — RLS only allows reception/branch_manager/super_admin to
 * insert members/memberships. HR has nothing either role needs and
 * exposes other employees' schedules/leave. Both pages also gate
 * themselves for direct-URL access (members/new/page.tsx, hr/page.tsx) —
 * this hides the link so neither role sees one they'd be turned away
 * from, same reasoning as CHECK_IN_NAV_ITEMS/OWNER_NAV_ITEMS above.
 */
const RESTRICTED_FOR_COACH_AND_SALES: ReadonlySet<string> = new Set(["/members/new", "/hr"]);

/**
 * Check-in-capable roles only — matches check_in_member()'s own RLS
 * exactly (20260806000006_check_ins.sql: reception/branch_manager/
 * super_admin; sales_employee is deliberately excluded from check-in).
 * Kept out of the base nav for the same reason OWNER_NAV_ITEMS is: a
 * sales_employee account should never see a link they'd be turned away
 * from.
 */
const CHECK_IN_NAV_ITEMS: NavItem[] = [
  { href: "/scan", label: "Scan Check-In" },
  { href: "/check-in-history", label: "Check-in History" },
];

/**
 * Sales/Leads CRM — sales_employee/branch_manager/super_admin only, matching
 * can_manage_leads() (supabase/migrations/20260821000001_sales_leads_crm.sql)
 * exactly. Plain reception/coach accounts never see this link.
 */
const SALES_NAV_ITEMS: NavItem[] = [{ href: "/sales", label: "Sales" }];


/**
 * Money-visibility items — only Branch Manager/Super Admin, same split as
 * the Dashboard's revenue cards and Payroll (docs/phase-1/15-reception-web-app.md
 * §15.9). Kept out of the base nav so Reception/Sales Employee accounts
 * never see a link they'd be turned away from.
 */
const OWNER_NAV_ITEMS: NavItem[] = [
  { href: "/receipts", label: "Payments / Receipts" },
  { href: "/performance", label: "Performance" },
  { href: "/staff", label: "Manage Staff" },
];

/**
 * Super Admin-only — matches the permission matrix exactly (view audit
 * logs / manage permissions are listed only under SUPER ADMIN, not
 * MANAGER — see docs/phase-1/17-audit-log-and-permissions.md). Kept out
 * of OWNER_NAV_ITEMS (branch_manager/super_admin) deliberately: a plain
 * branch_manager should never see these links, not just be denied at the
 * database if they somehow reach the page.
 */
const SUPER_ADMIN_NAV_ITEMS: NavItem[] = [
  { href: "/audit-log", label: "Audit Log" },
  { href: "/permissions", label: "Permissions" },
  { href: "/security", label: "Security" },
];

/**
 * Composes the nav for a role by additive tiers rather than a chain of
 * ternaries — each tier's membership matches a real RLS-enforced
 * capability boundary (check-in, money-visibility, super-admin-only), so
 * a new tier is one `if`, not a rewrite of nested branches.
 */
/**
 * Expenses — shown by PERMISSION (expenses.view), not by role: Super Admin and Branch Manager have it by default,
 * and a Super Admin can grant it to anyone else (e.g. one receptionist) from Permissions. Inserted after Reports.
 */
const EXPENSES_NAV_ITEM: NavItem = { href: "/expenses", label: "Expenses" };

function useCanViewExpenses(profileId: string | null): boolean {
  return usePermissionFlag(profileId, "expenses.view");
}

function usePermissionFlag(profileId: string | null, key: string): boolean {
  const [can, setCan] = useState(false);
  useEffect(() => {
    if (!profileId) { setCan(false); return; }
    let alive = true;
    void getIdentityModule().checkPermission.execute(key).then((r) => { if (alive) setCan(r.isOk && r.value === true); });
    return () => { alive = false; };
  }, [profileId, key]);
  return can;
}

/**
 * Smart Coach — shown by PERMISSION (smart_coach.view), like Expenses: coaches and Branch Managers have it by default,
 * Super Admin always, and it can be granted to anyone else from Permissions. Coaches see ONLY Smart Coach, their own
 * attendance (decision 2026-12-21) and Competitions (the designated coach is the only account that may record a
 * participant's result); (reception)/layout.tsx sends a coach on any other URL back to /smart-coach.
 */
const SMART_COACH_NAV_ITEM: NavItem = { href: "/smart-coach", label: "Smart Coach" };
const ATTENDANCE_NAV_ITEM: NavItem = { href: "/attendance", label: "My Attendance" };
const COMPETITIONS_NAV_ITEM: NavItem = { href: "/challenges", label: "Competitions" };
const COACH_NAV_ITEMS: NavItem[] = [SMART_COACH_NAV_ITEM, ATTENDANCE_NAV_ITEM, COMPETITIONS_NAV_ITEM];

function navItemsForRole(role: string | null): NavItem[] {
  if (role === "coach") return [...COACH_NAV_ITEMS];
  let items = [...NAV_ITEMS];
  if (role === "coach" || role === "sales_employee") {
    items = items.filter((item) => !RESTRICTED_FOR_COACH_AND_SALES.has(item.href));
  }
  // Inserted right after Dashboard — a fast-path daily action, not buried below Reports/Profile.
  if (role && role !== "sales_employee") items.splice(1, 0, ...CHECK_IN_NAV_ITEMS);
  if (role === "sales_employee" || role === "branch_manager" || role === "super_admin") {
    items.splice(1, 0, ...SALES_NAV_ITEMS);
  }
  if (role === "branch_manager" || role === "super_admin") items.push(...OWNER_NAV_ITEMS);
  if (role === "super_admin") items.push(...SUPER_ADMIN_NAV_ITEMS);
  return items;
}

/** The exact menu for the signed-in user: the role tiers above + the Expenses permission check. Shared by the sidebar and the command menu. */
export function useRoleNavItems(): NavItem[] {
  const role = useAuthStore((state) => state.role);
  const profileId = useAuthStore((state) => state.profileId);
  const canViewExpenses = useCanViewExpenses(profileId);
  const canViewSmartCoach = usePermissionFlag(profileId, "smart_coach.view");
  const items = navItemsForRole(role);
  if (role !== "coach" && canViewSmartCoach) {
    // Right after the front-desk items: it is a daily floor tool, not an admin screen.
    const lastFrontDesk = Math.max(items.findIndex((i) => i.href === "/check-in-history"), items.findIndex((i) => i.href === "/dashboard"));
    items.splice(lastFrontDesk + 1, 0, SMART_COACH_NAV_ITEM);
  }
  if (canViewExpenses) {
    const at = items.findIndex((i) => i.href === "/reports");
    items.splice(at >= 0 ? at + 1 : items.length, 0, EXPENSES_NAV_ITEM);
  }
  return items;
}

export interface ReceptionSidebarProps {
  /** "desktop" renders as the permanent `lg:`-and-up sidebar; "drawer" renders full-bleed for the mobile slide-out panel. Same nav/role logic either way — one component, no duplicated authorization list. */
  variant?: "desktop" | "drawer";
  /** Drawer only: closes the drawer after a nav link is tapped, so picking a page doesn't leave the panel open behind it. */
  onNavigate?: () => void;
  /** Desktop only: icon rail instead of the full sidebar. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

/** The web app's sidebar: grouped navigation with an icon for every item, collapsible to an icon rail on desktop. */
export function ReceptionSidebar({ variant = "desktop", onNavigate, collapsed = false, onToggleCollapsed }: ReceptionSidebarProps) {
  const pathname = usePathname();
  const items = useRoleNavItems();
  const rail = variant === "desktop" && collapsed;
  const groups = NAV_GROUPS.map((group) => ({ group, items: items.filter((i) => (NAV_META[i.href]?.group ?? "Account") === group) })).filter((g) => g.items.length);
  // the most specific menu item that matches the current page is the active one (so /members/new does not also light up /members)
  const active = items.map((i) => i.href).filter((h) => pathname === h || pathname?.startsWith(`${h}/`)).sort((x, y) => y.length - x.length)[0];

  return (
    <aside
      className={
        variant === "desktop"
          ? `hidden h-screen flex-shrink-0 flex-col border-r border-line bg-surface transition-[width] duration-200 lg:flex ${rail ? "w-[76px]" : "w-[264px]"}`
          : "flex h-full w-full flex-col bg-surface"
      }
    >
      <div className={`flex h-16 flex-shrink-0 items-center border-b border-line ${rail ? "justify-center px-2" : "px-5"}`}>
        {rail ? (
          <Image src="/emblem-red.png" alt="9th Round" width={30} height={31} priority />
        ) : (
          <Image src="/brand/logo-wordmark-on-light.png" alt="9th Round" width={124} height={38} priority className="h-auto w-[124px]" />
        )}
      </div>

      <nav className={`flex-1 overflow-y-auto py-4 ${rail ? "px-3" : "px-3"}`} aria-label="Main">
        {groups.map(({ group, items: groupItems }, gi) => (
          <div key={group} className={gi === 0 ? "" : rail ? "mt-3 border-t border-line pt-3" : "mt-5"}>
            {rail ? null : <p className="mb-1.5 px-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">{group}</p>}
            <div className="space-y-0.5">
              {groupItems.map((item) => {
                const isActive = item.href === active;
                const Icon = NAV_META[item.href]?.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => onNavigate?.()}
                    aria-current={isActive ? "page" : undefined}
                    title={rail ? item.label : undefined}
                    className={`group relative flex items-center rounded-control text-sm font-medium transition-colors ${
                      rail ? "h-10 justify-center" : "gap-3 px-3 py-2"
                    } ${isActive ? "bg-brand-soft text-brand" : "text-ink-2 hover:bg-subtle hover:text-ink"}`}
                  >
                    {isActive && !rail ? <span className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-brand" aria-hidden="true" /> : null}
                    {Icon ? <Icon className={`h-[18px] w-[18px] flex-shrink-0 ${isActive ? "text-brand" : "text-muted group-hover:text-ink-2"}`} aria-hidden="true" /> : null}
                    <span className={rail ? "sr-only" : "truncate"}>{item.label}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {variant === "desktop" && onToggleCollapsed ? (
        <div className={`border-t border-line py-3 ${rail ? "px-3" : "px-3"}`}>
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={rail ? "Expand sidebar" : "Collapse sidebar"}
            title={rail ? "Expand sidebar" : "Collapse sidebar"}
            className={`flex w-full items-center rounded-control py-2 text-13 font-medium text-muted transition-colors hover:bg-subtle hover:text-ink ${rail ? "justify-center" : "gap-3 px-3"}`}
          >
            {rail ? <PanelLeftOpen className="h-[18px] w-[18px]" aria-hidden="true" /> : <PanelLeftClose className="h-[18px] w-[18px]" aria-hidden="true" />}
            {rail ? null : "Collapse"}
          </button>
        </div>
      ) : null}
    </aside>
  );
}
