"use client";

import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import type { ReactNode } from "react";
import Image from "next/image";
import { useAuthStore } from "../../src/features/auth/store";
import { STAFF_ROLES } from "../../src/lib/staff-roles";
import { ReceptionSidebar } from "../../src/components/reception-sidebar";
import { getIdentityModule } from "../../src/lib/composition-root";
import { checkDeviceTrust } from "../../src/lib/device-verification-client";
import { DeviceVerificationScreen } from "./device-verification-screen";
import { AttendanceTab } from "./hr/attendance-tab";
import { TopBar } from "../../src/components/app-shell/top-bar";
import { ToastProvider } from "../../src/components/ui/toast";
import { X } from "../../src/components/ui/icons";

/**
 * The auth guard for every Reception screen (Phase 3): unauthenticated
 * users are sent to /login; an authenticated but non-staff account (a
 * `member`/`coach` who happens to sign in here) sees an explicit access
 * message rather than any Reception data — this is a UX nicety, not the
 * real security boundary, which is enforced by RLS at the database
 * regardless of what this layout does (see e.g.
 * supabase/migrations/20260806000002's "reception/branch_manager insert
 * members" policy).
 */
export default function ReceptionLayout({ children }: { children: ReactNode }) {
  const status = useAuthStore((state) => state.status);
  const role = useAuthStore((state) => state.role);
  const router = useRouter();
  const pathname = usePathname();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  useEffect(() => {
    try { setCollapsed(localStorage.getItem("ui.sidebar.collapsed") === "1"); } catch { /* storage unavailable */ }
  }, []);
  function toggleCollapsed() {
    setCollapsed((c) => {
      try { localStorage.setItem("ui.sidebar.collapsed", c ? "0" : "1"); } catch { /* storage unavailable */ }
      return !c;
    });
  }
  const [deviceStatus, setDeviceStatus] = useState<"checking" | "trusted" | "needs-verification" | "error">(
    "checking",
  );

  useEffect(() => {
    if (status === "signedOut") {
      router.replace("/login");
    }
  }, [status, router]);

  // Runs once per mount, right after a staff sign-in — checks the `td`
  // HttpOnly cookie (attached automatically by the browser, never read by
  // this client code) against this employee's own trusted_devices rows.
  // Login Verification + Trusted Device system: an app-layer gate, not an
  // RLS-level one — see the architecture review delivered earlier in this
  // session for why Supabase MFA doesn't fit and what this does and
  // doesn't protect against.
  useEffect(() => {
    if (status !== "signedIn" || !role || !STAFF_ROLES.has(role) || deviceStatus !== "checking") return;
    let isMounted = true;
    async function run() {
      const result = await checkDeviceTrust();
      if (!isMounted) return;
      if ("error" in result) {
        setDeviceStatus("error");
        return;
      }
      setDeviceStatus(result.trusted ? "trusted" : "needs-verification");
    }
    void run();
    return () => {
      isMounted = false;
    };
  }, [status, role, deviceStatus]);

  // Close the drawer whenever the route changes (e.g. via browser back/forward, not just a nav click).
  useEffect(() => {
    setIsDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!isDrawerOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setIsDrawerOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isDrawerOpen]);

  if (status === "hydrating") {
    return (
      <div className="flex h-screen items-center justify-center bg-bg">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand border-t-transparent" />
      </div>
    );
  }

  if (status === "signedOut") {
    return null;
  }

  if (!role || !STAFF_ROLES.has(role)) {
    return (
      <div className="flex h-screen items-center justify-center bg-bg px-4 text-center">
        <div>
          <p className="text-lg font-semibold text-ink">This account isn&apos;t authorized for Reception.</p>
          <p className="mt-2 text-sm text-muted">Sign in with a Reception, Branch Manager, or Super Admin account.</p>
        </div>
      </div>
    );
  }

  if (deviceStatus === "checking") {
    return (
      <div className="flex h-screen items-center justify-center bg-bg">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-brand border-t-transparent" />
      </div>
    );
  }

  if (deviceStatus === "needs-verification") {
    return <DeviceVerificationScreen onVerified={() => setDeviceStatus("trusted")} />;
  }

  if (deviceStatus === "error") {
    return (
      <div className="flex h-screen items-center justify-center bg-bg px-4 text-center">
        <div>
          <p className="text-lg font-semibold text-ink">Couldn&apos;t verify this device.</p>
          <p className="mt-2 text-sm text-muted">Check your connection and reload the page.</p>
        </div>
      </div>
    );
  }

  // Coach accounts get exactly one screen, no matter what URL they're on —
  // `children` (the actually-routed page) is deliberately never rendered
  // here, so there's no page to navigate to besides this one. Reuses
  // AttendanceTab as-is: it already shows only the self clock-in card to a
  // non-admin role, no separate "coach view" component to keep in sync.
  // A coach account is Check-In only — with one exception. The Challenges
  // module makes the participant's designated coach the ONLY account that
  // may record their result (submit_challenge_result() refuses anyone
  // else), so a coach who cannot reach /challenges cannot do the one job
  // the database reserves for them. They are admitted to those routes and
  // nothing else; every other Reception screen still resolves to the
  // check-in shell, and the database refuses the rest regardless.
  if (role === "coach" && !pathname?.startsWith("/challenges")) {
    return <CoachCheckInOnly />;
  }

  return (
    <ToastProvider>
      <div className="flex h-screen bg-bg">
        <ReceptionSidebar variant="desktop" collapsed={collapsed} onToggleCollapsed={toggleCollapsed} />

        {isDrawerOpen ? (
          <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
            <button
              type="button"
              aria-label="Dismiss navigation"
              onClick={() => setIsDrawerOpen(false)}
              className="absolute inset-0 bg-ink/40"
            />
            <div className="absolute inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-surface shadow-lg">
              <div className="absolute right-2 top-3 z-10">
                <button
                  type="button"
                  aria-label="Close menu"
                  onClick={() => setIsDrawerOpen(false)}
                  className="flex h-9 w-9 items-center justify-center rounded-control text-muted hover:bg-subtle hover:text-ink"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              <div className="min-h-0 flex-1">
                <ReceptionSidebar variant="drawer" onNavigate={() => setIsDrawerOpen(false)} />
              </div>
            </div>
          </div>
        ) : null}

        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar onOpenMenu={() => setIsDrawerOpen(true)} />
          <main className="min-w-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</div>
          </main>
        </div>
      </div>
    </ToastProvider>
  );
}

/** The entirety of a coach account's experience of this app — see the role === "coach" branch above for why. */
function CoachCheckInOnly() {
  const router = useRouter();
  const fullName = useAuthStore((state) => state.fullName);
  const setSignedOut = useAuthStore((state) => state.setSignedOut);
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function handleSignOut() {
    setIsSigningOut(true);
    await getIdentityModule().signOut();
    setIsSigningOut(false);
    setSignedOut();
    router.replace("/login");
  }

  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <header className="flex items-center justify-between border-b border-line bg-surface px-4 py-3">
        <Image src="/brand/logo-wordmark-on-light.png" alt="9th Round" width={110} height={34} priority className="h-auto w-[110px]" />
        <button
          type="button"
          onClick={() => void handleSignOut()}
          disabled={isSigningOut}
          className="text-xs font-medium text-brand hover:text-brand-hover disabled:opacity-50"
        >
          {isSigningOut ? "Signing out…" : "Logout"}
        </button>
      </header>

      <main className="flex flex-1 flex-col items-center justify-center px-4 py-8">
        <div className="w-full max-w-md space-y-4">
          <div className="text-center">
            <h1 className="text-xl font-semibold text-ink">Check-In</h1>
            <p className="mt-1 text-sm text-muted">{fullName ?? "—"}</p>
          </div>
          <AttendanceTab />
          <a
            href="/challenges"
            className="block rounded-lg border border-gold/40 px-4 py-3 text-center text-sm font-medium text-gold hover:bg-gold/10"
          >
            Competitions — record your athletes&rsquo; results
          </a>
        </div>
      </main>
    </div>
  );
}
