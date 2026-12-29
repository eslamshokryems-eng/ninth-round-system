import { err, ok } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import type { GuestVisitRepository } from "../domain/guest-visit-repository";
import type { CheckInGuestInput, CheckInGuestOutput, GuestReportMonth, GuestTopHost, GuestVisit, GuestVisitType } from "../domain/guest-visit";
import { rpcError } from "./rpc-error";

interface GuestVisitRow {
  id: string;
  branch_id: string;
  visit_type: GuestVisitType;
  host_member_id: string | null;
  guest_name: string;
  guest_phone: string;
  visited_at: string;
  visit_day: string;
  lead_id: string | null;
  notes: string | null;
  host?: { full_name: string | null } | null;
  checked_in_by_profile?: { full_name: string | null } | null;
  lead?: { converted_member_id: string | null } | null;
}

const VISIT_SELECT =
  "id, branch_id, visit_type, host_member_id, guest_name, guest_phone, visited_at, visit_day, lead_id, notes, " +
  "host:members!guest_visits_host_member_id_fkey (full_name), checked_in_by_profile:profiles!guest_visits_checked_in_by_fkey (full_name), " +
  "lead:leads!guest_visits_lead_id_fkey (converted_member_id)";

const VISIT_SELECT_NO_LEAD =
  "id, branch_id, visit_type, host_member_id, guest_name, guest_phone, visited_at, visit_day, lead_id, notes, " +
  "host:members!guest_visits_host_member_id_fkey (full_name), checked_in_by_profile:profiles!guest_visits_checked_in_by_fkey (full_name)";

export function toGuestVisit(row: GuestVisitRow): GuestVisit {
  return {
    visitId: row.id,
    branchId: row.branch_id,
    visitType: row.visit_type,
    hostMemberId: row.host_member_id,
    hostName: row.host?.full_name ?? null,
    guestName: row.guest_name,
    guestPhone: row.guest_phone,
    visitedAt: row.visited_at,
    visitDay: row.visit_day,
    checkedInByName: row.checked_in_by_profile?.full_name ?? null,
    leadId: row.lead_id,
    convertedMemberId: row.lead?.converted_member_id ?? null,
    notes: row.notes,
  };
}

/** Writes only through check_in_guest() / set_membership_guest_passes(); reads respect guest_visits RLS. */
export class SupabaseGuestVisitRepository implements GuestVisitRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  private async rpc(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { message: string } | null }> {
    const { data, error } = await this.client.rpc(fn as never, args as never);
    return { data, error };
  }

  private async list(column: string, value: string, extra?: { column: string; value: string }): Promise<Result<GuestVisit[]>> {
    // A sales employee or coach cannot read every lead; fall back to visits without the lead embed when the embed is refused.
    for (const select of [VISIT_SELECT, VISIT_SELECT_NO_LEAD]) {
      let q = this.client.from("guest_visits").select(select).eq(column, value);
      if (extra) q = q.eq(extra.column, extra.value);
      const { data, error } = await q.order("visited_at", { ascending: false }).limit(500);
      if (!error) return ok(((data ?? []) as unknown as GuestVisitRow[]).map(toGuestVisit));
      if (select === VISIT_SELECT_NO_LEAD) return err(rpcError(error.message, "LIST_GUEST_VISITS_FAILED"));
    }
    return ok([]);
  }

  async checkIn(input: CheckInGuestInput): Promise<Result<CheckInGuestOutput>> {
    const { data, error } = await this.rpc("check_in_guest", {
      p_branch_id: input.branchId,
      p_visit_type: input.visitType,
      p_guest_name: input.guestName,
      p_guest_phone: input.guestPhone,
      p_host_member_id: input.hostMemberId,
      p_notes: input.notes,
    });
    if (error) return err(rpcError(error.message, "GUEST_CHECK_IN_FAILED"));
    const row = (Array.isArray(data) ? data[0] : data) as {
      guest_visit_id: string;
      lead_id: string;
      lead_created: boolean;
      assigned_to_name: string | null;
      host_name: string | null;
      passes_left: number | null;
    };
    return ok({
      visitId: row.guest_visit_id,
      leadId: row.lead_id,
      leadCreated: row.lead_created === true,
      assignedToName: row.assigned_to_name,
      hostName: row.host_name,
      passesLeft: row.passes_left,
    });
  }

  listForHost(memberId: string): Promise<Result<GuestVisit[]>> {
    return this.list("host_member_id", memberId);
  }

  listForLead(leadId: string): Promise<Result<GuestVisit[]>> {
    return this.list("lead_id", leadId);
  }

  listForDay(branchId: string, dayIso: string): Promise<Result<GuestVisit[]>> {
    return this.list("branch_id", branchId, { column: "visit_day", value: dayIso });
  }

  async report(branchId: string | null, fromIso: string, toIso: string): Promise<Result<GuestReportMonth[]>> {
    const { data, error } = await this.rpc("guest_visit_report", { p_branch_id: branchId, p_from: fromIso, p_to: toIso });
    if (error) return err(rpcError(error.message, "GUEST_REPORT_FAILED"));
    return ok(
      ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        month: String(r.month),
        visits: Number(r.visits),
        uniqueGuests: Number(r.unique_guests),
        invites: Number(r.invites),
        freeTrials: Number(r.free_trials),
        dayPasses: Number(r.day_passes),
        converted: Number(r.converted),
      })),
    );
  }

  async topHosts(branchId: string | null, fromIso: string, toIso: string): Promise<Result<GuestTopHost[]>> {
    const { data, error } = await this.rpc("guest_top_hosts", { p_branch_id: branchId, p_from: fromIso, p_to: toIso });
    if (error) return err(rpcError(error.message, "GUEST_REPORT_FAILED"));
    return ok(
      ((data ?? []) as Record<string, unknown>[]).map((r) => ({
        hostMemberId: String(r.host_member_id),
        hostName: String(r.host_name ?? ""),
        guests: Number(r.guests),
        converted: Number(r.converted),
      })),
    );
  }

  async setMembershipPasses(membershipId: string, total: number, reason: string | null): Promise<Result<void>> {
    const { error } = await this.rpc("set_membership_guest_passes", { p_membership_id: membershipId, p_total: total, p_reason: reason });
    if (error) return err(rpcError(error.message, "SET_GUEST_PASSES_FAILED"));
    return ok(undefined);
  }
}
