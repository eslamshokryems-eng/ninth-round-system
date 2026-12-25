"use client";

import { useState } from "react";
import type { ChallengeLeaderboardEntry, SeasonLeaderboardEntry } from "@9thround/challenges";
import { Button } from "../../components/ui/button";
import { copy } from "./copy";
import { useMemberData } from "./member-data";
import { Podium, StandingsList, type StandingRow } from "./parts";
import { aroundMember, formatResult, podium, type Measure } from "./standings";

export function competitionRows(entries: readonly ChallengeLeaderboardEntry[], measure: Measure): StandingRow[] {
  return entries.map((e) => ({
    participantProfileId: e.participantProfileId,
    displayName: e.displayName,
    rank: e.overallRank,
    value: formatResult(e.resultValue, measure),
    // The database gives a member only their own points.
    note: e.points === null ? null : copy.rank.points(e.points),
  }));
}

/** A member is shown only their own season points, whatever the database sends. */
export function seasonRows(entries: readonly SeasonLeaderboardEntry[], profileId: string): StandingRow[] {
  return entries.map((e) => ({
    participantProfileId: e.participantProfileId,
    displayName: e.displayName,
    rank: e.rank,
    value: e.participantProfileId === profileId && e.totalPoints !== null ? copy.rank.points(e.totalPoints) : null,
  }));
}

/** The top three, then the part of the list the member is in, with everyone one tap away. */
export function StandingsView({ rows, foot }: { rows: readonly StandingRow[]; foot: string }) {
  const { profileId, photo } = useMemberData();
  const [showAll, setShowAll] = useState(false);
  const ownPhoto = photo.data ?? null;
  const rest = rows.slice(podium(rows).length);
  const near = aroundMember(rest, profileId, 2);
  const short = near.length > 0 ? near : rest.slice(0, 5);
  const shown = showAll ? rest : short;
  return (
    <div data-testid="standings">
      <Podium rows={rows} profileId={profileId} photo={ownPhoto} />
      {shown.length > 0 ? <StandingsList rows={shown} profileId={profileId} photo={ownPhoto} /> : null}
      {short.length < rest.length ? (
        <Button variant="secondary" size="lg" className="mt-4 w-full" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>
          {showAll ? copy.rank.showLess : copy.rank.showAll}
        </Button>
      ) : null}
      <p className="mt-4 text-center text-sm text-muted">{foot}</p>
    </div>
  );
}
