import { ok } from "@9thround/shared-kernel";
import type { Result, UseCase } from "@9thround/shared-kernel";
import type { SmartCoachRepository } from "../domain/smart-coach-repository";
import type { MemberSearchHit } from "../domain/smart-coach";

/** Name or member code (phone only for roles that already see phones; never returned). Under 2 characters = no query. */
export class SearchTrainingMembersUseCase implements UseCase<string, MemberSearchHit[]> {
  constructor(private readonly repo: SmartCoachRepository) {}

  async execute(term: string): Promise<Result<MemberSearchHit[]>> {
    const trimmed = term.trim();
    if (trimmed.length < 2) return ok([]);
    return this.repo.searchMembers(trimmed);
  }
}
