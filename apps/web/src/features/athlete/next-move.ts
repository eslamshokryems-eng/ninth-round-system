import type { ChallengeListItem, ChallengeParticipantRow, ChallengeResultRow } from "@9thround/challenges";

export interface NextMoveInput {
  fightName: string | null;
  /** Every competition the member can see. */
  challenges: readonly ChallengeListItem[];
  /** The member's own entries, refused ones included. */
  participations: readonly ChallengeParticipantRow[];
  /** The member's own results only. */
  results: readonly ChallengeResultRow[];
  /** Competitions the member could join right now. */
  joinable: readonly ChallengeListItem[];
}

interface InCompetition {
  challenge: ChallengeListItem;
  /** Other running or upcoming competitions the member is in. */
  more: number;
  /** Competitions open to join besides this one. */
  alsoOpen: number;
}

export type NextMove =
  | { kind: "name" }
  | (InCompetition & { kind: "rejected" | "waiting" | "ranked"; result: ChallengeResultRow })
  | (InCompetition & { kind: "findCoach" | "upcoming" | "join" })
  | { kind: "none" };

type Standing = { state: "none" } | { state: "rejected" | "waiting" | "approved"; result: ChallengeResultRow };

/**
 * What the member's result in one competition amounts to now. A refused
 * CORRECTION leaves the approved result standing, so it is not bad news; a
 * correction still in review does not hide the result it would replace.
 */
export function ownStanding(results: readonly ChallengeResultRow[], challengeId: string): Standing {
  const own = results
    .filter((r) => r.challengeId === challengeId && r.supersededByResultId === null)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const approved = own.find((r) => r.status === "approved");
  if (approved) return { state: "approved", result: approved };
  const latest = own[0];
  if (!latest) return { state: "none" };
  return { state: latest.status === "rejected" ? "rejected" : "waiting", result: latest };
}

const endingSoonest = (a: ChallengeListItem, b: ChallengeListItem) => a.endsAt.localeCompare(b.endsAt) || a.id.localeCompare(b.id);
const closingSoonest = (a: ChallengeListItem, b: ChallengeListItem) =>
  a.registrationEndAt.localeCompare(b.registrationEndAt) || a.id.localeCompare(b.id);

/** The one thing to put in front of the member. The first rule that matches wins; the order is the spec's (section 6). */
export function resolveNextMove({ fightName, challenges, participations, results, joinable }: NextMoveInput): NextMove {
  if (!fightName) return { kind: "name" };

  // A refused entry is not a competition the member is in.
  const joinedIds = new Set(participations.filter((p) => p.status === "approved").map((p) => p.challengeId));
  const joined = challenges
    .filter((c) => joinedIds.has(c.id))
    .sort(endingSoonest)
    .map((challenge) => ({ challenge, standing: ownStanding(results, challenge.id) }));
  const isLive = (c: ChallengeListItem) => c.status !== "completed" && c.status !== "archived";
  const inIt = (challenge: ChallengeListItem): InCompetition => ({
    challenge,
    more: joined.filter((j) => isLive(j.challenge) && j.challenge.id !== challenge.id).length,
    alsoOpen: joinable.length,
  });

  // A coach can still record a result after the final bell, until the competition is archived.
  for (const { challenge, standing } of joined) {
    if (standing.state === "rejected" && (challenge.status === "active" || challenge.status === "completed")) {
      return { kind: "rejected", result: standing.result, ...inIt(challenge) };
    }
  }
  for (const { challenge, standing } of joined) {
    if (standing.state === "none" && challenge.status === "active") return { kind: "findCoach", ...inIt(challenge) };
  }
  for (const { challenge, standing } of joined) {
    if (standing.state === "waiting" && (challenge.status === "active" || challenge.status === "completed")) {
      return { kind: "waiting", result: standing.result, ...inIt(challenge) };
    }
  }
  for (const { challenge, standing } of joined) {
    if (standing.state === "approved" && challenge.status === "active") return { kind: "ranked", result: standing.result, ...inIt(challenge) };
  }
  for (const { challenge } of joined) {
    if (challenge.status === "published" || challenge.status === "registration_open") return { kind: "upcoming", ...inIt(challenge) };
  }

  const next = [...joinable].sort(closingSoonest)[0];
  if (next) return { kind: "join", challenge: next, more: 0, alsoOpen: joinable.length - 1 };
  return { kind: "none" };
}
