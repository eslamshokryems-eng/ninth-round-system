import { domainError, err, ok } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import type { ChallengeCoachRepository } from "../domain/challenge-coach-repository";

export class SupabaseChallengeCoachRepository implements ChallengeCoachRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  async list(challengeId: string): Promise<Result<string[]>> {
    const { data, error } = await this.client.from("challenge_coaches").select("coach_id").eq("challenge_id", challengeId);
    if (error) return err(domainError("CHALLENGE_COACHES_LIST_FAILED", error.message));
    return ok(((data ?? []) as { coach_id: string }[]).map((row) => row.coach_id));
  }

  async setApproved(challengeId: string, coachId: string, approved: boolean): Promise<Result<void>> {
    const { error } = await this.client.rpc("set_challenge_coach", {
      p_challenge_id: challengeId,
      p_coach_id: coachId,
      p_approved: approved,
    });
    if (error) return err(domainError("CHALLENGE_COACH_UPDATE_FAILED", error.message));
    return ok(undefined);
  }
}
