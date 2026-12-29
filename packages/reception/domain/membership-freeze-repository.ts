import type { Result } from "@9thround/shared-kernel";
import type { FreezeMembershipInput, MembershipFreeze, SetFreezeAllowanceInput } from "./membership-freeze";

export interface MembershipFreezeRepository {
  listForMember(memberId: string): Promise<Result<MembershipFreeze[]>>;
  freeze(input: FreezeMembershipInput): Promise<Result<MembershipFreeze>>;
  /** endDate = first day back; null = today. */
  unfreeze(freezeId: string, endDate: string | null): Promise<Result<MembershipFreeze>>;
  cancel(freezeId: string): Promise<Result<MembershipFreeze>>;
  setAllowance(input: SetFreezeAllowanceInput): Promise<Result<void>>;
}
