import { describe, expect, it } from "vitest";
import { egMobileProgress, localEgMobile, normalizeEgMobile } from "./guest-visit";
import { validateGuestInput } from "../application/guest-visits";

describe("Egyptian mobile numbers", () => {
  it("normalises every common way of typing a number to E.164", () => {
    for (const typed of ["01012345678", "010 1234 5678", "+201012345678", "00201012345678", "1012345678", "٠١٠١٢٣٤٥٦٧٨"]) {
      expect(normalizeEgMobile(typed)).toBe("+201012345678");
    }
  });

  it("rejects numbers that are not Egyptian mobiles", () => {
    for (const typed of ["0101234567", "01312345678", "0221234567", "", "abc"]) {
      expect(normalizeEgMobile(typed)).toBeNull();
    }
  });

  it("shows staff the local form and live progress", () => {
    expect(localEgMobile("+201012345678")).toBe("01012345678");
    expect(egMobileProgress("0101")).toEqual({ typed: 4, isValid: false });
    expect(egMobileProgress("01012345678")).toEqual({ typed: 11, isValid: true });
  });
});

describe("validateGuestInput", () => {
  const base = { branchId: "b", visitType: "member_invite" as const, guestName: "Ahmed", guestPhone: "01012345678", hostMemberId: "m", notes: null };
  it("accepts a complete invite", () => expect(validateGuestInput(base)).toBeNull());
  it("needs a host for an invite", () => expect(validateGuestInput({ ...base, hostMemberId: null })).not.toBeNull());
  it("does not need a host for a free trial", () => expect(validateGuestInput({ ...base, visitType: "free_trial", hostMemberId: null })).toBeNull());
  it("needs a valid phone", () => expect(validateGuestInput({ ...base, guestPhone: "123" })).not.toBeNull());
});
