import type { Result } from "@9thround/shared-kernel";
import type { MembershipType } from "./membership-type";

export interface MembershipTypesRepository {
  listActive(): Promise<Result<MembershipType[]>>;
}

/** Package settings a super admin can change (RLS "super_admin manages membership types"). */
export interface MembershipTypeSettingsRepository {
  updateFreezeAllowance(typeId: string, days: number, times: number): Promise<Result<void>>;
  updateGuestPasses(typeId: string, passes: number): Promise<Result<void>>;
}
