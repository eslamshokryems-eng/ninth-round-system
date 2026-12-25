"use client";

import { useEffect, useState, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { useAuthStore } from "../auth/store";
import { MemberAnnouncementsProvider, useMemberAnnouncements } from "../announcements/member-announcements";
import { Button } from "../../components/ui/button";
import { Bell, Home, Trophy, BarChart3, UserRound } from "../../components/ui/icons";
import { copy } from "./copy";
import { Hero } from "./hero";
import { MemberDataProvider, useMemberData } from "./member-data";
import { LINK_CLASS, Loading, Skeleton } from "./parts";
import { hasOldData, useGroupValue } from "./use-query";

const TABS = [
  { href: "/my-challenges", label: copy.tabs.home, Icon: Home },
  { href: "/compete", label: copy.tabs.compete, Icon: Trophy },
  { href: "/rank", label: copy.tabs.rank, Icon: BarChart3 },
  { href: "/me", label: copy.tabs.me, Icon: UserRound },
] as const;

/**
 * The athlete area's shell and auth guard. Deliberately not the staff shell.
 *
 * The guard is a routing convenience, not the security boundary: every screen
 * reads through the same row-level policies as any other client.
 */
export function AthleteShell({ children }: { children: ReactNode }) {
  const status = useAuthStore((state) => state.status);
  const profileId = useAuthStore((state) => state.profileId);
  const role = useAuthStore((state) => state.role);
  const router = useRouter();
  const pathname = usePathname();

  // Dialogs render at the end of <body> and iPhone shows <html> when a page is pulled past its edge, so both need the
  // theme too. Removed on the way out: the staff pages are light.
  useEffect(() => {
    document.documentElement.dataset.theme = "athlete";
    return () => {
      delete document.documentElement.dataset.theme;
    };
  }, []);

  useEffect(() => {
    if (status === "signedOut") router.replace("/login");
  }, [status, router]);

  if (status !== "signedIn") {
    return (
      // The server sends this frame, so the gym is on screen before any script has run.
      <>
        <Header />
        <main className="mx-auto max-w-[1080px] px-4">
          <Loading>
            {pathname === "/my-challenges" ? <Hero /> : <Skeleton className="mb-5 h-12 w-1/2" />}
            <Skeleton className="h-[236px]" />
          </Loading>
        </main>
        <TabBar />
      </>
    );
  }

  return (
    <MemberAnnouncementsProvider enabled={role === "member"}>
      {/* Keyed by person: signing in as somebody else must not show the previous member's data. */}
      <MemberDataProvider key={profileId}>
        <Header />
        <main className="mx-auto max-w-[1080px] px-4 pb-[calc(104px+env(safe-area-inset-bottom))]">
          <StaleNotice />
          {children}
        </main>
        <TabBar />
      </MemberDataProvider>
    </MemberAnnouncementsProvider>
  );
}

function Header() {
  const role = useAuthStore((state) => state.role);
  return (
    // Home slides its photo under this bar, hence the layer and no background.
    <header className="relative z-10 mx-auto flex h-[72px] max-w-[1080px] items-center justify-between gap-3 px-4">
      <Link href="/my-challenges" className="flex min-h-11 items-center gap-2.5 font-display text-xl uppercase">
        <Image src="/emblem-red.png" alt="" width={34} height={34} />
        {copy.appName}
      </Link>
      <div className="flex items-center gap-3">
        {role && role !== "member" ? (
          <a href="/dashboard" className={LINK_CLASS}>
            {copy.staffArea}
          </a>
        ) : null}
        {role === "member" ? <NotificationsBell /> : null}
      </div>
    </header>
  );
}

function NotificationsBell() {
  const { unreadCount } = useMemberAnnouncements();
  return (
    <Link href="/my-notifications" aria-label={copy.notifications(unreadCount)} className="relative -me-2.5 flex h-11 w-11 items-center justify-center rounded-[10px]">
      <Bell className="h-6 w-6" aria-hidden="true" />
      {unreadCount > 0 ? (
        <span data-testid="unread-count" className="absolute end-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-pill bg-brand px-1 text-[11px] font-semibold text-white">
          {unreadCount > 9 ? "9+" : unreadCount}
        </span>
      ) : null}
    </Link>
  );
}

function TabBar() {
  const pathname = usePathname() ?? "";
  return (
    <nav aria-label={copy.nav} className="fixed inset-x-0 bottom-0 z-20 flex justify-center border-t border-line bg-bg pb-[env(safe-area-inset-bottom)]">
      {TABS.map(({ href, label, Icon }) => {
        // A competition's own page belongs to Compete.
        const isInside = href === "/compete" && pathname.startsWith("/my-challenges/");
        const isActive = pathname === href || isInside;
        return (
          <Link
            key={href}
            href={href}
            aria-current={pathname === href ? "page" : isInside ? "true" : undefined}
            className={`flex min-h-[62px] max-w-[180px] flex-1 flex-col items-center justify-center gap-1 border-t-[3px] text-[13px] ${isActive ? "border-brand font-semibold text-ink" : "border-transparent text-ink-2"}`}
          >
            <Icon className="h-6 w-6" aria-hidden="true" />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/** Old data stays on screen when a refresh fails; this says that it is old. */
function StaleNotice() {
  const { group, refresh } = useMemberData();
  const { items, hasFailed, reload } = useMemberAnnouncements();
  const [isOffline, setIsOffline] = useState(false);
  useEffect(() => {
    const update = () => setIsOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  const isStale = useGroupValue(group, () => hasOldData(group)) || (hasFailed && items !== null);
  if (!isOffline && !isStale) return null;
  return (
    <div role="status" className="relative z-10 mb-4 flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-line-strong bg-subtle px-4 py-1.5">
      <span className="py-2">{isOffline ? copy.offline : copy.stale}</span>
      {isOffline ? null : (
        <Button variant="secondary" size="lg" onClick={() => void Promise.all([refresh(), items === null ? null : reload()])}>
          {copy.retry}
        </Button>
      )}
    </div>
  );
}
