import { describe, expect, it } from "vitest";
import { transferPaymentProblem, transferProblemCode } from "./membership-transfer";

describe("membership transfer", () => {
  it("reads the problem code", () => {
    expect(transferProblemCode("TOO_FEW_DAYS: at least 14 days must be left")).toBe("TOO_FEW_DAYS");
    expect(transferProblemCode(null)).toBeNull();
  });

  it("needs the fee paid in full, and no payment for a free transfer", () => {
    expect(transferPaymentProblem(0, [])).toBeNull();
    expect(transferPaymentProblem(0, [{ method: "cash", amount: 10, reference: null }])).toBe("A free transfer has no payment.");
    expect(transferPaymentProblem(300, [{ method: "cash", amount: 200, reference: null }])).toBe("The payments must add up to the fee (300 EGP).");
    expect(
      transferPaymentProblem(300, [
        { method: "cash", amount: 200, reference: null },
        { method: "instapay", amount: 100, reference: "IP-1" },
      ]),
    ).toBeNull();
    expect(transferPaymentProblem(-1, [])).toBe("The fee must be 0 or more.");
  });
});
