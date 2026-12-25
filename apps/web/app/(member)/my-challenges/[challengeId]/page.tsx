"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import type { ChallengeEligibilityRuleRow } from "@9thround/challenges";
import { getChallengesModule } from "../../../../src/lib/composition-root";
import { StatusBadge } from "../../../../src/components/ui/status-badge";
import { humanize, resultStatusTone } from "../../../../src/features/challenges/presentation";
import { copy, day } from "../../../../src/features/athlete/copy";
import { useJoin, useMemberData, useStandings } from "../../../../src/features/athlete/member-data";
import { ownStanding } from "../../../../src/features/athlete/next-move";
import { ActionButton, ActionLink, Empty, LINK_CLASS, Loaded, Notice, PageTitle, RoundBar, Section, Skeleton } from "../../../../src/features/athlete/parts";
import { competitionRows, StandingsView } from "../../../../src/features/athlete/standings-view";
import { formatResult, scoringWords } from "../../../../src/features/athlete/standings";
import { useQuery } from "../../../../src/features/athlete/use-query";

/**
 * A competition as an athlete sees it: the rules they agree to, their own
 * result, and the standings. The standings come from the leaderboard view,
 * which gives a fight name, a value and a rank, and nothing else about others.
 */
export default function MemberChallengeDetailPage() {
  const challengeId = useParams<{ challengeId: string }>()?.challengeId ?? "";
  const { group, fightName, joinable, results } = useMemberData();
  const detail = useQuery(group, `detail:${challengeId}`, () => getChallengesModule().getChallengeDetail.execute(challengeId));
  const standings = useStandings(challengeId);
  const { join, busyId, outcome } = useJoin();
  const standing = ownStanding(results.data ?? [], challengeId);

  return (
    <div className="mx-auto max-w-[760px]">
      <Link href="/compete" className={LINK_CLASS}>{copy.detail.back}</Link>
      <Loaded query={detail} what={copy.detail.what} skeleton={<div className="mt-3 space-y-4"><Skeleton className="h-12 w-2/3" /><Skeleton className="h-64" /></div>}>
        {(challenge) =>
          !challenge ? (
            <Empty title={copy.detail.missing} text="" />
          ) : (
            <>
              <PageTitle>{challenge.title}</PageTitle>
              <Notice outcome={outcome} />
              <RoundBar startsAt={challenge.startsAt} endsAt={challenge.endsAt} />
              {joinable.some((c) => c.id === challenge.id) ? (
                <div className="mt-5">
                  {fightName.data ? (
                    <ActionButton isLoading={busyId === challenge.id} onClick={() => void join(challenge)}>{copy.move.join.button}</ActionButton>
                  ) : (
                    <ActionLink href="/me?edit=name">{copy.move.name.button}</ActionLink>
                  )}
                </div>
              ) : null}

              {standing.state === "none" ? null : (
                <Section title={copy.detail.you}>
                  <p className="flex flex-wrap items-center gap-3">
                    <span className="font-display text-[30px] leading-none tabular-nums">{formatResult(standing.result.resultValue, challenge)}</span>
                    <StatusBadge label={copy.resultStatus[standing.result.status]} tone={resultStatusTone(standing.result.status)} />
                  </p>
                </Section>
              )}

              <Section title={copy.detail.rules}>
                {challenge.description ? <p dir="auto" className="mb-4 whitespace-pre-line break-words">{challenge.description}</p> : null}
                <dl className="border-t border-line">
                  {[
                    [copy.detail.scored, scoringWords(challenge)],
                    [copy.detail.runs, copy.detail.range(day(challenge.startsAt), day(challenge.endsAt))],
                    [copy.detail.registration, copy.detail.range(day(challenge.registrationStartAt), day(challenge.registrationEndAt))],
                    [copy.detail.who, challenge.eligibilityRules.length === 0 ? copy.detail.everyone : challenge.eligibilityRules.map(ruleWords).join(", ")],
                  ].map(([label, value]) => (
                    <div key={label} className="flex flex-wrap justify-between gap-x-4 border-b border-line py-3">
                      <dt className="text-ink-2">{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-3 text-ink-2">{copy.detail.how}</p>
              </Section>

              <Section title={copy.detail.standings}>
                <Loaded query={standings} what={copy.rank.what} skeleton={<Skeleton className="h-64" />}>
                  {(entries) => (entries.length === 0 ? <Empty {...copy.rank.empty} /> : <StandingsView rows={competitionRows(entries, challenge)} foot={copy.rank.foot} />)}
                </Loaded>
              </Section>
            </>
          )
        }
      </Loaded>
    </div>
  );
}

function ruleWords(rule: ChallengeEligibilityRuleRow): string {
  const age = (rule.value as { age?: number }).age;
  if (age !== undefined && /min/i.test(rule.ruleType)) return copy.detail.minimumAge(String(age));
  if (age !== undefined && /max/i.test(rule.ruleType)) return copy.detail.maximumAge(String(age));
  return `${humanize(rule.ruleType)} ${age ?? ""}`.trim();
}
