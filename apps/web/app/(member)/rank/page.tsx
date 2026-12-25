"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { SelectField } from "../../../src/components/ui/select-field";
import { copy } from "../../../src/features/athlete/copy";
import { useMemberData, useStandings } from "../../../src/features/athlete/member-data";
import { Empty, Failed, LastUpdated, Loaded, Loading, PageTitle, Skeleton } from "../../../src/features/athlete/parts";
import { Segmented } from "../../../src/features/athlete/segmented";
import { competitionRows, seasonRows, StandingsView } from "../../../src/features/athlete/standings-view";

const BOARD = <Skeleton className="h-[420px]" />;

export default function RankPage() {
  return (
    <div className="mx-auto max-w-[760px]">
      <PageTitle>{copy.rank.title}</PageTitle>
      <Suspense>
        <Rank />
      </Suspense>
    </div>
  );
}

function Rank() {
  const [view, setView] = useState<keyof typeof copy.rank.views>("competition");
  return (
    <>
      <Segmented label={copy.rank.title} items={copy.rank.views} value={view} onChange={setView} />
      {view === "season" ? <Season /> : <Competition />}
    </>
  );
}

function Competition() {
  const router = useRouter();
  const asked = useSearchParams().get("c");
  const { challenges, participations, isForMe, refresh } = useMemberData();
  const joined = new Set(participations.data?.filter((row) => row.status === "approved").map((row) => row.challengeId));
  // Running ones first, the member's own before others, then the latest to end.
  const order = (c: { id: string; status: string }) => (c.status === "active" ? 0 : 2) + (joined.has(c.id) ? 0 : 1);
  const options = (challenges.data ?? [])
    .filter((c) => ["active", "completed", "archived"].includes(c.status) && (joined.has(c.id) || isForMe(c)))
    .sort((a, b) => order(a) - order(b) || b.endsAt.localeCompare(a.endsAt));
  const isReady = challenges.data !== undefined && participations.data !== undefined;
  const selected = isReady ? (options.find((c) => c.id === asked) ?? options[0]) : undefined;
  const standings = useStandings(selected?.id ?? null);

  if (!isReady) {
    return [challenges, participations].some((query) => query.failed && query.data === undefined) ? <Failed what={copy.rank.what} onRetry={refresh} /> : <Loading>{BOARD}</Loading>;
  }
  if (!selected) return <Empty {...copy.rank.none} />;
  return (
    <>
      <div className="mb-6">
        {options.length > 1 ? (
          <SelectField label={copy.rank.competition} value={selected.id} onChange={(e) => router.replace(`/rank?c=${e.target.value}`, { scroll: false })}>
            {options.map((c) => (
              <option key={c.id} value={c.id}>{c.title}</option>
            ))}
          </SelectField>
        ) : (
          <h2 dir="auto" className="break-words font-display text-[26px] uppercase leading-tight">{selected.title}</h2>
        )}
      </div>
      <LastUpdated query={standings} />
      <Loaded query={standings} what={copy.rank.what} skeleton={BOARD}>
        {(entries) => (entries.length === 0 ? <Empty {...copy.rank.empty} /> : <StandingsView key={selected.id} rows={competitionRows(entries, selected)} foot={copy.rank.foot} />)}
      </Loaded>
    </>
  );
}

function Season() {
  const { profileId, seasonId, season, challenges, participations, refresh } = useMemberData();
  if (seasonId === undefined && (challenges.failed || participations.failed)) return <Failed what={copy.rank.what} onRetry={refresh} />;
  if (seasonId === null) return <Empty {...copy.rank.none} />;
  return (
    <>
      <LastUpdated query={season} />
      <Loaded query={season} what={copy.rank.what} skeleton={BOARD}>
        {(entries) => (entries.length === 0 ? <Empty {...copy.rank.emptySeason} /> : <StandingsView rows={seasonRows(entries, profileId)} foot={copy.rank.seasonFoot} />)}
      </Loaded>
    </>
  );
}
