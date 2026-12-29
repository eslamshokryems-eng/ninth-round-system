import { err, ok, round2 } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import type {
  TransferInput,
  TransferPreview,
  TransferReceiver,
  TransferRequest,
  TransferResult,
  TransferSettings,
} from "../domain/membership-transfer";
import type { SalePayment } from "@9thround/shared-kernel";
import { rpcError } from "./rpc-error";

function receiverArgs(r: TransferReceiver) {
  return {
    p_to_member_id: r.memberId,
    p_new_member: r.newMember ? { full_name: r.newMember.fullName.trim(), phone: r.newMember.phone.trim(), gender: r.newMember.gender } : null,
  };
}

function paymentsArg(payments: SalePayment[]) {
  return payments.length ? payments.map((p) => ({ method: p.method, amount: round2(p.amount), reference: p.reference?.trim() || null })) : null;
}

function toResult(data: unknown): TransferResult {
  const r = (Array.isArray(data) ? data[0] : data) as Record<string, unknown>;
  return {
    newMembershipId: String(r.new_membership_id),
    receiverMemberId: String(r.receiver_member_id),
    startDate: String(r.start_date),
    endDate: String(r.end_date),
    transferDays: Number(r.transfer_days),
    receiptNumber: String(r.receipt_number),
  };
}

/** Membership transfer RPCs (20261229000007_membership_transfer.sql). */
export class SupabaseMembershipTransferRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  private rpc(fn: string, args: Record<string, unknown>) {
    return this.client.rpc(fn as never, args as never);
  }

  async preview(membershipId: string, includeBonus: boolean): Promise<Result<TransferPreview>> {
    const { data, error } = await this.rpc("preview_membership_transfer", { p_membership_id: membershipId, p_include_bonus: includeBonus });
    if (error) return err(rpcError(error.message, "TRANSFER_PREVIEW_FAILED"));
    const r = (Array.isArray(data) ? data[0] : data) as Record<string, unknown>;
    return ok({
      membershipId: String(r.membership_id),
      memberId: String(r.member_id),
      memberName: String(r.member_name ?? ""),
      daysLeft: Number(r.days_left),
      paidDaysLeft: Number(r.paid_days_left),
      bonusDaysLeft: Number(r.bonus_days_left),
      transferDays: Number(r.transfer_days),
      newStartDate: String(r.new_start_date),
      newEndDate: String(r.new_end_date),
      fee: Number(r.fee),
      allowed: Boolean(r.allowed),
      minDaysLeft: Number(r.min_days_left),
      problem: (r.problem as string | null) ?? null,
    });
  }

  async transfer(input: TransferInput): Promise<Result<TransferResult>> {
    const { data, error } = await this.rpc("transfer_membership", {
      p_membership_id: input.membershipId,
      ...receiverArgs(input.receiver),
      p_include_bonus: input.includeBonus,
      p_fee: round2(input.fee),
      p_payments: paymentsArg(input.payments),
      p_reason: input.reason.trim(),
    });
    if (error) return err(rpcError(error.message, "TRANSFER_FAILED"));
    return ok(toResult(data));
  }

  async request(input: Omit<TransferInput, "fee" | "payments">): Promise<Result<string>> {
    const { data, error } = await this.rpc("request_membership_transfer", {
      p_membership_id: input.membershipId,
      ...receiverArgs(input.receiver),
      p_include_bonus: input.includeBonus,
      p_reason: input.reason.trim(),
    });
    if (error) return err(rpcError(error.message, "TRANSFER_REQUEST_FAILED"));
    return ok(String(data));
  }

  async pendingFor(membershipId: string): Promise<Result<TransferRequest[]>> {
    const { data, error } = await this.client
      .from("membership_transfer_requests" as never)
      .select("id, from_membership_id, to_member_id, new_member, include_bonus, reason, status, requested_at")
      .eq("from_membership_id", membershipId)
      .eq("status", "pending");
    if (error) return err(rpcError(error.message, "TRANSFER_REQUESTS_FAILED"));
    return ok(
      ((data ?? []) as unknown as Record<string, unknown>[]).map((r) => ({
        id: String(r.id),
        fromMembershipId: String(r.from_membership_id),
        toMemberId: (r.to_member_id as string | null) ?? null,
        newMemberName: ((r.new_member as { full_name?: string } | null)?.full_name as string | undefined) ?? null,
        includeBonus: Boolean(r.include_bonus),
        reason: String(r.reason),
        status: r.status as TransferRequest["status"],
        requestedAt: String(r.requested_at),
      })),
    );
  }

  async approve(requestId: string, fee: number, payments: SalePayment[]): Promise<Result<TransferResult>> {
    const { data, error } = await this.rpc("approve_membership_transfer", {
      p_request_id: requestId,
      p_fee: round2(fee),
      p_payments: paymentsArg(payments),
    });
    if (error) return err(rpcError(error.message, "TRANSFER_FAILED"));
    return ok(toResult(data));
  }

  async reject(requestId: string, note: string | null): Promise<Result<void>> {
    const { error } = await this.rpc("reject_membership_transfer", { p_request_id: requestId, p_note: note });
    if (error) return err(rpcError(error.message, "TRANSFER_REJECT_FAILED"));
    return ok(undefined);
  }

  async settings(branchId: string): Promise<Result<TransferSettings>> {
    const { data, error } = await this.rpc("transfer_settings_for", { p_branch_id: branchId });
    if (error) return err(rpcError(error.message, "TRANSFER_SETTINGS_FAILED"));
    const r = (Array.isArray(data) ? data[0] : data) as Record<string, unknown>;
    return ok({ allowed: Boolean(r.allowed), minDaysLeft: Number(r.min_days_left), fee: Number(r.fee) });
  }

  async saveSettings(branchId: string, s: TransferSettings): Promise<Result<void>> {
    const { error } = await this.rpc("set_membership_transfer_settings", {
      p_branch_id: branchId,
      p_allowed: s.allowed,
      p_min_days_left: s.minDaysLeft,
      p_fee: round2(s.fee),
    });
    if (error) return err(rpcError(error.message, "TRANSFER_SETTINGS_FAILED"));
    return ok(undefined);
  }
}
