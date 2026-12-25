"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { ChallengeListItem } from "@9thround/challenges";
import { CompetitionCard } from "../../../src/features/athlete/competition-card";
import { copy } from "../../../src/features/athlete/copy";
import { useJoin, useMemberData } from "../../../src/features/athlete/member-data";
import { Empty, Failed, Loading, Notice, PageTitle, Skeleton } from "../../../src/features/athlete/parts";
import { Segmented } from "../../../src/features/athlete/segmented";

type View = keyof typeof copy.compete.tabs;
const EMPTY = { open: copy.compete.emptyOpen, mine: copy.compete.emptyMine, finished: copy.compete.emptyFinished };

export default function CompetePage() {
  return (
    <div className="mx-auto max-w-[760px]">
      <PageTitle>{copy.compete.title}</PageTitle>
      <Suspense>
        <Competitions />
      </Suspense>
    </div>
  );
}

function Competitions() {
  const router = useRouter();
  const wanted = useSearchParams().get("view");
  const view: View = wanted === "mine" || wanted === "finished" ? wanted : "open";
  const show = (next: View) => router.replace(`/compete?view=${next}`, { scroll: false });
  const { fightName, challenges, participations, results, joinable, isForMe, refresh } = useMemberData();
  const { join, busyId, outcome } = useJoin();

  const sources = [fightName, challenges, participations, results];
  const isReady = sources.every((query) => query.data !== undefined);
  const entries = new Map(participations.data?.map((row) => [row.challengeId, row]));
  const isOver = (c: ChallengeListItem) => c.status === "completed" || c.status === "archived";
  const soonest = (a: ChallengeListItem, b: ChallengeListItem) => a.endsAt.localeCompare(b.endsAt);
  const lists: Record<View, ChallengeListItem[]> = {
    open: [...joinable].sort((a, b) => a.registrationEndAt.localeCompare(b.registrationEndAt)),
    mine: (challenges.data ?? []).filter((c) => entries.has(c.id) && !isOver(c)).sort(soonest),
    finished: (challenges.data ?? []).filter((c) => isOver(c) && (entries.has(c.id) || isForMe(c))).sort((a, b) => soonest(b, a)),
  };

  return (
    <>
      <Segmented label={copy.compete.title} items={copy.compete.tabs} value={view} onChange={show} />
      <Notice outcome={outcome} />
      {!isReady ? (
        sources.some((query) => query.failed && query.data === undefined) ? (
          <Failed what={copy.compete.what} onRetry={refresh} />
        ) : (
          <Loading>
            <div className="space-y-4">
              <Skeleton className="h-[200px]" />
              <Skeleton className="h-[200px]" />
            </div>
          </Loading>
        )
      ) : lists[view].length === 0 ? (
        <Empty {...EMPTY[view]} />
      ) : (
        <ul className="space-y-4">
          {lists[view].map((challenge) => (
            <li key={challenge.id}>
              <CompetitionCard
                challenge={challenge}
                entry={entries.get(challenge.id)}
                results={results.data ?? []}
                hasFightName={Boolean(fightName.data)}
                isJoining={busyId === challenge.id}
                onJoin={
                  view === "open"
                    ? () => void join(challenge).then((entered) => {
                        if (entered) show("mine");
                      })
                    : undefined
                }
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
