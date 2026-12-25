"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type {
  ChallengeBranchOption,
  ChallengeLeaderboardEntry,
  ChallengeListItem,
  ChallengeParticipantRow,
  ChallengeResultRow,
  SeasonLeaderboardEntry,
} from "@9thround/challenges";
import { map } from "@9thround/shared-kernel";
import { getChallengesModule } from "../../lib/composition-root";
import { useAuthStore } from "../auth/store";
import { isRegistrationOpen } from "../challenges/presentation";
import { copy } from "./copy";
import { useQuery, type Query, type QueryGroup } from "./use-query";

interface MemberData {
  profileId: string;
  isMember: boolean;
  fullName: string | null;
  /** Null: no fight name yet. */
  fightName: Query<string | null>;
  challenges: Query<ChallengeListItem[]>;
  /** The member's own entries, refused ones included. */
  participations: Query<ChallengeParticipantRow[]>;
  /** The member's own results. */
  results: Query<ChallengeResultRow[]>;
  branches: Query<ChallengeBranchOption[]>;
  photo: Query<string | null>;
  /** The season on show, or null when no competition names one. Undefined while unknown. */
  seasonId: string | null | undefined;
  season: Query<SeasonLeaderboardEntry[]>;
  /** What the member may join now: open, not entered yet, and not another branch's. */
  joinable: ChallengeListItem[];
  /** Whether a competition is one this member's branch can take part in. */
  isForMe: (challenge: ChallengeListItem) => boolean;
  refresh: () => Promise<void>;
  group: QueryGroup;
}

const Context = createContext<MemberData | null>(null);

/** Everything the four tabs share, read once and kept while the member moves between them. */
export function MemberDataProvider({ children }: { children: ReactNode }) {
  const profileId = useAuthStore((state) => state.profileId) ?? "";
  const isMember = useAuthStore((state) => state.role) === "member";
  const fullName = useAuthStore((state) => state.fullName);
  const ownBranchId = useAuthStore((state) => state.branchId);
  const [group] = useState<QueryGroup>(() => ({ reloads: new Set(), cache: new Map() }));

  const fightName = useQuery(group, "name", async () => map(await getChallengesModule().getOwnChallengeDisplayName.execute(), (row) => row?.displayName ?? null));
  const challenges = useQuery(group, "challenges", () => getChallengesModule().listChallenges.execute());
  // Both lists follow row-level security, which also returns rows of others that the caller may see (approved results; a coach's roster).
  const participations = useQuery(group, "entries", async () =>
    map(await getChallengesModule().listOwnChallengeParticipations.execute(), (rows) => rows.filter((row) => row.participantProfileId === profileId)),
  );
  const results = useQuery(group, "results", async () =>
    map(await getChallengesModule().listOwnChallengeResults.execute(), (rows) => rows.filter((row) => row.participantProfileId === profileId)),
  );
  const branches = useQuery(group, "branches", () => getChallengesModule().listChallengeBranches.execute());
  const photo = useQuery(group, isMember ? "photo" : null, () => getChallengesModule().memberPhotos.getOwn());

  const isForMe = useCallback(
    // Another branch's competition can never be joined, so it is not offered.
    (challenge: ChallengeListItem) => challenge.scope !== "BRANCH" || !ownBranchId || challenge.branchId === ownBranchId,
    [ownBranchId],
  );

  const joinable = useMemo(() => {
    if (!challenges.data || !participations.data) return [];
    const entered = new Set(participations.data.map((row) => row.challengeId));
    return challenges.data.filter((c) => isRegistrationOpen(c) && !entered.has(c.id) && isForMe(c));
  }, [challenges.data, participations.data, isForMe]);

  const seasonId = useMemo(() => {
    if (!challenges.data || !participations.data) return undefined;
    const joined = new Set(participations.data.filter((row) => row.status === "approved").map((row) => row.challengeId));
    const newest = (rows: ChallengeListItem[]) => [...rows].sort((a, b) => b.startsAt.localeCompare(a.startsAt))[0]?.seasonId;
    return newest(challenges.data.filter((c) => joined.has(c.id))) ?? newest(challenges.data.filter(isForMe)) ?? null;
  }, [challenges.data, participations.data, isForMe]);
  const season = useQuery(group, seasonId ? `season:${seasonId}` : null, () => getChallengesModule().getSeasonLeaderboard.execute(seasonId ?? ""));

  const refresh = useCallback(async () => {
    await Promise.all([...group.reloads].map((reload) => reload()));
  }, [group]);

  // Coming back to the app, or back online: a coach may have recorded a result meanwhile.
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("online", onReturn);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("online", onReturn);
    };
  }, [refresh]);

  return (
    <Context.Provider
      value={{ profileId, isMember, fullName, fightName, challenges, participations, results, branches, photo, seasonId, season, joinable, isForMe, refresh, group }}
    >
      {children}
    </Context.Provider>
  );
}

export function useMemberData(): MemberData {
  const value = useContext(Context);
  if (!value) throw new Error("useMemberData must be used inside MemberDataProvider");
  return value;
}

/** Approved standings of one competition. Null waits. */
export function useStandings(challengeId: string | null): Query<ChallengeLeaderboardEntry[]> {
  const { group } = useMemberData();
  return useQuery(group, challengeId ? `standings:${challengeId}` : null, () => getChallengesModule().getChallengeLeaderboard.execute(challengeId ?? ""));
}

/** The note a reviewer left on a result that was not approved. Undefined while it loads, null when there is none to show. */
export function useReviewNote(result: { id: string; challengeId: string } | null): string | null | undefined {
  const { group } = useMemberData();
  const reviews = useQuery(group, result ? `reviews:${result.challengeId}` : null, () =>
    getChallengesModule().listChallengeResultReviews.execute(result?.challengeId ?? ""),
  );
  if (result && !reviews.data && !reviews.failed) return undefined;
  return reviews.data?.filter((r) => r.resultId === result?.id && r.decision === "rejected").at(-1)?.notes?.trim() || null;
}

export interface JoinOutcome {
  ok: boolean;
  message: string;
}

/** Entering a competition. The database decides; its answer is shown as it came. */
export function useJoin() {
  const { refresh } = useMemberData();
  const ownBranchId = useAuthStore((state) => state.branchId);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<JoinOutcome | null>(null);
  const isBusy = useRef(false);

  /** True when the member is now in. */
  async function join(challenge: ChallengeListItem): Promise<boolean> {
    if (isBusy.current) return false;
    setOutcome(null);
    // A GLOBAL competition takes no branch; the others take the member's own.
    const branchId = challenge.scope === "GLOBAL" ? null : ownBranchId;
    if (challenge.scope !== "GLOBAL" && !branchId) {
      setOutcome({ ok: false, message: copy.compete.noBranch });
      return false;
    }
    isBusy.current = true;
    setBusyId(challenge.id);
    const result = await getChallengesModule().requestChallengeParticipation.execute({ challengeId: challenge.id, branchId });
    let isIn = false;
    if (result.isErr) {
      setOutcome({ ok: false, message: result.error.message });
    } else {
      isIn = result.value.status === "approved";
      // The new state first, so the button is not offered again for a moment.
      await refresh();
      setOutcome({ ok: isIn, message: isIn ? copy.compete.joinedNotice(challenge.title) : copy.compete.refusedNotice(challenge.title, result.value.eligibilityReason) });
    }
    setBusyId(null);
    isBusy.current = false;
    return isIn;
  }

  return { join, busyId, outcome };
}
