import { ok } from "@9thround/shared-kernel";
import type { Result, UseCase } from "@9thround/shared-kernel";
import type { MembershipType } from "../domain/membership-type";
import type { MembershipTypesRepository } from "../domain/membership-types-repository";

export interface ListMembershipTypesInput {
  /** true only for the member page, which needs Upgrade-only packages for its Upgrade list. Default: hidden. */
  includeUpgradeOnly?: boolean;
}

export class ListMembershipTypesUseCase implements UseCase<ListMembershipTypesInput, MembershipType[]> {
  constructor(private readonly membershipTypes: MembershipTypesRepository) {}

  async execute(input: ListMembershipTypesInput = {}): Promise<Result<MembershipType[]>> {
    const result = await this.membershipTypes.listActive();
    if (!result.isOk || input.includeUpgradeOnly) return result;
    return ok(result.value.filter((type) => !type.upgradeOnly));
  }
}
