import { domainError, err } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { GuestVisitRepository } from "../domain/guest-visit-repository";
import { normalizeEgMobile, type CheckInGuestInput, type CheckInGuestOutput, type GuestReportMonth, type GuestTopHost, type GuestVisit } from "../domain/guest-visit";

/** Cheap checks before the network; check_in_guest() checks the same and everything else (passes, branch, trial window). */
export function validateGuestInput(input: CheckInGuestInput): string | null {
  if (!input.branchId) return "Your account has no branch.";
  if (input.guestName.trim().length < 2) return "Enter the guest's name.";
  if (!normalizeEgMobile(input.guestPhone)) return "Enter an Egyptian mobile number (11 digits starting 01).";
  if (input.visitType === "member_invite" && !input.hostMemberId) return "Choose the member who invited the guest.";
  return null;
}

export class GuestVisits {
  constructor(private readonly repo: GuestVisitRepository) {}

  async checkIn(input: CheckInGuestInput): Promise<Result<CheckInGuestOutput>> {
    const problem = validateGuestInput(input);
    if (problem) return err(domainError("GUEST_INVALID", problem));
    const phone = normalizeEgMobile(input.guestPhone) ?? input.guestPhone;
    return this.repo.checkIn({
      ...input,
      guestName: input.guestName.trim(),
      guestPhone: phone,
      hostMemberId: input.visitType === "member_invite" ? input.hostMemberId : null,
      notes: input.notes?.trim() || null,
    });
  }

  listForHost(memberId: string): Promise<Result<GuestVisit[]>> {
    return this.repo.listForHost(memberId);
  }

  listForLead(leadId: string): Promise<Result<GuestVisit[]>> {
    return this.repo.listForLead(leadId);
  }

  listForDay(branchId: string, dayIso: string): Promise<Result<GuestVisit[]>> {
    return this.repo.listForDay(branchId, dayIso);
  }

  report(branchId: string | null, fromIso: string, toIso: string): Promise<Result<GuestReportMonth[]>> {
    return this.repo.report(branchId, fromIso, toIso);
  }

  topHosts(branchId: string | null, fromIso: string, toIso: string): Promise<Result<GuestTopHost[]>> {
    return this.repo.topHosts(branchId, fromIso, toIso);
  }

  async setMembershipPasses(membershipId: string, total: number, reason: string | null): Promise<Result<void>> {
    if (!Number.isInteger(total) || total < 0 || total > 100) return err(domainError("GUEST_INVALID", "Passes must be 0 to 100."));
    return this.repo.setMembershipPasses(membershipId, total, reason?.trim() || null);
  }
}
