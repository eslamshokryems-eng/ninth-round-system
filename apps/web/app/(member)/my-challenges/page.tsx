"use client";

import Link from "next/link";
import type { ChallengeListItem } from "@9thround/challenges";
import { AnnouncementCard } from "../../../src/features/announcements/announcement-card";
import { useMemberAnnouncements } from "../../../src/features/announcements/member-announcements";
import { copy, day } from "../../../src/features/athlete/copy";
import { Hero } from "../../../src/features/athlete/hero";
import { useJoin, useMemberData, useReviewNote, useStandings } from "../../../src/features/athlete/member-data";
import { resolveNextMove, type NextMove } from "../../../src/features/athlete/next-move";
import { ActionButton, ActionLink, Failed, LastUpdated, LINK_CLASS, Loaded, Loading, Notice, Panel, PanelTitle, RoundBar, Section, Skeleton, StandingsList } from "../../../src/features/athlete/parts";
import { competitionRows } from "../../../src/features/athlete/standings-view";
import { aroundMember, formatResult, gapSentence } from "../../../src/features/athlete/standings";

/** Home. It answers one question: what is my next move? Everything else supports that. */
export default function AthleteHomePage() {
  const { fullName, fightName, challenges, participations, results, joinable, refresh } = useMemberData();
  const joining = useJoin();

  const sources = [fightName, challenges, participations, results];
  const move =
    fightName.data !== undefined && challenges.data && participations.data && results.data
      ? resolveNextMove({ fightName: fightName.data, challenges: challenges.data, participations: participations.data, results: results.data, joinable })
      : null;
  const isStuck = !move && sources.some((query) => query.failed && query.data === undefined);
  const firstName = fullName?.trim().split(/\s+/)[0] || fightName.data || copy.appName;

  return (
    <>
      <Hero>
          <h1 dir="auto" className="line-clamp-2 break-words font-display text-[clamp(48px,14vw,96px)] uppercase leading-[1.12]">{firstName}</h1>
          <p className="mt-1 min-h-6 break-words text-ink-2">
            {fightName.data === undefined ? null : fightName.data ? copy.home.fightingAs(fightName.data) : copy.home.welcome}
          </p>
      </Hero>

      <div className="grid gap-x-7 md:grid-cols-[1.25fr_1fr]">
        <div className="min-w-0">
          <Notice outcome={joining.outcome} />
          {move ? (
            <MoveCard move={move} joining={joining} />
          ) : isStuck ? (
            <Failed what={copy.compete.what} onRetry={refresh} />
          ) : (
            <Loading>
              <Skeleton className="h-[236px]" />
            </Loading>
          )}
        </div>
        {/* After the card above it: the card's height depends on its words, and nothing may jump. */}
        {move || isStuck ? (
          <div className="min-w-0 md:-mt-8">
            <Tape />
            {move?.kind === "ranked" ? <AroundYou challenge={move.challenge} /> : null}
            <LatestOffer />
          </div>
        ) : null}
      </div>
    </>
  );
}

function MoveCard({ move, joining }: { move: NextMove; joining: ReturnType<typeof useJoin> }) {
  const words = copy.move;
  if (move.kind === "name") {
    return (
      <Panel>
        <PanelTitle>{words.name.title}</PanelTitle>
        <p className="mb-4 mt-2 text-ink-2">{words.name.text}</p>
        <ActionLink href="/me?edit=name">{words.name.button}</ActionLink>
      </Panel>
    );
  }
  if (move.kind === "none") {
    return (
      <Panel>
        <PanelTitle>{words.none.title}</PanelTitle>
        <p className="mb-4 mt-2 text-ink-2">{words.none.text}</p>
        <ActionLink href="/me#record" quiet>{words.none.button}</ActionLink>
      </Panel>
    );
  }

  const { challenge } = move;
  const detail = `/my-challenges/${challenge.id}`;
  const standings = `/rank?c=${challenge.id}`;
  return (
    <>
      <Panel>
        <PanelTitle>{move.kind === "rejected" ? words.rejected.title : challenge.title}</PanelTitle>
        {move.kind === "rejected" ? null : <RoundBar startsAt={challenge.startsAt} endsAt={challenge.endsAt} />}
        <div className="mb-4 mt-3 text-ink-2">
          {move.kind === "rejected" ? <RejectedText result={move.result} title={challenge.title} /> : null}
          {move.kind === "findCoach" ? <p>{words.findCoach.text}</p> : null}
          {move.kind === "waiting" ? <p>{words.waiting.text(formatResult(move.result.resultValue, challenge))}</p> : null}
          {move.kind === "ranked" ? <RankedText challenge={challenge} value={move.result.resultValue} /> : null}
          {move.kind === "upcoming" ? <p>{words.upcoming.text(day(challenge.startsAt), new Date(challenge.startsAt) <= new Date())}</p> : null}
          {move.kind === "join" ? <p>{words.join.text(day(challenge.registrationEndAt))}</p> : null}
        </div>
        {move.kind === "join" ? (
          <ActionButton isLoading={joining.busyId === challenge.id} onClick={() => void joining.join(challenge)}>{words.join.button}</ActionButton>
        ) : move.kind === "waiting" || move.kind === "ranked" ? (
          <ActionLink href={standings}>{words[move.kind].button}</ActionLink>
        ) : (
          <ActionLink href={detail}>{words[move.kind].button}</ActionLink>
        )}
      </Panel>
      <div className="flex flex-wrap gap-x-6">
        {move.more > 0 ? <Link href="/compete?view=mine" className={LINK_CLASS}>{copy.home.more(move.more)}</Link> : null}
        {move.alsoOpen > 0 ? <Link href="/compete?view=open" className={LINK_CLASS}>{copy.home.alsoOpen(move.alsoOpen)}</Link> : null}
      </div>
    </>
  );
}

function RejectedText({ result, title }: { result: { id: string; challengeId: string }; title: string }) {
  const note = useReviewNote(result);
  return (
    <>
      <p>{copy.move.rejected.text(title)}</p>
      {/* Two lines are held while the note loads, so the button stays where it is. */}
      {note === undefined ? <div className="mt-1 min-h-[46px]"><Skeleton className="h-5 w-4/5" /></div> : null}
      {note ? <p dir="auto" className="mt-1 min-h-[46px]">{copy.move.rejected.note(note)}</p> : null}
    </>
  );
}

function RankedText({ challenge, value }: { challenge: ChallengeListItem; value: number }) {
  const { profileId } = useMemberData();
  const standings = useStandings(challenge.id);
  const own = standings.data?.find((entry) => entry.participantProfileId === profileId);
  const shown = formatResult(own?.resultValue ?? value, challenge);
  // Two lines are held from the start, so the button does not move when the rank arrives.
  if (standings.data === undefined && !standings.failed) return <div className="min-h-[46px]"><Loading><Skeleton className="h-5 w-4/5" /></Loading></div>;
  return (
    <p className="min-h-[46px]">
      {own ? copy.move.ranked.text(own.overallRank, shown) : copy.move.ranked.noRank(shown)} {standings.data ? gapSentence(standings.data, profileId, challenge) : null}
    </p>
  );
}

/** Three ruled rows. An unknown value is a dash, and a failed read says so. */
function Tape() {
  const { profileId, seasonId, season, participations, challenges, refresh } = useMemberData();
  const isUnknown = (participations.failed && !participations.data) || (challenges.failed && !challenges.data) || (season.failed && !season.data);
  const isLoading = !isUnknown && (!participations.data || seasonId === undefined || (seasonId !== null && !season.data));
  const own = season.data?.find((row) => row.participantProfileId === profileId);
  const joined = participations.data?.filter((row) => row.status === "approved").length;
  const rows = [
    // Season standings list only those with points, so no row in a season that was read means none yet.
    { label: copy.home.points, value: season.data ? (own?.totalPoints ?? 0) : copy.unknown },
    { label: copy.home.rank, value: own?.rank ?? copy.unknown },
    { label: copy.home.competitions, value: joined ?? copy.unknown },
  ];
  return (
    <Section title={copy.home.tape}>
      <dl className="border-t border-line" data-testid="tape">
        {rows.map((row) => (
          <div key={row.label} className="flex min-h-[60px] items-center justify-between gap-3 border-b border-line">
            <dt className="text-ink-2">{row.label}</dt>
            <dd className="font-display text-[30px] leading-none tabular-nums">{isLoading ? <Skeleton className="h-7 w-12" /> : row.value}</dd>
          </div>
        ))}
      </dl>
      {isUnknown ? <div className="mt-3"><Failed what={copy.rank.what} onRetry={refresh} /></div> : null}
    </Section>
  );
}

function AroundYou({ challenge }: { challenge: ChallengeListItem }) {
  const { profileId, photo } = useMemberData();
  const standings = useStandings(challenge.id);
  const near = aroundMember(standings.data ?? [], profileId, 1);
  if (standings.data && near.length === 0) return null;
  return (
    <Section title={copy.home.around}>
      <LastUpdated query={standings} />
      <Loaded query={standings} what={copy.rank.what} skeleton={<Skeleton className="h-[180px]" />}>
        {() => <StandingsList rows={competitionRows(near, challenge).map((row) => ({ ...row, note: null }))} profileId={profileId} photo={photo.data ?? null} />}
      </Loaded>
    </Section>
  );
}

function LatestOffer() {
  const { items } = useMemberAnnouncements();
  const offer = items?.find((item) => item.kind === "offer");
  if (!offer) return null;
  return (
    <Section title={copy.home.offer}>
      <AnnouncementCard item={offer} />
    </Section>
  );
}
