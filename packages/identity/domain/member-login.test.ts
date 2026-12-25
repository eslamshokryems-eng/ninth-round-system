import { describe, expect, it } from "vitest";
import { isMemberLoginEmail, memberLoginEmailFromPhone, normalizeEgyptianMobile } from "./member-login";

describe("normalizeEgyptianMobile", () => {
  it.each([
    ["01012345678", "01012345678"],
    ["010 1234 5678", "01012345678"],
    ["010-1234-5678", "01012345678"],
    ["+201012345678", "01012345678"],
    ["00201012345678", "01012345678"],
    ["201012345678", "01012345678"],
    ["1012345678", "01012345678"],
    ["01112345678", "01112345678"],
    ["01212345678", "01212345678"],
    ["01512345678", "01512345678"],
    ["٠١٠١٢٣٤٥٦٧٨", "01012345678"],
    ["۰۱۰۱۲۳۴۵۶۷۸", "01012345678"],
    ["  01012345678  ", "01012345678"],
  ])("accepts %s", (input, expected) => {
    expect(normalizeEgyptianMobile(input)).toBe(expected);
  });

  it.each([
    "",
    "1",
    "EMP-000001",
    "0101234567",
    "010123456789",
    "01312345678",
    "02012345678",
    "0101234567a",
    "user@example.com",
    "+441012345678",
  ])("rejects %s", (input) => {
    expect(normalizeEgyptianMobile(input)).toBeNull();
  });
});

describe("memberLoginEmailFromPhone", () => {
  it("maps every accepted form of one number to the same email", () => {
    const expected = "m01012345678@member.9thround.internal";
    expect(memberLoginEmailFromPhone("01012345678")).toBe(expected);
    expect(memberLoginEmailFromPhone("+20 101 234 5678")).toBe(expected);
    expect(memberLoginEmailFromPhone("٠١٠١٢٣٤٥٦٧٨")).toBe(expected);
  });

  it("returns null for an Employee ID or an invalid number", () => {
    expect(memberLoginEmailFromPhone("EMP-000001")).toBeNull();
    expect(memberLoginEmailFromPhone("12")).toBeNull();
  });
});

describe("isMemberLoginEmail", () => {
  it("recognises only the member domain", () => {
    expect(isMemberLoginEmail("m01012345678@member.9thround.internal")).toBe(true);
    expect(isMemberLoginEmail("emp-000001@staff.9thround.internal")).toBe(false);
    expect(isMemberLoginEmail("someone@member.9thround.internal.evil.com")).toBe(false);
    expect(isMemberLoginEmail(null)).toBe(false);
  });
});
