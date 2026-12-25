"use client";

import Link from "next/link";
import type { ChallengeListItem, ChallengeParticipantRow, ChallengeResultRow } from "@9thround/challenges";
import { StatusBadge } from "../../components/ui/status-badge";
import { resultStatusTone } from "../challenges/presentation";
import { copy, day } from "./copy";
import { useMemberData } from "./member-data";
import { ownStanding } from "./next-move";
import { ActionButton, ActionLink, LINK_CLASS, Panel, PanelTitle, RoundBar } from "./parts";
import { formatResult, scoringWords } from "./standings";

/** One competition in the Compete lists: how it is won, when it runs, and one thing to do. */
export function CompetitionCard({ challenge, entry, results, hasFightName, isJoining, onJoin }: {
  challenge: ChallengeListItem;
  /** The member's own entry, when they have one. */
  entry?: ChallengeParticipantRow | undefined;
  results: readonly ChallengeResultRow[];
  hasFightName: boolean;
  isJoining: boolean;
  /** Given only when the member may join now. */
  onJoin?: (() => void) | undefined;
}) {
  const { branches } = useMemberData();
  const standing = ownStanding(results, challenge.id);
  const detail = `/my-challenges/${challenge.id}`;
  const isOver = challenge.status === "completed" || challenge.status === "archived";
  // With one branch there is nothing to tell apart.
  const branch = challenge.scope !== "GLOBAL" && (branches.data?.length ?? 0) > 1 ? branches.data?.find((b) => b.id === entry?.branchId)?.name : null;
  return (
    <Panel>
      <Link href={detail} className="block hover:underline">
        <PanelTitle>{challenge.title}</PanelTitle>
      </Link>
      <p className="mt-1.5 text-ink-2">
        {scoringWords(challenge)}. {copy.compete.runs(day(challenge.startsAt), day(challenge.endsAt))}
      </p>
      {entry?.status === "approved" && !isOver ? <RoundBar startsAt={challenge.startsAt} endsAt={challenge.endsAt} /> : null}
      {onJoin ? <p className="mt-1.5 text-sm text-muted">{copy.compete.closes(day(challenge.registrationEndAt))}</p> : null}
      {branch ? <p className="mt-1.5 text-sm text-muted">{copy.compete.competingFor(branch)}</p> : null}
      {entry?.status === "rejected" ? (
        <div className="mt-3">
          <StatusBadge label={copy.compete.notAccepted} tone="danger" />
          {entry.eligibilityReason ? <p dir="auto" className="mt-1.5 text-ink-2">{entry.eligibilityReason}</p> : null}
        </div>
      ) : null}
      {standing.state === "none" ? null : (
        <p className="mt-3 flex flex-wrap items-center gap-2">
          <span className="font-semibold tabular-nums">{formatResult(standing.result.resultValue, challenge)}</span>
          <StatusBadge label={copy.resultStatus[standing.result.status]} tone={resultStatusTone(standing.result.status)} />
        </p>
      )}
      <div className="mt-4">
        {onJoin ? (
          hasFightName ? (
            <ActionButton isLoading={isJoining} onClick={onJoin}>{copy.move.join.button}</ActionButton>
          ) : (
            <ActionLink href="/me?edit=name">{copy.move.name.button}</ActionLink>
          )
        ) : (
          <Link href={isOver || standing.state === "approved" ? `/rank?c=${challenge.id}` : detail} className={LINK_CLASS}>
            {isOver || standing.state === "approved" ? copy.compete.standings : copy.compete.details}
          </Link>
        )}
      </div>
    </Panel>
  );
}
