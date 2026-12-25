import type { Result } from "@9thround/shared-kernel";

/** The coaches approved to record results in one competition. */
export interface ChallengeCoachRepository {
  /** Profile ids of the approved coaches. Staff only (row-level policy). */
  list(challengeId: string): Promise<Result<string[]>>;
  /** Branch Manager (own branch's competition) or Super Admin; checked by set_challenge_coach(). */
  setApproved(challengeId: string, coachId: string, approved: boolean): Promise<Result<void>>;
}
