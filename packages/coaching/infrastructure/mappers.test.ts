import { describe, expect, it } from "vitest";
import { toCheckInCard, toMemberProfile, toSnapshot } from "./mappers";

describe("toMemberProfile", () => {
  it("maps the training profile and ignores any field it does not name", () => {
    const p = toMemberProfile({
      member: { id: "m1", full_name: "Hoda", member_code: "M-4", profile_image_url: null, registered_at: "2026-01-01T00:00:00Z", branch_id: "b", phone: "0100" },
      membership: { first_start_date: "2026-01-02", status: "active", current_start_date: "2026-12-01", current_end_date: "2027-01-01", program_type: "ninth_round", price: 1500 },
      visits: { first_visit_at: "2026-01-05T08:00:00Z", last_visit_at: "2026-12-20T08:00:00Z", total_visits: 40, visits_with_notes: 3, latest_focus: ["footwork"] },
      today_check_in: null, alerts: [], notes: [], notes_has_more: false, operating_day: "2026-12-21",
      can: { write_notes: true, manage_notes: false, manage_alerts: true, check_in: true },
    });
    expect(p.membership.firstStartDate).toBe("2026-01-02");
    expect(p.visits.firstVisitAt).toBe("2026-01-05T08:00:00Z");
    expect(p.visits.totalVisits).toBe(40);
    expect(JSON.stringify(p)).not.toContain("0100");
    expect(JSON.stringify(p)).not.toContain("1500");
  });
});

describe("toCheckInCard", () => {
  it("defaults missing lists safely", () => {
    const c = toCheckInCard({ check_in_id: "c1", member_id: "m1", member_name: "A", member_code: "M-1", checked_in_at: "2026-12-21T08:00:00Z", source: "coach" });
    expect(c.activeAlerts).toEqual([]);
    expect(c.source).toBe("coach");
    expect(c.visits.totalVisits).toBe(0);
    expect(c.memberSince).toBeNull();
  });
  it("reads member since", () => {
    expect(toCheckInCard({ member_since: "2026-09-01" }).memberSince).toBe("2026-09-01");
  });
});

describe("toSnapshot", () => {
  it("keeps the settings defaults when the branch has none", () => {
    const s = toSnapshot({ operating_day: "2026-12-21", settings: {}, can: {} });
    expect(s.settings).toEqual({ timezone: "Africa/Cairo", operatingDayStartsAt: "00:00", inactivityLockMinutes: 10 });
    expect(s.can.writeNotes).toBe(false);
    expect(s.pendingHandovers).toEqual([]);
    expect(s.startHandover).toBeNull();
    expect(s.dailyFocus).toBeNull();
  });
  it("reads today's workout and the handover to confirm", () => {
    const s = toSnapshot({
      settings: {}, can: {},
      daily_focus: { training_focus: ["footwork", "core_training"], set_by_name: "Eslam", set_at: "2026-12-21T08:00:00Z" },
      start_handover: { id: "h1", outgoing_coach_name: "Eslam", status: "pending" },
      pending_handovers: [{ id: "h1", outgoing_coach_name: "Eslam", status: "pending" }],
    });
    expect(s.dailyFocus?.trainingFocus).toEqual(["footwork", "core_training"]);
    expect(s.startHandover?.id).toBe("h1");
    expect(s.pendingHandovers).toHaveLength(1);
  });
});
