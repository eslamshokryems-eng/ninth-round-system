"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { useAuthStore } from "../../features/auth/store";
import { getIdentityModule } from "../../lib/composition-root";
import { useRoleNavItems } from "../reception-sidebar";
import { breadcrumbFor } from "./nav-meta";
import { CommandMenu } from "./command-menu";
import { useBranchName, useShellNotifications } from "./use-shell-data";
import { Avatar } from "../ui/avatar";
import { DropdownMenu } from "../ui/dropdown-menu";
import { useDismiss } from "../ui/use-dismiss";
import { Bell, Building2, ChevronDown, ChevronRight, LogOut, Menu, Search, UserCircle } from "../ui/icons";

const ROLE_LABEL: Record<string, string> = {
  super_admin: "Super Admin", branch_manager: "Branch Manager", reception: "Reception", sales_employee: "Sales", coach: "Coach",
};

/** Sticky top bar: breadcrumbs, quick find (Ctrl/⌘ K), branch context, notifications and the user menu. */
export function TopBar({ onOpenMenu }: { onOpenMenu: () => void }) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const items = useRoleNavItems();
  const fullName = useAuthStore((s) => s.fullName);
  const role = useAuthStore((s) => s.role);
  const setSignedOut = useAuthStore((s) => s.setSignedOut);
  const branchName = useBranchName();
  const [findOpen, setFindOpen] = useState(false);
  const trail = breadcrumbFor(pathname, (href) => items.find((i) => i.href === href)?.label);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setFindOpen(true); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function signOut() {
    await getIdentityModule().signOut();
    setSignedOut();
    router.replace("/login");
  }

  return (
    <header className="sticky top-0 z-30 flex h-16 flex-shrink-0 items-center gap-3 border-b border-line bg-surface/90 px-4 backdrop-blur sm:px-6 lg:px-8">
      <button type="button" onClick={onOpenMenu} aria-label="Open menu"
        className="flex h-9 w-9 items-center justify-center rounded-control text-ink-2 hover:bg-subtle lg:hidden">
        <Menu className="h-5 w-5" aria-hidden="true" />
      </button>
      <Link href="/dashboard" className="lg:hidden" aria-label="9th Round home">
        <Image src="/brand/logo-wordmark-on-light.png" alt="9th Round" width={104} height={32} priority className="h-auto w-[104px]" />
      </Link>

      <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center gap-1.5 text-13 lg:flex">
        {trail.map((c, i) => (
          <span key={`${c.label}-${i}`} className="flex min-w-0 items-center gap-1.5">
            {i > 0 ? <ChevronRight className="h-3.5 w-3.5 flex-shrink-0 text-line-strong" aria-hidden="true" /> : null}
            {c.href && i < trail.length - 1 ? (
              <Link href={c.href} className="truncate text-muted hover:text-ink">{c.label}</Link>
            ) : (
              <span className={`truncate ${i === trail.length - 1 ? "font-medium text-ink" : "text-muted"}`}>{c.label}</span>
            )}
          </span>
        ))}
      </nav>

      <div className="ml-auto flex items-center gap-2">
        <button type="button" onClick={() => setFindOpen(true)} aria-label="Quick find"
          className="hidden h-9 w-64 items-center gap-2 rounded-control border border-line bg-surface-subtle px-3 text-13 text-muted transition-colors hover:border-line-strong md:flex xl:w-72">
          <Search className="h-4 w-4" aria-hidden="true" />
          <span className="flex-1 text-left">Find a page or action…</span>
          <kbd className="rounded border border-line bg-surface px-1.5 text-2xs font-medium">Ctrl K</kbd>
        </button>
        <button type="button" onClick={() => setFindOpen(true)} aria-label="Quick find"
          className="flex h-9 w-9 items-center justify-center rounded-control text-ink-2 hover:bg-subtle md:hidden">
          <Search className="h-[18px] w-[18px]" aria-hidden="true" />
        </button>

        {branchName ? (
          <span className="hidden h-9 items-center gap-2 rounded-control border border-line px-3 text-13 font-medium text-ink-2 sm:flex" title="Branch you are working in">
            <Building2 className="h-4 w-4 text-muted" aria-hidden="true" />
            <span className="sr-only">Working in </span>{branchName}
          </span>
        ) : null}

        <NotificationsButton />

        <span className="mx-1 hidden h-6 w-px bg-line sm:block" aria-hidden="true" />
        <DropdownMenu
          width="w-60"
          header={
            <div>
              <p className="truncate text-sm font-semibold text-ink">{fullName ?? "—"}</p>
              <p className="text-xs text-muted">{ROLE_LABEL[role ?? ""] ?? role}{branchName ? ` · ${branchName}` : ""}</p>
            </div>
          }
          items={[
            { label: "My profile", icon: UserCircle, href: "/profile" },
            { label: "Logout", icon: LogOut, tone: "danger", onSelect: () => void signOut() },
          ]}
          trigger={({ toggle, open }) => (
            <button type="button" onClick={toggle} aria-expanded={open} aria-haspopup="menu" aria-label="Account menu"
              className="flex items-center gap-2.5 rounded-control py-1 pl-1 pr-2 hover:bg-subtle">
              <Avatar name={fullName} />
              <span className="hidden text-left leading-tight xl:block">
                <span className="block max-w-[140px] truncate text-13 font-semibold text-ink">{fullName ?? "—"}</span>
                <span className="block text-xs text-muted">{ROLE_LABEL[role ?? ""] ?? role}</span>
              </span>
              <ChevronDown className="hidden h-4 w-4 text-muted xl:block" aria-hidden="true" />
            </button>
          )}
        />
      </div>
      <CommandMenu open={findOpen} onClose={() => setFindOpen(false)} items={items} />
    </header>
  );
}

function NotificationsButton() {
  const { items, loading } = useShellNotifications();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, ref, close);
  const dot: Record<string, string> = { warning: "bg-warning", danger: "bg-danger", info: "bg-info" };
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="dialog"
        aria-label={items.length ? `Notifications, ${items.length} need attention` : "Notifications"}
        className="relative flex h-9 w-9 items-center justify-center rounded-control text-ink-2 hover:bg-subtle">
        <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
        {items.length ? (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-pill bg-brand px-1 text-[10px] font-bold text-white">{items.length}</span>
        ) : null}
      </button>
      {open ? (
        <div className="absolute right-0 top-full z-40 mt-2 w-[min(22rem,calc(100vw-2rem))] overflow-hidden rounded-control border border-line bg-surface shadow-lg" role="dialog" aria-label="Notifications">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <p className="text-sm font-semibold text-ink">Needs attention</p>
            <span className="text-xs text-muted">{loading ? "Checking…" : `${items.length} item${items.length === 1 ? "" : "s"}`}</span>
          </div>
          {items.length === 0 && !loading ? <p className="px-4 py-8 text-center text-sm text-muted">You&apos;re all caught up.</p> : null}
          <ul>
            {items.map((n) => (
              <li key={n.id}>
                <Link href={n.href} onClick={close} className="flex items-start gap-3 border-b border-line px-4 py-3 last:border-0 hover:bg-surface-subtle">
                  <span className={`mt-1.5 h-2 w-2 flex-shrink-0 rounded-full ${dot[n.tone]}`} aria-hidden="true" />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium text-ink">{n.title}</span>
                    <span className="block text-xs text-muted">{n.detail}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
