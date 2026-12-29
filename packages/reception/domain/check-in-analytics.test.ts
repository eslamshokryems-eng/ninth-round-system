import { describe, expect, it } from "vitest";
import { groupByDay, gymWeek, gymWeekday, heatmapGrid, shiftDays, type CheckInTimelineEntry } from "./check-in-analytics";
import { toCheckInStats } from "../infrastructure/supabase-check-in-analytics-repository";

describe("check-in analytics", () => {
  it("weeks run Saturday to Friday", () => {
    expect(gymWeekday("2026-12-05")).toBe(0);
    expect(gymWeekday("2026-12-11")).toBe(6);
    expect(gymWeek("2026-12-08")).toMatchObject({ start: "2026-12-05", end: "2026-12-11" });
    expect(gymWeek("2026-12-05").days).toHaveLength(7);
    expect(shiftDays("2026-12-31", 1)).toBe("2027-01-01");
  });

  it("builds a 7 x 24 heatmap and widens the hours to fit late check-ins", () => {
    const { grid, hours, max } = heatmapGrid([
      { weekday: 0, hour: 8, count: 2 },
      { weekday: 3, hour: 0, count: 1 },
    ]);
    expect(grid[0]?.[8]).toBe(2);
    expect(grid[3]?.[0]).toBe(1);
    expect(hours[0]).toBe(0);
    expect(hours.at(-1)).toBe(23);
    expect(max).toBe(2);
  });

  it("groups the timeline by Cairo day in time order", () => {
    const e = (id: string, day: string, at: string): CheckInTimelineEntry => ({
      kind: "member", id, memberId: id, personName: id, programType: null, checkedInAt: new Date(at), cairoDay: day, cairoTime: "", checkedInByName: null,
    });
    const g = groupByDay([e("b", "2026-12-06", "2026-12-06T21:30:00Z"), e("a", "2026-12-06", "2026-12-06T06:00:00Z"), e("c", "2026-12-08", "2026-12-07T22:30:00Z")]);
    expect([...g.keys()]).toEqual(["2026-12-06", "2026-12-08"]);
    expect(g.get("2026-12-06")?.map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("maps the stats json", () => {
    const s = toCheckInStats({
      total: 7, members: 6, guests: 1, unique_members: 3, days_counted: 7, daily_average: 1,
      busiest_day: { day: "2026-12-05", count: 4 }, quietest_day: null,
      days: [{ day: "2026-12-05", members: 3, guests: 1 }], heatmap: [{ weekday: 0, hour: 8, count: 2 }],
    });
    expect(s.busiestDay).toEqual({ day: "2026-12-05", count: 4 });
    expect(s.quietestDay).toBeNull();
    expect(s.uniqueMembers).toBe(3);
  });
});
