import type { ProgramType } from "./registration";

/** check_in_stats() (20261229000005_check_in_analytics.sql). Days and hours are Cairo time; weekday 0 = Saturday .. 6 = Friday. */
export interface CheckInStats {
  total: number;
  members: number;
  guests: number;
  uniqueMembers: number;
  daysCounted: number;
  dailyAverage: number;
  busiestDay: { day: string; count: number } | null;
  quietestDay: { day: string; count: number } | null;
  days: { day: string; members: number; guests: number }[];
  heatmap: { weekday: number; hour: number; count: number }[];
}

export interface CheckInTimelineEntry {
  kind: "member" | "guest";
  id: string;
  memberId: string | null;
  personName: string;
  programType: ProgramType | null;
  checkedInAt: Date;
  cairoDay: string;
  cairoTime: string;
  checkedInByName: string | null;
}

export interface CheckInAnalyticsQuery {
  branchId: string | null;
  from: string;
  to: string;
  programType: ProgramType | null;
}

export const GYM_WEEKDAYS = ["Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri"] as const;

function parse(iso: string): Date {
  const [y = 0, m = 1, d = 1] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function iso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Same as public.gym_weekday(): Saturday 0 .. Friday 6. */
export function gymWeekday(dayIso: string): number {
  return (parse(dayIso).getUTCDay() + 1) % 7;
}

/** The Saturday-to-Friday week that holds the day. */
export function gymWeek(dayIso: string): { start: string; end: string; days: string[] } {
  const start = parse(dayIso);
  start.setUTCDate(start.getUTCDate() - gymWeekday(dayIso));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(start);
    d.setUTCDate(start.getUTCDate() + i);
    return iso(d);
  });
  return { start: days[0] ?? dayIso, end: days[6] ?? dayIso, days };
}

export function shiftDays(dayIso: string, days: number): string {
  const d = parse(dayIso);
  d.setUTCDate(d.getUTCDate() + days);
  return iso(d);
}

/** 7 x 24 counts (rows Saturday..Friday), the hours that ever had a check-in (at least `minHours`), and the top count. */
export function heatmapGrid(
  cells: CheckInStats["heatmap"],
  defaultHours: { from: number; to: number } = { from: 6, to: 23 },
): { grid: number[][]; hours: number[]; max: number } {
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  let max = 0;
  let first = defaultHours.from;
  let last = defaultHours.to;
  for (const c of cells) {
    const row = grid[c.weekday];
    if (!row || c.hour < 0 || c.hour > 23) continue;
    row[c.hour] = c.count;
    max = Math.max(max, c.count);
    if (c.count > 0) {
      first = Math.min(first, c.hour);
      last = Math.max(last, c.hour);
    }
  }
  const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  return { grid, hours, max };
}

/** Timeline rows grouped by Cairo day, in time order. */
export function groupByDay(entries: CheckInTimelineEntry[]): Map<string, CheckInTimelineEntry[]> {
  const out = new Map<string, CheckInTimelineEntry[]>();
  for (const e of [...entries].sort((a, b) => a.checkedInAt.getTime() - b.checkedInAt.getTime())) {
    const list = out.get(e.cairoDay) ?? [];
    list.push(e);
    out.set(e.cairoDay, list);
  }
  return out;
}
