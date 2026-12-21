import { describe, expect, it } from "vitest";
import { cardTone, errorCodeFromMessage, mergeCheckInCard, validateAlert, validateNote } from "./rules";
import type { CheckInCard } from "./smart-coach";

function card(id: string, at: string, extra: Partial<CheckInCard> = {}): CheckInCard {
  return {
    checkInId: id, memberId: `m-${id}`, memberName: "M", memberCode: "C", profileImageUrl: null, checkedInAt: at,
    source: "reception", operatorName: null, memberSince: null, activeAlerts: [], followUpOpen: false, hasNoteToday: false,
    visits: { firstVisitAt: null, lastVisitAt: null, totalVisits: 1, visitsWithNotes: 0, latestFocus: [], latestNoteAt: null },
    ...extra,
  };
}

describe("cardTone", () => {
  it("is red for an active alert even when a follow-up is also open", () => {
    expect(cardTone({ activeAlerts: [{ category: "knee", description: "x", source: "member_reported" }], followUpOpen: true })).toBe("alert");
  });
  it("is orange for an open follow-up", () => {
    expect(cardTone({ activeAlerts: [], followUpOpen: true })).toBe("follow_up");
  });
  it("is green when nothing is open", () => {
    expect(cardTone({ activeAlerts: [], followUpOpen: false })).toBe("clear");
  });
});

describe("mergeCheckInCard", () => {
  it("puts the newest check-in first", () => {
    const list = [card("a", "2026-12-21T08:00:00Z")];
    expect(mergeCheckInCard(list, card("b", "2026-12-21T09:00:00Z")).map((c) => c.checkInId)).toEqual(["b", "a"]);
  });
  it("never duplicates a check-in delivered twice (realtime replay / reconnect)", () => {
    const list = [card("a", "2026-12-21T08:00:00Z")];
    const once = mergeCheckInCard(list, card("b", "2026-12-21T09:00:00Z"));
    const twice = mergeCheckInCard(once, card("b", "2026-12-21T09:00:00Z", { hasNoteToday: true }));
    expect(twice.map((c) => c.checkInId)).toEqual(["b", "a"]);
    expect(twice[0]?.hasNoteToday).toBe(true);
  });
  it("keeps the list ordered when an older event arrives late", () => {
    const list = [card("b", "2026-12-21T09:00:00Z")];
    expect(mergeCheckInCard(list, card("a", "2026-12-21T08:00:00Z")).map((c) => c.checkInId)).toEqual(["b", "a"]);
  });
  it("caps the list", () => {
    let list: CheckInCard[] = [];
    for (let i = 0; i < 10; i++) list = mergeCheckInCard(list, card(`c${i}`, new Date(Date.UTC(2026, 11, 21, 8, i)).toISOString()), 5);
    expect(list).toHaveLength(5);
    expect(list[0]?.checkInId).toBe("c9");
  });
});

describe("validateNote", () => {
  const base = { memberId: "m", trainingFocus: ["boxing_combos"], notes: "", followUpRequired: false, clientRequestId: "r" };
  it("accepts a focus-only note and stores no empty text", () => {
    const v = validateNote(base);
    expect(v.ok && v.value.notes).toBeNull();
  });
  it("de-duplicates and sorts focus", () => {
    const v = validateNote({ ...base, trainingFocus: ["footwork", "boxing_combos", "footwork"] });
    expect(v.ok && v.value.trainingFocus).toEqual(["boxing_combos", "footwork"]);
  });
  it("requires at least one focus", () => {
    expect(validateNote({ ...base, trainingFocus: [] })).toEqual({ ok: false, code: "TRAINING_FOCUS_REQUIRED" });
  });
  it("rejects a focus outside the list", () => {
    expect(validateNote({ ...base, trainingFocus: ["karate"] })).toEqual({ ok: false, code: "INVALID_TRAINING_FOCUS" });
  });
  it("limits the note length to 500", () => {
    expect(validateNote({ ...base, notes: "x".repeat(501) })).toEqual({ ok: false, code: "NOTE_TOO_LONG" });
    expect(validateNote({ ...base, notes: "x".repeat(500) }).ok).toBe(true);
  });
});

describe("validateAlert", () => {
  const base = { category: "knee", description: "Pain on squats", trainingPrecautions: "", source: "member_reported" as const, reviewDate: null };
  it("accepts a member-reported knee alert", () => {
    const v = validateAlert(base);
    expect(v.ok && v.value.trainingPrecautions).toBeNull();
  });
  it("requires a description", () => {
    expect(validateAlert({ ...base, description: "  " })).toEqual({ ok: false, code: "ALERT_DESCRIPTION_REQUIRED" });
  });
  it("rejects unknown body areas and malformed review dates", () => {
    expect(validateAlert({ ...base, category: "toe" })).toEqual({ ok: false, code: "INVALID_ALERT_CATEGORY" });
    expect(validateAlert({ ...base, reviewDate: "21/12/2026" })).toEqual({ ok: false, code: "INVALID_REVIEW_DATE" });
  });
});

describe("errorCodeFromMessage", () => {
  it("reads the code the database puts first", () => {
    expect(errorCodeFromMessage("STATION_BUSY: Karim is on shift at this station", "X")).toBe("STATION_BUSY");
    expect(errorCodeFromMessage("NO_ACTIVE_MEMBERSHIP: member 1 has no active membership", "X")).toBe("NO_ACTIVE_MEMBERSHIP");
    expect(errorCodeFromMessage("MEMBER_NOT_FOUND", "X")).toBe("MEMBER_NOT_FOUND");
  });
  it("falls back for ordinary messages", () => {
    expect(errorCodeFromMessage("permission denied for table check_ins", "CHECK_IN_FAILED")).toBe("CHECK_IN_FAILED");
    expect(errorCodeFromMessage(undefined, "X")).toBe("X");
  });
});
