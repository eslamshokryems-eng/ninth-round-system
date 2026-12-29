import type { Result } from "@9thround/shared-kernel";
import type { CheckInGuestInput, CheckInGuestOutput, GuestReportMonth, GuestTopHost, GuestVisit } from "./guest-visit";

export interface GuestVisitRepository {
  checkIn(input: CheckInGuestInput): Promise<Result<CheckInGuestOutput>>;
  /** Guests a member brought (host history). */
  listForHost(memberId: string): Promise<Result<GuestVisit[]>>;
  /** Visits linked to a sales lead. */
  listForLead(leadId: string): Promise<Result<GuestVisit[]>>;
  /** A branch's visits on one Cairo calendar day, newest first. */
  listForDay(branchId: string, dayIso: string): Promise<Result<GuestVisit[]>>;
  report(branchId: string | null, fromIso: string, toIso: string): Promise<Result<GuestReportMonth[]>>;
  topHosts(branchId: string | null, fromIso: string, toIso: string): Promise<Result<GuestTopHost[]>>;
  setMembershipPasses(membershipId: string, total: number, reason: string | null): Promise<Result<void>>;
}
