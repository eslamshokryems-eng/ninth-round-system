import { describe, expect, it } from "vitest";
import { err, domainError, ok } from "@9thround/shared-kernel";
import type { MembershipType } from "../domain/membership-type";
import { ListMembershipTypesUseCase } from "./list-membership-types";

const TYPES: MembershipType[] = [
  { id: "t1", name: "One Month", durationDays: 30, price: 0, upgradeOnly: false },
  { id: "t2", name: "Two Months", durationDays: 60, price: 0, upgradeOnly: false },
  { id: "t3", name: "2 months", durationDays: 60, price: 0, upgradeOnly: true },
  { id: "t4", name: "Three Months", durationDays: 90, price: 0, upgradeOnly: false },
];
const repo = (result = ok(TYPES)) => ({ listActive: async () => result });

describe("ListMembershipTypesUseCase", () => {
  it("hides Upgrade-only packages by default (registration, renew, add package, sales forms)", async () => {
    const result = await new ListMembershipTypesUseCase(repo()).execute();
    expect(result.isOk && result.value.map((t) => t.name)).toEqual(["One Month", "Two Months", "Three Months"]);
  });

  it("returns every active package, in order, when includeUpgradeOnly is set (member page / Upgrade list)", async () => {
    const result = await new ListMembershipTypesUseCase(repo()).execute({ includeUpgradeOnly: true });
    expect(result.isOk && result.value.map((t) => t.name)).toEqual(["One Month", "Two Months", "2 months", "Three Months"]);
  });

  it("propagates a repository error unchanged", async () => {
    const result = await new ListMembershipTypesUseCase(repo(err(domainError("MEMBERSHIP_TYPES_QUERY_FAILED", "x")) as never)).execute();
    expect(result.isErr && result.error.code).toBe("MEMBERSHIP_TYPES_QUERY_FAILED");
  });
});
