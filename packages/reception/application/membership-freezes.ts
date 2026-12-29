import { domainError, err } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { MembershipFreezeRepository } from "../domain/membership-freeze-repository";
import type { FreezeMembershipInput, MembershipFreeze, SetFreezeAllowanceInput } from "../domain/membership-freeze";

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Cheap checks before the network; freeze_membership() enforces the same rules, the allowance and permissions again. */
export function validateFreezeInput(input: FreezeMembershipInput): string | null {
  if (!input.membershipId) return "Choose a membership.";
  if (!DATE.test(input.startDate)) return "Enter a valid start date.";
  if (!Number.isInteger(input.days) || input.days < 1 || input.days > 365) return "Choose between 1 and 365 days.";
  return null;
}

/** Freeze / end freeze / cancel a scheduled freeze / change a membership's allowance. */
export class MembershipFreezes {
  constructor(private readonly repo: MembershipFreezeRepository) {}

  listForMember(memberId: string): Promise<Result<MembershipFreeze[]>> {
    return this.repo.listForMember(memberId);
  }

  async freeze(input: FreezeMembershipInput): Promise<Result<MembershipFreeze>> {
    const problem = validateFreezeInput(input);
    if (problem) return err(domainError("FREEZE_INVALID", problem));
    return this.repo.freeze({ ...input, reason: input.reason?.trim() || null });
  }

  unfreeze(freezeId: string, endDate: string | null = null): Promise<Result<MembershipFreeze>> {
    return this.repo.unfreeze(freezeId, endDate);
  }

  cancel(freezeId: string): Promise<Result<MembershipFreeze>> {
    return this.repo.cancel(freezeId);
  }

  async setAllowance(input: SetFreezeAllowanceInput): Promise<Result<void>> {
    if (!Number.isInteger(input.days) || input.days < 0 || input.days > 365 || !Number.isInteger(input.times) || input.times < 0 || input.times > 20) {
      return err(domainError("FREEZE_INVALID", "Days must be 0 to 365 and times 0 to 20."));
    }
    return this.repo.setAllowance(input);
  }
}
