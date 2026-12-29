import { describe, expect, it } from "vitest";
import { priceFields, toSearchResult } from "./supabase-member-search-repository";

describe("toSearchResult", () => {
  it("surfaces the active membership when one exists, even alongside older history", () => {
    const result = toSearchResult({
      id: "member-1",
      member_code: "ABC123",
      full_name: "Ahmed",
      phone: "0100",
      memberships: [
        { status: "expired", end_date: "2026-01-01" },
        { status: "active", end_date: "2026-12-01" },
      ],
    });
    expect(result.activeMembershipStatus).toBe("active");
    expect(result.activeMembershipEndDate).toBe("2026-12-01");
  });

  it("falls back to the most recent expired membership when there is no active row", () => {
    const result = toSearchResult({
      id: "member-2",
      member_code: "DEF456",
      full_name: "Sara",
      phone: "0101",
      memberships: [
        { status: "expired", end_date: "2026-01-01" },
        { status: "expired", end_date: "2026-03-15" },
      ],
    });
    expect(result.activeMembershipStatus).toBe("expired");
    expect(result.activeMembershipEndDate).toBe("2026-03-15");
  });

  it("returns null status/end date for a member with no membership at all", () => {
    const result = toSearchResult({
      id: "member-3",
      member_code: "GHI789",
      full_name: "Omar",
      phone: "0102",
      memberships: [],
    });
    expect(result.activeMembershipStatus).toBeNull();
    expect(result.activeMembershipEndDate).toBeNull();
  });
});

describe("priceFields (flexible sale form)", () => {
  it("is empty without a current membership", () => {
    expect(priceFields(null)).toEqual({ currentMembershipId: null, currentPrice: null, currentFinalPrice: null, currentBonusDays: null, balanceDue: null });
  });

  it("shows the balance due only on memberships that track it", () => {
    const base = { id: "m1", price: 2000, final_price: 1800, bonus_days: 30, membership_payments: [{ amount: 1000 }, { amount: 300 }] };
    expect(priceFields({ ...base, tracks_balance: true })).toEqual({
      currentMembershipId: "m1",
      currentPrice: 2000,
      currentFinalPrice: 1800,
      currentBonusDays: 30,
      balanceDue: 500,
    });
    expect(priceFields({ ...base, tracks_balance: false }).balanceDue).toBeNull();
  });

  it("has no balance once fully paid", () => {
    expect(priceFields({ id: "m2", price: 500, final_price: 500, bonus_days: 0, tracks_balance: true, membership_payments: [{ amount: 500 }] }).balanceDue).toBeNull();
  });
});
