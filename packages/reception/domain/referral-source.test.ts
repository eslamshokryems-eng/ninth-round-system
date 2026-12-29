import { describe, expect, it } from "vitest";
import { referralLine, referralProblem, sourceReportTotals, type SourceReportRow } from "./referral-source";
import { toSourceReportRow } from "../infrastructure/supabase-referral-source-repository";

describe("referral source", () => {
  it("needs a source, and a platform for social media", () => {
    expect(referralProblem(null)).toBe("Choose how they heard about us.");
    expect(referralProblem({ source: "social_media", detail: " " })).toBe("Choose which platform.");
    expect(referralProblem({ source: "social_media", detail: "instagram" })).toBeNull();
    expect(referralProblem({ source: "friend", detail: null, referredByMemberId: null })).toBeNull();
  });

  it("reads as one line", () => {
    expect(referralLine(null, null)).toBe("Unknown");
    expect(referralLine("social_media", "tiktok")).toBe("Social media · TikTok");
    expect(referralLine("friend", null, "Mona Ali")).toBe("A friend · Mona Ali");
    expect(referralLine("guest_visit", null, "Omar")).toBe("Guest visit · Omar");
  });

  it("totals weight the average price and the renewal rate", () => {
    const rows: SourceReportRow[] = [
      toSourceReportRow({ month: "2027-01-01", referral_source: "friend", new_members: 2, memberships_sold: 2, sold_value: 3000, average_price: 1500, collected: 2500, renewed: 1, renewal_rate: 50 }),
      toSourceReportRow({ month: "2027-01-01", referral_source: "unknown", new_members: 1, memberships_sold: 2, sold_value: 1000, average_price: 500, collected: 1000, renewed: 0, renewal_rate: 0 }),
    ];
    expect(sourceReportTotals(rows)).toEqual({
      newMembers: 3, membershipsSold: 4, soldValue: 4000, averagePrice: 1000, collected: 3500, renewed: 1, renewalRate: 33.3,
    });
  });
});
