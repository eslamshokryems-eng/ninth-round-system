"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useAuthStore } from "../auth/store";
import { Wifi, WifiOff, RefreshCw } from "../../components/ui/icons";
import { useSmartCoach } from "./smart-coach-context";
import { formatTime } from "./format";
import type { FeedConnection } from "./use-station-feed";

const CONNECTION: Record<FeedConnection, { label: string; cls: string; Icon: typeof Wifi }> = {
  live: { label: "Live", cls: "bg-success/15 text-success", Icon: Wifi },
  connecting: { label: "Connecting…", cls: "bg-white/10 text-white/80", Icon: RefreshCw },
  reconnecting: { label: "Reconnecting…", cls: "bg-warning/20 text-warning", Icon: RefreshCw },
  offline: { label: "Offline", cls: "bg-danger/20 text-white", Icon: WifiOff },
};

export function ConnectionBadge({ connection }: { connection: FeedConnection }) {
  const c = CONNECTION[connection];
  return (
    <span role="status" aria-live="polite" className={`inline-flex items-center gap-1.5 rounded-pill px-2.5 py-1 text-xs font-semibold ${c.cls}`}>
      <c.Icon className={`h-3.5 w-3.5 ${connection === "connecting" || connection === "reconnecting" ? "animate-spin" : ""}`} aria-hidden="true" />
      {c.label}
    </span>
  );
}

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 15_000);
    return () => window.clearInterval(t);
  }, []);
  return now;
}

/** The black 9th Round strip on top of every Smart Coach page: branch, time, who is signed in, shift, connection. */
export function StationBar() {
  const { snapshot, connection } = useSmartCoach();
  const fullName = useAuthStore((s) => s.fullName);
  const pathname = usePathname();
  const now = useNow();
  const tz = snapshot?.settings.timezone ?? "Africa/Cairo";
  const shift = snapshot?.myShift ?? null;

  const tabs = [
    { href: "/smart-coach", label: "Station", show: true },
    { href: "/smart-coach/shift", label: "Shift & handover", show: true },
    { href: "/smart-coach/manage", label: "Management", show: !!snapshot && (snapshot.can.viewReports || snapshot.can.manageShifts) },
    { href: "/smart-coach/devices", label: "Coach stations", show: !!snapshot && snapshot.can.manageDevices },
  ].filter((t) => t.show);
  const active = tabs.map((t) => t.href).filter((h) => pathname === h || (h !== "/smart-coach" && pathname?.startsWith(`${h}/`)))
    .sort((a, b) => b.length - a.length)[0] ?? (pathname?.startsWith("/smart-coach/members") ? "/smart-coach" : undefined);

  return (
    <div className="mb-6 overflow-hidden rounded-card bg-[#0b0b0d] text-white shadow-md">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
        <div className="flex items-center gap-3">
          <Image src="/emblem-red.png" alt="" width={30} height={31} className="h-8 w-auto" />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#ff3b45]">9th Round · Smart Coach</p>
            <p className="text-lg font-semibold leading-tight">{snapshot?.branch?.name ?? "Coach Station"}</p>
          </div>
        </div>
        <div className="text-sm text-white/80">
          <p className="font-semibold tabular-nums text-white">{formatTime(now.toISOString(), tz)}</p>
          <p className="text-xs">{now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", timeZone: tz })}</p>
        </div>
        <div className="text-sm">
          <p className="text-xs text-white/60">Signed in</p>
          <p className="font-semibold">{fullName ?? "—"}</p>
        </div>
        <div className="text-sm">
          <p className="text-xs text-white/60">Shift</p>
          {shift ? (
            <p className="font-semibold text-success">On shift since {formatTime(shift.startedAt, tz)}{shift.stationName ? ` · ${shift.stationName}` : ""}</p>
          ) : (
            <p className="font-semibold text-white/80">Not on shift</p>
          )}
        </div>
        <div className="ml-auto"><ConnectionBadge connection={connection} /></div>
      </div>
      <nav aria-label="Smart Coach" className="flex gap-1 overflow-x-auto border-t border-white/10 px-3">
        {tabs.map((t) => (
          <Link key={t.href} href={t.href} aria-current={t.href === active ? "page" : undefined}
            className={`whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
              t.href === active ? "border-[#ff3b45] text-white" : "border-transparent text-white/60 hover:text-white"}`}>
            {t.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
