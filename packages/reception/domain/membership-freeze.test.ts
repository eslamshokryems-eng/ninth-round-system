import { describe, expect, it } from "vitest";
import {
  addDaysToIso,
  currentFreeze,
  daysBetweenIso,
  freezeReturnDate,
  freezeState,
  frozenUntil,
  isWithinAllowance,
  openFreeze,
  type MembershipFreeze,
} from "./membership-freeze";
import { rpcError } from "../infrastructure/rpc-error";
import { freezeFields } from "../infrastructure/supabase-member-search-repository";
import { validateFreezeInput } from "../application/membership-freezes";

function freeze(partial: Partial<MembershipFreeze>): MembershipFreeze {
  return {
    freezeId: "f1",
    membershipId: "m1",
    startDate: "2027-03-01",
    plannedDays: 14,
    endDate: null,
    actualDays: null,
    reason: null,
    overAllowance: false,
    createdAt: "2027-03-01T08:00:00Z",
    createdByName: null,
    endedByName: null,
    cancelledAt: null,
    ...partial,
  };
}

describe("membership freeze dates", () => {
  it("adds days across months and leap years", () => {
    expect(addDaysToIso("2027-03-01", 14)).toBe("2027-03-15");
    expect(addDaysToIso("2028-02-28", 1)).toBe("2028-02-29");
    expect(daysBetweenIso("2027-03-01", "2027-03-06")).toBe(5);
  });

  it("acceptance 1: 14 days on an end date of Mar 1 gives Mar 15; ending after 5 days gives Mar 6", () => {
    expect(addDaysToIso("2027-03-01", 14)).toBe("2027-03-15");
    const ended = freeze({ startDate: "2027-02-10", endDate: "2027-02-15", actualDays: 5 });
    expect(addDaysToIso("2027-03-01", ended.actualDays ?? 0)).toBe("2027-03-06");
  });

  it("knows the state of a freeze on a given day", () => {
    const f = freeze({});
    expect(freezeReturnDate(f)).toBe("2027-03-15");
    expect(freezeState(f, "2027-02-28")).toBe("scheduled");
    expect(freezeState(f, "2027-03-01")).toBe("active");
    expect(freezeState(f, "2027-03-14")).toBe("active");
    expect(freezeState(f, "2027-03-15")).toBe("finished");
    expect(freezeState(freeze({ endDate: "2027-03-06" }), "2027-03-06")).toBe("finished");
    expect(freezeState(freeze({ cancelledAt: "2027-02-20T10:00:00Z" }), "2027-03-02")).toBe("cancelled");
  });

  it("finds the running and the open freeze", () => {
    const list = [freeze({ freezeId: "old", startDate: "2027-01-01", plannedDays: 5 }), freeze({ freezeId: "next", startDate: "2027-04-01" })];
    expect(currentFreeze(list, "2027-03-20")).toBeNull();
    expect(openFreeze(list, "2027-03-20")?.freezeId).toBe("next");
    expect(currentFreeze(list, "2027-04-02")?.freezeId).toBe("next");
  });

  it("keeps reception inside the allowance (days, times, no past start)", () => {
    const allowance = { daysAllowed: 20, timesAllowed: 2, daysUsed: 14 };
    expect(isWithinAllowance(allowance, 1, 6, "2027-03-01", "2027-03-01")).toBe(true);
    expect(isWithinAllowance(allowance, 1, 7, "2027-03-01", "2027-03-01")).toBe(false);
    expect(isWithinAllowance(allowance, 2, 1, "2027-03-01", "2027-03-01")).toBe(false);
    expect(isWithinAllowance(allowance, 0, 1, "2027-02-28", "2027-03-01")).toBe(false);
  });

  it("gives list rows the frozen-until date and the days left", () => {
    const row = {
      status: "active" as const,
      freeze_days_allowed: 30,
      freeze_days_used: 14,
      membership_freezes: [{ start_date: "2027-03-01", planned_days: 14, end_date: null, cancelled_at: null }],
    };
    expect(freezeFields(row, "2027-03-05")).toEqual({ frozenUntil: "2027-03-15", freezeDaysLeft: 16 });
    expect(freezeFields(row, "2027-03-15")).toEqual({ frozenUntil: null, freezeDaysLeft: 16 });
    expect(freezeFields({ ...row, status: "expired" }, "2027-03-05")).toEqual({ frozenUntil: null, freezeDaysLeft: null });
    expect(frozenUntil({ daysAllowed: 0, daysUsed: 0, freezes: [] }, "2027-03-05")).toBeNull();
  });

  it("reads the code and the detail from a database error", () => {
    expect(rpcError("FREEZE_OVER_ALLOWANCE: 14 of 20 days", "X")).toEqual({ code: "FREEZE_OVER_ALLOWANCE", message: "14 of 20 days" });
    expect(rpcError("something else", "FREEZE_FAILED").code).toBe("FREEZE_FAILED");
  });

  it("validates the freeze form before the network", () => {
    expect(validateFreezeInput({ membershipId: "m", startDate: "2027-03-01", days: 14, reason: null })).toBeNull();
    expect(validateFreezeInput({ membershipId: "m", startDate: "2027-03-01", days: 0, reason: null })).not.toBeNull();
    expect(validateFreezeInput({ membershipId: "m", startDate: "bad", days: 3, reason: null })).not.toBeNull();
  });
});
