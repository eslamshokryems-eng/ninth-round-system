"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { mergeCheckInCard, type StationSnapshot } from "@9thround/coaching";
import { getCoachingModule, getSupabaseClient } from "../../lib/composition-root";
import { translateErrorCode } from "../../lib/translate-error";
import { readPairedStation } from "./station-device";

/**
 * live          subscribed to new check-ins and the list was loaded after the subscription started
 * connecting    first load / first subscription in progress
 * reconnecting  the realtime connection dropped; the list is from `lastSyncedAt` and is marked as possibly out of date
 * offline       the browser reports no network
 */
export type FeedConnection = "connecting" | "live" | "reconnecting" | "offline";

const RESYNC_EVERY_MS = 60_000;
const HEARTBEAT_EVERY_MS = 60_000;

/**
 * The Coach Station's data: one snapshot from sc_station_snapshot(), then every new check-in of the branch pushed by
 * Supabase Realtime (INSERT on check_ins, filtered to the branch; RLS still applies per subscriber). Each event is
 * turned into a card with sc_get_check_in_card() and merged by check-in id, so a repeated or late event never
 * duplicates a row. After any reconnection the whole snapshot is reloaded before the feed is shown as live again, and
 * a quiet resync runs every minute so alerts and notes written on another device show up too.
 */
export function useStationFeed() {
  const [snapshot, setSnapshot] = useState<StationSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [connection, setConnection] = useState<FeedConnection>("connecting");
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [stationProblem, setStationProblem] = useState<string | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const subscribedRef = useRef(false);
  const aliveRef = useRef(true);
  const branchRef = useRef<string | null>(null);

  const load = useCallback(async () => {
    const station = readPairedStation();
    const result = await getCoachingModule().repo.stationSnapshot({ stationId: station?.stationId ?? null });
    if (!aliveRef.current) return null;
    if (result.isErr) {
      setError(translateErrorCode(result.error.code));
      return null;
    }
    setError(null);
    branchRef.current = result.value.branch?.id ?? null;
    setSnapshot(result.value);
    setLastSyncedAt(new Date());
    return result.value;
  }, []);

  const addCheckIn = useCallback(async (checkInId: string) => {
    const result = await getCoachingModule().repo.checkInCard(checkInId);
    if (!aliveRef.current || result.isErr) return;
    const card = result.value;
    setSnapshot((s) => {
      if (!s) return s;
      const isNew = !s.recentCheckIns.some((c) => c.checkInId === card.checkInId);
      const membersBefore = new Set(s.recentCheckIns.map((c) => c.memberId));
      return {
        ...s,
        recentCheckIns: mergeCheckInCard(s.recentCheckIns, card),
        checkedInToday: isNew && !membersBefore.has(card.memberId) ? s.checkedInToday + 1 : s.checkedInToday,
      };
    });
  }, []);

  const subscribe = useCallback((branchId: string) => {
    const client = getSupabaseClient();
    if (channelRef.current) void client.removeChannel(channelRef.current);
    subscribedRef.current = false;
    const channel = client
      .channel(`smart-coach-check-ins-${branchId}`)
      .on(
        "postgres_changes" as never,
        { event: "INSERT", schema: "public", table: "check_ins", filter: `branch_id=eq.${branchId}` } as never,
        (payload: { new?: { id?: string } }) => {
          const id = payload.new?.id;
          if (id) void addCheckIn(id);
        },
      )
      .subscribe((status: string) => {
        if (!aliveRef.current) return;
        if (status === "SUBSCRIBED") {
          const wasDown = !subscribedRef.current;
          subscribedRef.current = true;
          // Anything that happened while we were not subscribed is picked up by a full reload before showing "live".
          if (wasDown) void load().then(() => aliveRef.current && setConnection(navigator.onLine ? "live" : "offline"));
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          subscribedRef.current = false;
          setConnection(navigator.onLine ? "reconnecting" : "offline");
        }
      });
    channelRef.current = channel;
  }, [addCheckIn, load]);

  useEffect(() => {
    aliveRef.current = true;

    void (async () => {
      const first = await load();
      if (!first?.branch) {
        setConnection(navigator.onLine ? "reconnecting" : "offline");
        return;
      }
      subscribe(first.branch.id);
    })();

    const resync = window.setInterval(() => {
      if (subscribedRef.current) void load();
    }, RESYNC_EVERY_MS);

    const beat = async () => {
      const station = readPairedStation();
      if (!station) { setStationProblem(null); return; }
      const r = await getCoachingModule().repo.stationHeartbeat(station.stationId, station.token);
      if (!aliveRef.current) return;
      if (r.isOk && !r.value.ok) setStationProblem(r.value.reason === "STATION_DISABLED" ? "This station has been disabled by a manager." : "This browser is no longer paired with its station. Ask a manager to pair it again.");
      else if (r.isOk) setStationProblem(null);
    };
    void beat();
    const heartbeat = window.setInterval(() => void beat(), HEARTBEAT_EVERY_MS);

    const onOffline = () => setConnection("offline");
    const onOnline = () => {
      setConnection("reconnecting");
      // Rebuild the subscription; its SUBSCRIBED callback reloads the snapshot before going live again.
      if (branchRef.current) subscribe(branchRef.current);
      else void load().then((s) => s?.branch && subscribe(s.branch.id));
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);

    return () => {
      aliveRef.current = false;
      window.clearInterval(resync);
      window.clearInterval(heartbeat);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
      if (channelRef.current) void getSupabaseClient().removeChannel(channelRef.current);
      channelRef.current = null;
    };
  }, [load, subscribe]);

  return { snapshot, error, connection, lastSyncedAt, stationProblem, reload: load, refreshCard: addCheckIn };
}
