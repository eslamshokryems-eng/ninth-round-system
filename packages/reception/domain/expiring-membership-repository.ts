import type { Result } from "@9thround/shared-kernel";
import type { ExpiringMembership, ExpiringMembershipExport } from "./expiring-membership";

export interface ExpiringMembershipRepository {
  /** Active memberships ending within the next 7 days (matches reception_dashboard_stats' "expiring this week" window), soonest first. */
  list(branchId: string): Promise<Result<ExpiringMembership[]>>;
  /** The same rows as list() (same branch, status and 7-day window) without the 100-row cap, with the export columns. */
  listAll(branchId: string): Promise<Result<ExpiringMembershipExport[]>>;
}
