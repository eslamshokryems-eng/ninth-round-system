import { describe, expect, it } from "vitest";
import {
  addMonthsIso,
  bonusLabel,
  saleDiscountAmount,
  saleEndDates,
  salePaymentStatus,
  salePaymentsTotal,
  saleReceiptNumber,
  saleTermsRpcArgs,
  type SaleTerms,
} from "./sale-terms";

const base: SaleTerms = { durationMonths: 1, extraDays: 14, bonusMonths: 0, bonusDays: 0, discountType: "amount", discountValue: 0, payments: [], receiptOverride: null };

describe("sale terms (same arithmetic as public.sale_terms)", () => {
  it("acceptance 1: 1 month + 14 days from Jan 1 ends Feb 15; a 1-month bonus ends Mar 15", () => {
    expect(saleEndDates("2027-01-01", 30, base)).toEqual({ paidEnd: "2027-02-15", end: "2027-02-15", bonusDays: 0 });
    expect(saleEndDates("2027-01-01", 30, { ...base, bonusMonths: 1 })).toEqual({ paidEnd: "2027-02-15", end: "2027-03-15", bonusDays: 28 });
    expect(bonusLabel(28)).toBe("+1 month");
  });

  it("uses the package's days when no months are given", () => {
    expect(saleEndDates("2027-01-01", 30, { ...base, durationMonths: null, extraDays: 0 }).end).toBe("2027-01-31");
  });

  it("clamps month ends like PostgreSQL", () => {
    expect(addMonthsIso("2027-01-31", 1)).toBe("2027-02-28");
    expect(addMonthsIso("2028-01-31", 1)).toBe("2028-02-29");
    expect(addMonthsIso("2027-11-15", 3)).toBe("2028-02-15");
  });

  it("computes discounts, totals and status", () => {
    expect(saleDiscountAmount(1600, "percent", 10)).toBe(160);
    expect(saleDiscountAmount(1600, "amount", 250)).toBe(250);
    expect(salePaymentsTotal([{ method: "cash", amount: 1000, reference: null }, { method: "instapay", amount: 600, reference: "x" }])).toBe(1600);
    expect(salePaymentStatus(1600, 1600)).toBe("paid");
    expect(salePaymentStatus(1000, 1600)).toBe("partial");
    expect(salePaymentStatus(0, 1600)).toBe("unpaid");
  });

  it("builds the RPC arguments and leaves the receipt number to the database", () => {
    expect(saleTermsRpcArgs(null)).toEqual({});
    expect(saleTermsRpcArgs({ ...base, payments: [{ method: "cash", amount: 1600, reference: " " }] }).p_payments).toEqual([{ method: "cash", amount: 1600, reference: null }]);
    expect(saleReceiptNumber(base, "typed")).toBe("");
    expect(saleReceiptNumber({ ...base, receiptOverride: { number: " P-1 ", reason: "paper" } }, "")).toBe("P-1");
    expect(saleReceiptNumber(null, " OLD-1 ")).toBe("OLD-1");
  });
});
