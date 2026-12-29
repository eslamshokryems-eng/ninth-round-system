import { domainError, err, ok } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import type { CheckInRepository } from "../domain/check-in-repository";
import type { CheckInHistoryEntry, CheckInMemberOutput, RecentCheckInEntry, TodayCheckInEntry } from "../domain/check-in";

// Most recent 500 visits — a cap, not a "last 500 only" product decision;
// matches this app's other list caps (e.g. members.list(), 200 rows).
// Nothing currently needs more than "how many/when has this member
// attended," and an unbounded query against check_ins (append-only,
// grows forever) would be an unnecessary full-history fetch for that.
const HISTORY_LIMIT = 500;

interface CheckInHistoryRow {
  id: string;
  checked_in_at: string;
  // `checked_in_by` is a to-one embed (the FK is on check_ins, pointing at
  // profiles) — real PostgREST returns a single object, not an array; see
  // supabase-expiring-membership-repository.ts's comment for the full
  // explanation of why this is cast rather than trusted from supabase-js's
  // own (unreliable, `Relationships`-metadata-less) inferred type.
  profiles: { full_name: string | null } | null;
}

interface RecentCheckInRow {
  id: string;
  member_id: string;
  checked_in_at: string;
  // `members` is a to-one embed (the FK is on check_ins, pointing at
  // members) — same reasoning as `profiles` above.
  members: { full_name: string } | null;
}

export class SupabaseCheckInRepository implements CheckInRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  async checkIn(memberId: string): Promise<Result<CheckInMemberOutput>> {
    const { data, error } = await this.client.rpc("check_in_member", { p_member_id: memberId }).single();

    if (error) {
      if (error.message.includes("NO_ACTIVE_MEMBERSHIP")) {
        return err(domainError("NO_ACTIVE_MEMBERSHIP", "This member has no active membership."));
      }
      if (error.message.includes("MEMBERSHIP_FROZEN")) {
        // The message is the first day back ("YYYY-MM-DD"), so screens can name it.
        const until = /\d{4}-\d{2}-\d{2}/.exec(error.message)?.[0] ?? "";
        return err(domainError("MEMBERSHIP_FROZEN", until));
      }
      return err(domainError("CHECK_IN_FAILED", error.message));
    }

    // Same supabase-js RPC .single() typing quirk as the other RPC-backed repositories.
    const row = data as { check_in_id: string; checked_in_at: string; already_checked_in?: boolean };
    return ok({ checkInId: row.check_in_id, checkedInAt: row.checked_in_at, alreadyCheckedIn: row.already_checked_in === true });
  }

  async listByMember(memberId: string): Promise<Result<CheckInHistoryEntry[]>> {
    const { data, error } = await this.client
      .from("check_ins")
      .select("id, checked_in_at, profiles:checked_in_by (full_name)")
      .eq("member_id", memberId)
      .order("checked_in_at", { ascending: false })
      .limit(HISTORY_LIMIT);

    if (error) return err(domainError("LIST_CHECK_INS_FAILED", error.message));

    return ok(
      (data as unknown as CheckInHistoryRow[]).map((row) => ({
        checkInId: row.id,
        checkedInAt: new Date(row.checked_in_at),
        checkedInByName: row.profiles?.full_name ?? null,
      })),
    );
  }

  async listRecent(limit: number): Promise<Result<RecentCheckInEntry[]>> {
    const { data, error } = await this.client
      .from("check_ins")
      .select("id, member_id, checked_in_at, members:member_id (full_name)")
      .order("checked_in_at", { ascending: false })
      .limit(limit);

    if (error) return err(domainError("LIST_CHECK_INS_FAILED", error.message));

    return ok(
      (data as unknown as RecentCheckInRow[]).map((row) => ({
        checkInId: row.id,
        memberId: row.member_id,
        memberName: row.members?.full_name ?? "—",
        checkedInAt: new Date(row.checked_in_at),
      })),
    );
  }

  async listByDateRange(startDate: string, endDate: string): Promise<Result<RecentCheckInEntry[]>> {
    const { data, error } = await this.client
      .from("check_ins")
      .select("id, member_id, checked_in_at, members:member_id (full_name)")
      .gte("checked_in_at", startDate)
      .lte("checked_in_at", `${endDate}T23:59:59.999`)
      .order("checked_in_at", { ascending: true })
      .limit(5000);

    if (error) return err(domainError("LIST_CHECK_INS_FAILED", error.message));

    return ok(
      (data as unknown as RecentCheckInRow[]).map((row) => ({
        checkInId: row.id,
        memberId: row.member_id,
        memberName: row.members?.full_name ?? "—",
        checkedInAt: new Date(row.checked_in_at),
      })),
    );
  }

  async listToday(): Promise<Result<TodayCheckInEntry[]>> {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    const { data, error } = await this.client
      .from("check_ins")
      .select("checked_in_at")
      .gte("checked_in_at", startOfDay.toISOString())
      .order("checked_in_at", { ascending: true });

    if (error) return err(domainError("LIST_CHECK_INS_FAILED", error.message));

    return ok((data ?? []).map((row) => ({ checkedInAt: new Date(row.checked_in_at) })));
  }
}
