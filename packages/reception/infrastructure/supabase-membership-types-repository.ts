import { domainError, err, ok } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import type { MembershipTypeSettingsRepository, MembershipTypesRepository } from "../domain/membership-types-repository";
import type { MembershipType } from "../domain/membership-type";

export class SupabaseMembershipTypesRepository implements MembershipTypesRepository, MembershipTypeSettingsRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  async listActive(): Promise<Result<MembershipType[]>> {
    const { data, error } = await this.client
      .from("membership_types")
      .select("id, name, duration_days, price, upgrade_only, freeze_days_allowed, freeze_times_allowed, guest_passes_included")
      .eq("is_active", true)
      .order("duration_days", { ascending: true });

    if (error) {
      return err(domainError("MEMBERSHIP_TYPES_QUERY_FAILED", error.message));
    }

    return ok(
      data.map((row) => ({
        id: row.id,
        name: row.name,
        durationDays: row.duration_days,
        price: Number(row.price),
        upgradeOnly: row.upgrade_only === true,
        freezeDaysAllowed: Number((row as { freeze_days_allowed?: number | null }).freeze_days_allowed ?? 0),
        freezeTimesAllowed: Number((row as { freeze_times_allowed?: number | null }).freeze_times_allowed ?? 0),
        guestPassesIncluded: Number((row as { guest_passes_included?: number | null }).guest_passes_included ?? 0),
      })),
    );
  }

  /** Super admin only (RLS "super_admin manages membership types"). */
  async updateFreezeAllowance(typeId: string, days: number, times: number): Promise<Result<void>> {
    const { error } = await this.client
      .from("membership_types")
      .update({ freeze_days_allowed: days, freeze_times_allowed: times } as never)
      .eq("id", typeId);
    if (error) return err(domainError("UPDATE_MEMBERSHIP_TYPE_FAILED", error.message));
    return ok(undefined);
  }

  async updateGuestPasses(typeId: string, passes: number): Promise<Result<void>> {
    const { error } = await this.client
      .from("membership_types")
      .update({ guest_passes_included: passes } as never)
      .eq("id", typeId);
    if (error) return err(domainError("UPDATE_MEMBERSHIP_TYPE_FAILED", error.message));
    return ok(undefined);
  }
}
