import { err, ok } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import type { ProgramType } from "../domain/registration";
import type { MemberReferral, SourceReportRow } from "../domain/referral-source";
import { rpcError } from "./rpc-error";

interface ReportRow {
  month: string;
  referral_source: SourceReportRow["source"];
  new_members: number;
  memberships_sold: number;
  sold_value: number;
  average_price: number;
  collected: number;
  renewed: number;
  renewal_rate: number;
}

export function toSourceReportRow(r: ReportRow): SourceReportRow {
  return {
    month: r.month,
    source: r.referral_source,
    newMembers: Number(r.new_members),
    membershipsSold: Number(r.memberships_sold),
    soldValue: Number(r.sold_value),
    averagePrice: Number(r.average_price),
    collected: Number(r.collected),
    renewed: Number(r.renewed),
    renewalRate: Number(r.renewal_rate),
  };
}

/** set_member_referral_source() and members_by_source_report() (20261229000004_member_referral_source.sql). */
export class SupabaseReferralSourceRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  async setForMember(memberId: string, referral: MemberReferral): Promise<Result<void>> {
    const { error } = await this.client.rpc("set_member_referral_source" as never, {
      p_member_id: memberId,
      p_referral_source: referral.source,
      p_referral_detail: referral.detail?.trim() || null,
      p_referred_by_member_id: referral.referredByMemberId,
    } as never);
    if (error) return err(rpcError(error.message, "SET_REFERRAL_SOURCE_FAILED"));
    return ok(undefined);
  }

  /** branchId null = every branch (super admin only; the database scopes everyone else). */
  async report(input: { from: string; to: string; branchId: string | null; programType: ProgramType | null }): Promise<Result<SourceReportRow[]>> {
    const { data, error } = await this.client.rpc("members_by_source_report" as never, {
      p_from: input.from,
      p_to: input.to,
      p_branch_id: input.branchId,
      p_program_type: input.programType,
    } as never);
    if (error) return err(rpcError(error.message, "SOURCE_REPORT_FAILED"));
    return ok(((data ?? []) as unknown as ReportRow[]).map(toSourceReportRow));
  }
}
