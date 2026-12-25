import type { Result, UseCase } from "@9thround/shared-kernel";
import type { ChallengeCoachRepository } from "../domain/challenge-coach-repository";

export class ListChallengeCoachesUseCase implements UseCase<string, string[]> {
  constructor(private readonly coaches: ChallengeCoachRepository) {}

  async execute(challengeId: string): Promise<Result<string[]>> {
    return this.coaches.list(challengeId);
  }
}

export interface SetChallengeCoachInput {
  challengeId: string;
  coachId: string;
  approved: boolean;
}

export class SetChallengeCoachUseCase implements UseCase<SetChallengeCoachInput, void> {
  constructor(private readonly coaches: ChallengeCoachRepository) {}

  async execute(input: SetChallengeCoachInput): Promise<Result<void>> {
    return this.coaches.setApproved(input.challengeId, input.coachId, input.approved);
  }
}
