import { err, ok } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import type { MembershipFreezeRepository } from "../domain/membership-freeze-repository";
import type { FreezeMembershipInput, MembershipFreeze, SetFreezeAllowanceInput } from "../domain/membership-freeze";
import { rpcError } from "./rpc-error";

interface FreezeRow {
  id: string;
  membership_id: string;
  start_date: string;
  planned_days: number;
  end_date: string | null;
  actual_days: number | null;
  reason: string | null;
  over_allowance: boolean;
  created_at: string;
  cancelled_at: string | null;
  created_by_profile?: { full_name: string | null } | null;
  ended_by_profile?: { full_name: string | null } | null;
}

const FREEZE_SELECT =
  "id, membership_id, start_date, planned_days, end_date, actual_days, reason, over_allowance, created_at, cancelled_at, " +
  "created_by_profile:profiles!membership_freezes_created_by_fkey (full_name), ended_by_profile:profiles!membership_freezes_ended_by_fkey (full_name)";

export function toFreeze(row: FreezeRow): MembershipFreeze {
  return {
    freezeId: row.id,
    membershipId: row.membership_id,
    startDate: row.start_date,
    plannedDays: row.planned_days,
    endDate: row.end_date,
    actualDays: row.actual_days,
    reason: row.reason,
    overAllowance: row.over_allowance === true,
    createdAt: row.created_at,
    createdByName: row.created_by_profile?.full_name ?? null,
    endedByName: row.ended_by_profile?.full_name ?? null,
    cancelledAt: row.cancelled_at,
  };
}

/**
 * Freeze writes go through the database functions only (freeze_membership / unfreeze_membership /
 * cancel_membership_freeze / set_membership_freeze_allowance); they check the role, the branch and the allowance and
 * write the audit log. The functions are not in the hand-authored Database type, hence `as never` (same as the Smart Coach repository).
 */
export class SupabaseMembershipFreezeRepository implements MembershipFreezeRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  private async rpc(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { message: string } | null }> {
    const { data, error } = await this.client.rpc(fn as never, args as never);
    return { data, error };
  }

  async listForMember(memberId: string): Promise<Result<MembershipFreeze[]>> {
    const { data: ms, error: msError } = await this.client.from("memberships").select("id").eq("member_id", memberId);
    if (msError) return err(rpcError(msError.message, "LIST_FREEZES_FAILED"));
    const ids = (ms as { id: string }[] | null)?.map((m) => m.id) ?? [];
    if (ids.length === 0) return ok([]);
    const { data, error } = await this.client
      .from("membership_freezes")
      .select(FREEZE_SELECT)
      .in("membership_id", ids)
      .order("start_date", { ascending: false });
    if (error) return err(rpcError(error.message, "LIST_FREEZES_FAILED"));
    return ok(((data ?? []) as unknown as FreezeRow[]).map(toFreeze));
  }

  async freeze(input: FreezeMembershipInput): Promise<Result<MembershipFreeze>> {
    const { data, error } = await this.rpc("freeze_membership", {
      p_membership_id: input.membershipId,
      p_start_date: input.startDate,
      p_days: input.days,
      p_reason: input.reason,
    });
    if (error) return err(rpcError(error.message, "FREEZE_FAILED"));
    return ok(toFreeze(data as FreezeRow));
  }

  async unfreeze(freezeId: string, endDate: string | null): Promise<Result<MembershipFreeze>> {
    const { data, error } = await this.rpc("unfreeze_membership", { p_freeze_id: freezeId, p_end_date: endDate });
    if (error) return err(rpcError(error.message, "UNFREEZE_FAILED"));
    return ok(toFreeze(data as FreezeRow));
  }

  async cancel(freezeId: string): Promise<Result<MembershipFreeze>> {
    const { data, error } = await this.rpc("cancel_membership_freeze", { p_freeze_id: freezeId });
    if (error) return err(rpcError(error.message, "CANCEL_FREEZE_FAILED"));
    return ok(toFreeze(data as FreezeRow));
  }

  async setAllowance(input: SetFreezeAllowanceInput): Promise<Result<void>> {
    const { error } = await this.rpc("set_membership_freeze_allowance", {
      p_membership_id: input.membershipId,
      p_days: input.days,
      p_times: input.times,
      p_reason: input.reason,
    });
    if (error) return err(rpcError(error.message, "SET_FREEZE_ALLOWANCE_FAILED"));
    return ok(undefined);
  }
}
