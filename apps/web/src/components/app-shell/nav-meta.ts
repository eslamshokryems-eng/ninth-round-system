/**
 * Presentation-only metadata for the navigation: which visual group an item sits in and its icon.
 * WHICH items a role sees is decided elsewhere (reception-sidebar.tsx: navItemsForRole + the expenses.view check) and is
 * not changed here; this file only decides how those items are grouped and drawn.
 */
import {
  Activity, BarChart3, Briefcase, CalendarClock, CalendarDays, Dumbbell, History, IdCard, LayoutDashboard, Receipt, ScanLine, ScrollText,
  Clock, Shield, ShieldCheck, Target, TrendingUp, UserCircle, UserCog, UserPlus, Users, type Icon,
} from "../ui/icons";

export const NAV_GROUPS = ["Overview", "Front Desk", "Coaching", "Members", "Sales", "Finance", "Team", "Administration", "Account"] as const;
export type NavGroup = (typeof NAV_GROUPS)[number];

export const NAV_META: Record<string, { group: NavGroup; icon: Icon }> = {
  "/dashboard": { group: "Overview", icon: LayoutDashboard },
  "/scan": { group: "Front Desk", icon: ScanLine },
  "/check-in-history": { group: "Front Desk", icon: History },
  "/smart-coach": { group: "Coaching", icon: Activity },
  "/attendance": { group: "Account", icon: Clock },
  "/members": { group: "Members", icon: Users },
  "/members/new": { group: "Members", icon: UserPlus },
  "/memberships": { group: "Members", icon: IdCard },
  "/expiring": { group: "Members", icon: CalendarClock },
  "/sales": { group: "Sales", icon: TrendingUp },
  "/receipts": { group: "Finance", icon: CalendarDays },
  "/reports": { group: "Finance", icon: BarChart3 },
  "/expenses": { group: "Finance", icon: Receipt },
  "/trainers": { group: "Team", icon: Dumbbell },
  "/hr": { group: "Team", icon: Briefcase },
  "/performance": { group: "Team", icon: Target },
  "/staff": { group: "Team", icon: UserCog },
  "/audit-log": { group: "Administration", icon: ScrollText },
  "/permissions": { group: "Administration", icon: ShieldCheck },
  "/security": { group: "Administration", icon: Shield },
  "/profile": { group: "Account", icon: UserCircle },
};

/** Extra page names for breadcrumbs (pages that are not menu items). */
const SUB_PAGES: Record<string, string> = {
  "/expenses/new": "New expense",
  "/expenses/reports": "Reports",
  "/expenses/categories": "Categories",
  "/sales/leads": "Leads",
  "/sales/leads/new": "New lead",
  "/sales/followups": "Follow-ups",
  "/smart-coach/members": "Member training profile",
  "/smart-coach/shift": "Shift & handover",
  "/smart-coach/manage": "Management",
  "/smart-coach/devices": "Coach stations",
};

/** Breadcrumb trail for a path: group › menu item › sub page / record. */
export function breadcrumbFor(pathname: string, labelOf: (href: string) => string | undefined): { label: string; href?: string }[] {
  const items = Object.keys(NAV_META).sort((a, b) => b.length - a.length);
  const base = items.find((href) => pathname === href || pathname.startsWith(`${href}/`));
  if (!base) return [];
  const meta = NAV_META[base]!;
  const trail: { label: string; href?: string }[] = [{ label: meta.group }, { label: labelOf(base) ?? base.slice(1), href: base }];
  if (pathname !== base) {
    const sub = Object.keys(SUB_PAGES).sort((a, b) => b.length - a.length).find((p) => pathname === p || pathname.startsWith(`${p}/`));
    if (sub && sub !== base) trail.push({ label: SUB_PAGES[sub]!, href: sub });
    if (!sub || pathname !== sub) trail.push({ label: "Details" });
  }
  return trail;
}
