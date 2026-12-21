"use client";

import type { ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useAuthStore } from "../../../src/features/auth/store";
import { getIdentityModule } from "../../../src/lib/composition-root";
import { usePermission } from "../../../src/lib/use-permission";
import { SmartCoachProvider, useSmartCoach } from "../../../src/features/smart-coach/smart-coach-context";
import { StationBar } from "../../../src/features/smart-coach/station-bar";
import { useIdleLock } from "../../../src/features/smart-coach/use-idle-lock";
import { Alert } from "../../../src/components/ui/alert";
import { Card } from "../../../src/components/ui/card";
import { Lock } from "../../../src/components/ui/icons";

/**
 * Smart Coach shell. Access is decided by the smart_coach.view permission (and re-checked by every database function).
 * The station locks itself after the branch's configured idle time by signing the coach out, so the next person on a
 * shared device always acts under their own account.
 */
export default function SmartCoachLayout({ children }: { children: ReactNode }) {
  const profileId = useAuthStore((s) => s.profileId);
  const role = useAuthStore((s) => s.role);
  const allowed = usePermission("smart_coach.view") || role === "super_admin";
  if (!profileId) return null;
  return allowed ? (
    <SmartCoachProvider>
      <SmartCoachShell>{children}</SmartCoachShell>
    </SmartCoachProvider>
  ) : (
    <NoAccessYet />
  );
}

/** usePermission is false while it loads, so wait a moment before showing "no access". */
function NoAccessYet() {
  return (
    <div className="mx-auto max-w-xl">
      <Card>
        <p className="font-semibold text-ink">Smart Coach</p>
        <p className="mt-1 text-sm text-muted">Checking access… If this stays, your account does not have Smart Coach access. A Super Admin can grant it from Permissions.</p>
      </Card>
    </div>
  );
}

function SmartCoachShell({ children }: { children: ReactNode }) {
  const router = useRouter();
  const setSignedOut = useAuthStore((s) => s.setSignedOut);
  const { snapshot, error, stationProblem, connection, lastSyncedAt } = useSmartCoach();
  const { secondsLeft } = useIdleLock(snapshot?.settings.inactivityLockMinutes ?? null, () => {
    void (async () => {
      await getIdentityModule().signOut();
      setSignedOut();
      router.replace("/login");
    })();
  });

  return (
    <div className="mx-auto max-w-[1400px]">
      <StationBar />
      {secondsLeft !== null ? (
        <Alert tone="warning" title={`Locking this station in ${secondsLeft}s`} className="mb-4">
          Tap anywhere to stay signed in. Saved notes and history are never affected.
        </Alert>
      ) : null}
      {stationProblem ? <Alert tone="warning" className="mb-4">{stationProblem}</Alert> : null}
      {(connection === "reconnecting" || connection === "offline") && snapshot ? (
        <Alert tone="warning" title={connection === "offline" ? "No connection" : "Reconnecting"} className="mb-4">
          New check-ins are not arriving. The list below is from {lastSyncedAt ? lastSyncedAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" }) : "earlier"} and may be out of date.
        </Alert>
      ) : null}
      {error && !snapshot ? (
        <Card className="flex items-start gap-3">
          <Lock className="mt-0.5 h-5 w-5 text-muted" aria-hidden="true" />
          <div>
            <p className="font-semibold text-ink">Smart Coach could not load</p>
            <p className="mt-1 text-sm text-muted">{error}</p>
          </div>
        </Card>
      ) : (
        children
      )}
    </div>
  );
}
