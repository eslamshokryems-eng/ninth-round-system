"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { useAuthStore } from "../../src/features/auth/store";
import { getIdentityModule } from "../../src/lib/composition-root";
import { Button } from "../../src/components/ui/button";
import { Bell } from "../../src/components/ui/icons";
import { MemberAnnouncementsProvider, useMemberAnnouncements } from "../../src/features/announcements/member-announcements";

/**
 * The athlete area's shell and auth guard.
 *
 * Deliberately NOT the Reception shell: this is the one part of the web app
 * a `member` account reaches, so it gets a plain header and no staff
 * navigation at all rather than a sidebar with everything filtered out.
 *
 * As with the Reception layout, this guard is a routing convenience, not
 * the security boundary. Every screen under it reads through the same
 * row-level policies as any other client, so a staff member who navigates
 * here sees only what those policies give them, and a member who tries a
 * Reception URL is refused by the database regardless of what this
 * component renders.
 */
export default function MemberLayout({ children }: { children: ReactNode }) {
  const status = useAuthStore((state) => state.status);
  const role = useAuthStore((state) => state.role);
  const fullName = useAuthStore((state) => state.fullName);
  const router = useRouter();

  useEffect(() => {
    if (status === "signedOut") {
      router.replace("/login");
    }
  }, [status, router]);

  if (status === "hydrating") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-bg">
        <p className="text-sm text-muted">Loading…</p>
      </div>
    );
  }

  if (status === "signedOut") return null;

  return (
    <MemberAnnouncementsProvider enabled={role === "member"}>
    <div className="min-h-screen bg-bg">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-4">
          <div className="flex items-center gap-3">
            <Link href="/my-challenges" aria-label="Home">
              <Image src="/emblem-red.png" alt="9th Round" width={32} height={32} />
            </Link>
            <div>
              <p className="text-sm font-semibold text-fg">9th Round</p>
              {fullName ? <p className="text-xs text-muted">{fullName}</p> : null}
            </div>
          </div>
          <div className="flex items-center gap-3">
            {role && role !== "member" ? (
              <a href="/dashboard" className="text-xs text-gold underline">
                Staff area
              </a>
            ) : null}
            {role === "member" ? <NotificationsBell /> : null}
            <Button
              variant="ghost"
              onClick={() => {
                void getIdentityModule().signOut();
              }}
            >
              Sign out
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-6">{children}</main>
    </div>
    </MemberAnnouncementsProvider>
  );
}

function NotificationsBell() {
  const { unreadCount } = useMemberAnnouncements();
  return (
    <Link
      href="/my-notifications"
      aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} new` : "Notifications"}
      className="relative flex h-10 w-10 items-center justify-center rounded-control text-ink-2 hover:bg-subtle"
    >
      <Bell className="h-5 w-5" aria-hidden="true" />
      {unreadCount > 0 ? (
        <span className="absolute right-0 top-0 flex h-[18px] min-w-[18px] items-center justify-center rounded-pill bg-brand px-1 text-[11px] font-bold text-white" data-testid="unread-count">
          {unreadCount > 9 ? "9+" : unreadCount}
        </span>
      ) : null}
    </Link>
  );
}
