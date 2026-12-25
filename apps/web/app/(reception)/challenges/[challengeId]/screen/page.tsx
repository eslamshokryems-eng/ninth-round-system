"use client";

import { useCallback, useEffect, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { ChallengeDetail, ChallengeLeaderboardEntry } from "@9thround/challenges";
import { getChallengesModule } from "../../../../../src/lib/composition-root";

const REFRESH_MS = 10_000;
const ROWS_PER_PAGE = 8;
/** Photos are looked up again every five minutes, so a new one appears and a removed one goes. */
const TICKS_PER_PHOTO_REFRESH = 30;

/** Entry positions from left to right on the podium: second, first, third. */
const PODIUM_ORDER = [1, 0, 2];

/** Styled by place, not position, so athletes tied for first stand level. */
const PLACE_STYLE: Record<number, { block: string; size: string }> = {
  1: { block: "h-[29vh] bg-[#D92731]", size: "text-[3vw]" },
  2: { block: "h-[20vh] bg-slate-500", size: "text-[2.6vw]" },
  3: { block: "h-[14vh] bg-amber-800", size: "text-[2.6vw]" },
};

/**
 * The standings on a TV in the gym: top three on a podium, everyone else
 * below, refreshed on its own so an approved result appears without touching
 * the screen. It covers the staff shell but stays behind the same sign-in.
 *
 * It reads only the public standings (display name, result, rank), the
 * points earned and the photo a member chose to add: no phone numbers, real names or unapproved results.
 */
export default function ChallengeScreenPage() {
  const challengeId = useParams<{ challengeId: string }>()?.challengeId ?? "";
  const [detail, setDetail] = useState<ChallengeDetail | null>(null);
  const [entries, setEntries] = useState<ChallengeLeaderboardEntry[]>([]);
  const [photos, setPhotos] = useState<ReadonlyMap<string, string>>(new Map());
  const [isLoading, setIsLoading] = useState(true);
  const [isOffline, setIsOffline] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [tick, setTick] = useState(0);

  const load = useCallback(async () => {
    if (!challengeId) return;
    const challengesModule = getChallengesModule();
    const [detailResult, leaderboardResult] = await Promise.all([
      challengesModule.getChallengeDetail.execute(challengeId),
      challengesModule.getChallengeLeaderboard.execute(challengeId),
    ]);
    // A failed refresh keeps the last standings on the wall instead of blanking it.
    if (detailResult.isOk) setDetail(detailResult.value);
    if (leaderboardResult.isOk) setEntries(leaderboardResult.value);
    setIsOffline(detailResult.isErr || leaderboardResult.isErr);
    setIsLoading(false);
  }, [challengeId]);

  useEffect(() => {
    void load();
    const timer = setInterval(() => {
      setTick((previous) => previous + 1);
      void load();
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  const athletesKey = entries.map((entry) => entry.participantProfileId).sort().join();
  const photoRefresh = Math.floor(tick / TICKS_PER_PHOTO_REFRESH);
  useEffect(() => {
    if (!athletesKey) return;
    void getChallengesModule()
      .memberPhotos.listFor(athletesKey.split(","))
      .then((result) => {
        if (result.isOk) setPhotos(result.value);
      });
  }, [athletesKey, photoRefresh]);

  useEffect(() => {
    const onChange = () => setIsFullscreen(document.fullscreenElement !== null);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // Stop the TV or laptop from sleeping. The browser drops the lock whenever
  // the tab is hidden, so it is taken again when the tab comes back.
  useEffect(() => {
    let lock: WakeLockSentinel | null = null;
    let isGone = false;
    const acquire = async () => {
      if (document.visibilityState !== "visible" || !("wakeLock" in navigator)) return;
      try {
        const next = await navigator.wakeLock.request("screen");
        if (isGone) void next.release();
        else lock = next;
      } catch {
        // Refused (battery saver, unsupported): the page still works.
      }
    };
    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      isGone = true;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release();
    };
  }, []);

  const rest = entries.slice(3);
  const pageCount = Math.max(1, Math.ceil(rest.length / ROWS_PER_PAGE));
  const page = tick % pageCount;
  const visibleRest = rest.slice(page * ROWS_PER_PAGE, (page + 1) * ROWS_PER_PAGE);

  return (
    <div className="fixed inset-0 z-[60] flex flex-col overflow-hidden bg-[#0B1016] text-white" data-testid="tv-screen">
      <header className="flex items-center justify-between gap-[2vw] bg-white px-[2.5vw] py-[1.5vh] text-[#17212B]">
        <Image src="/brand/logo-wordmark-on-light.png" alt="9th Round" width={250} height={76} priority className="h-[8vh] w-auto" />
        <div className="min-w-0 flex-1 text-center">
          <h1 dir="auto" className="truncate text-[3.2vw] font-extrabold leading-tight">
            {detail?.title ?? ""}
          </h1>
          <p className="text-[1.3vw] font-medium text-slate-600">
            {detail?.status === "completed" || detail?.status === "archived" ? "Final results" : "Live standings"}
            {isOffline ? " · reconnecting…" : ""}
          </p>
        </div>
        <div className="flex w-[14vw] justify-end gap-4 text-sm">
          {isFullscreen ? null : (
            <>
              <button
                type="button"
                className="font-semibold text-[#D92731] underline"
                onClick={() => void document.documentElement.requestFullscreen?.().catch(() => undefined)}
              >
                Full screen
              </button>
              <Link href={`/challenges/${challengeId}`} className="text-slate-600 underline">
                Close
              </Link>
            </>
          )}
        </div>
      </header>

      {entries.length === 0 ? (
        <div className="flex flex-1 items-center justify-center px-8 text-center text-[3vw] font-bold text-slate-300">
          {isLoading
            ? "Loading…"
            : detail
              ? "Waiting for the first approved result"
              : isOffline
                ? "Cannot load the standings. Trying again…"
                : "This competition is not available"}
        </div>
      ) : (
        <main className="flex min-h-0 flex-1 flex-col px-[3vw] pb-[2vh] pt-[2vh]">
          <div className="grid min-h-0 flex-1 grid-cols-3 items-end gap-[1.5vw]" data-testid="podium">
            {PODIUM_ORDER.map((index) => {
              const entry = entries[index];
              if (!entry) return <div key={index} />;
              const { block, size } = PLACE_STYLE[entry.overallRank] ?? PLACE_STYLE[3]!;
              return (
                <div key={entry.resultId} className="min-w-0 text-center">
                  <Face name={entry.displayName} photo={photos.get(entry.participantProfileId)} className="mx-auto h-[14vh] w-[14vh] border-4 border-white/80 text-[5vh]" />
                  <p dir="auto" className={`truncate font-extrabold leading-tight ${size}`}>
                    {entry.displayName}
                  </p>
                  <p className="text-[1.7vw] font-semibold leading-snug text-slate-200">
                    {entry.resultValue} {detail?.measurementUnit}
                  </p>
                  {entry.points === null ? null : (
                    <p className="mb-[1vh] text-[1.3vw] text-slate-400">{entry.points} points</p>
                  )}
                  <div className={`flex items-center justify-center rounded-t-xl text-[6vw] font-black leading-none ${block}`}>
                    {entry.overallRank}
                  </div>
                </div>
              );
            })}
          </div>

          {visibleRest.length > 0 ? (
            <ol
              className="grid grid-flow-col grid-cols-2 gap-x-[3vw] border-t border-white/20 pt-[1.5vh]"
              style={{ gridTemplateRows: `repeat(${ROWS_PER_PAGE / 2}, minmax(0, auto))` }}
            >
              {visibleRest.map((entry) => (
                <li key={entry.resultId} className="flex items-center gap-[1vw] py-[0.6vh] text-[1.6vw]">
                  <span className="w-[3vw] text-right font-bold text-slate-400">{entry.overallRank}</span>
                  <Face name={entry.displayName} photo={photos.get(entry.participantProfileId)} className="h-[4.4vh] w-[4.4vh] text-[1.8vh]" />
                  <span dir="auto" className="min-w-0 flex-1 truncate text-left font-semibold">
                    {entry.displayName}
                  </span>
                  <span className="font-semibold">
                    {entry.resultValue} {detail?.measurementUnit}
                  </span>
                  {entry.points === null ? null : (
                    <span className="w-[8vw] text-right text-slate-400">{entry.points} pts</span>
                  )}
                </li>
              ))}
            </ol>
          ) : null}
        </main>
      )}
    </div>
  );
}

/** The athlete's photo, or their initial when they have not added one. */
function Face({ name, photo, className }: { name: string; photo: string | undefined; className: string }) {
  // A small data URL: nothing for next/image to optimise.
  if (photo) return <img src={photo} alt="" className={`shrink-0 rounded-full object-cover ${className}`} />;
  return (
    <span aria-hidden="true" className={`flex shrink-0 items-center justify-center rounded-full bg-slate-700 font-bold text-slate-200 ${className}`}>
      {name.trim().charAt(0).toUpperCase()}
    </span>
  );
}
