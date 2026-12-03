import type { Result, UseCase } from "@9thround/shared-kernel";
import type { ExpiringMembership, ExpiringMembershipExport } from "../domain/expiring-membership";
import type { ExpiringMembershipRepository } from "../domain/expiring-membership-repository";

export class ListExpiringMembershipsUseCase implements UseCase<string, ExpiringMembership[]> {
  constructor(private readonly memberships: ExpiringMembershipRepository) {}

  async execute(branchId: string): Promise<Result<ExpiringMembership[]>> {
    return this.memberships.list(branchId);
  }
}

/** Export to Excel: every membership on the Expiring page (no display cap), with the export columns. */
export class ExportExpiringMembershipsUseCase implements UseCase<string, ExpiringMembershipExport[]> {
  constructor(private readonly memberships: ExpiringMembershipRepository) {}

  async execute(branchId: string): Promise<Result<ExpiringMembershipExport[]>> {
    return this.memberships.listAll(branchId);
  }
}
