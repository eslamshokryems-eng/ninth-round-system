"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { MemberAnnouncement } from "@9thround/challenges";
import { getChallengesModule } from "../../lib/composition-root";

const REFRESH_MS = 60_000;

interface MemberAnnouncementsState {
  /** Null until the first load has finished. */
  items: MemberAnnouncement[] | null;
  hasFailed: boolean;
  unreadCount: number;
  reload: () => Promise<void>;
  markRead: (ids: string[]) => Promise<void>;
}

const Context = createContext<MemberAnnouncementsState | null>(null);

/** The signed-in member's messages, shared by the bell, the home page and the notifications page. */
export function MemberAnnouncementsProvider({ enabled, children }: { enabled: boolean; children: ReactNode }) {
  const [items, setItems] = useState<MemberAnnouncement[] | null>(null);
  const [hasFailed, setHasFailed] = useState(false);

  const reload = useCallback(async () => {
    const result = await getChallengesModule().announcements.listOwn();
    setHasFailed(result.isErr);
    if (result.isOk) setItems(result.value);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    void reload();
    const refresh = () => {
      if (document.visibilityState === "visible") void reload();
    };
    const timer = setInterval(refresh, REFRESH_MS);
    // Coming back to the app on a phone: show what arrived meanwhile.
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, reload]);

  const markRead = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return;
    const result = await getChallengesModule().announcements.markRead(ids);
    if (result.isErr) return;
    setItems((current) => current?.map((item) => (ids.includes(item.id) ? { ...item, isRead: true } : item)) ?? null);
  }, []);

  const value = useMemo(
    () => ({ items, hasFailed, unreadCount: items?.filter((item) => !item.isRead).length ?? 0, reload, markRead }),
    [items, hasFailed, reload, markRead],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useMemberAnnouncements(): MemberAnnouncementsState {
  const value = useContext(Context);
  if (!value) throw new Error("useMemberAnnouncements must be used inside MemberAnnouncementsProvider");
  return value;
}
