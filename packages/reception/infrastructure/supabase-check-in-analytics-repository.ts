import { err, ok } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import type { CheckInAnalyticsQuery, CheckInStats, CheckInTimelineEntry } from "../domain/check-in-analytics";
import { rpcError } from "./rpc-error";

interface StatsJson {
  total: number;
  members: number;
  guests: number;
  unique_members: number;
  days_counted: number;
  daily_average: number;
  busiest_day: { day: string; count: number } | null;
  quietest_day: { day: string; count: number } | null;
  days: { day: string; members: number; guests: number }[];
  heatmap: { weekday: number; hour: number; count: number }[];
}

export function toCheckInStats(j: StatsJson): CheckInStats {
  const day = (d: { day: string; count: number } | null) => (d ? { day: d.day, count: Number(d.count) } : null);
  return {
    total: Number(j.total),
    members: Number(j.members),
    guests: Number(j.guests),
    uniqueMembers: Number(j.unique_members),
    daysCounted: Number(j.days_counted),
    dailyAverage: Number(j.daily_average),
    busiestDay: day(j.busiest_day),
    quietestDay: day(j.quietest_day),
    days: (j.days ?? []).map((d) => ({ day: d.day, members: Number(d.members), guests: Number(d.guests) })),
    heatmap: (j.heatmap ?? []).map((c) => ({ weekday: Number(c.weekday), hour: Number(c.hour), count: Number(c.count) })),
  };
}

interface TimelineRow {
  kind: "member" | "guest";
  id: string;
  member_id: string | null;
  person_name: string;
  program_type: CheckInTimelineEntry["programType"];
  checked_in_at: string;
  cairo_day: string;
  cairo_time: string;
  checked_in_by_name: string | null;
}

/** check_in_stats() / check_in_timeline(): read only, the database decides who may see which branch and range. */
export class SupabaseCheckInAnalyticsRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  async stats(q: CheckInAnalyticsQuery): Promise<Result<CheckInStats>> {
    const { data, error } = await this.client.rpc("check_in_stats" as never, {
      p_branch_id: q.branchId,
      p_from: q.from,
      p_to: q.to,
      p_program_type: q.programType,
    } as never);
    if (error) return err(rpcError(error.message, "CHECK_IN_STATS_FAILED"));
    return ok(toCheckInStats(data as unknown as StatsJson));
  }

  async timeline(
    q: CheckInAnalyticsQuery & { kind?: "member" | "guest" | null; weekday?: number | null; hour?: number | null },
  ): Promise<Result<CheckInTimelineEntry[]>> {
    const { data, error } = await this.client.rpc("check_in_timeline" as never, {
      p_branch_id: q.branchId,
      p_from: q.from,
      p_to: q.to,
      p_program_type: q.programType,
      p_kind: q.kind ?? null,
      p_weekday: q.weekday ?? null,
      p_hour: q.hour ?? null,
    } as never);
    if (error) return err(rpcError(error.message, "CHECK_IN_TIMELINE_FAILED"));
    return ok(
      ((data ?? []) as unknown as TimelineRow[]).map((r) => ({
        kind: r.kind,
        id: r.id,
        memberId: r.member_id,
        personName: r.person_name,
        programType: r.program_type,
        checkedInAt: new Date(r.checked_in_at),
        cairoDay: r.cairo_day,
        cairoTime: r.cairo_time,
        checkedInByName: r.checked_in_by_name,
      })),
    );
  }
}
