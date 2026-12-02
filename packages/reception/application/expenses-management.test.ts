import { describe, expect, it } from "vitest";
import { ok } from "@9thround/shared-kernel";
import { ExpensesManagement, validateAttachment, validateExpenseInput } from "./expenses-management";
import { paidFromFor, type ExpenseInput } from "../domain/expenses-management";
import type { ExpensesManagementRepository } from "../domain/expenses-management-repository";

const base: ExpenseInput = { branchId: "b1", categoryId: "c1", expenseDate: "2026-11-10", description: "Rent", amount: 1500.5,
  paymentMethod: "bank_transfer", vendorName: " Landlord ", notes: "  " };

function fakeRepo() {
  const calls: { fn: string; args: unknown[] }[] = [];
  const handler: ProxyHandler<object> = { get: (_t, fn: string) => async (...args: unknown[]) => {
    calls.push({ fn, args });
    if (fn === "uploadAttachment") return ok({ path: "b1/x.pdf", name: "x.pdf", type: "application/pdf" });
    return ok({ id: "e1" });
  } };
  return { repo: new Proxy({}, handler) as ExpensesManagementRepository, calls };
}

describe("expense validation", () => {
  it("accepts a valid expense", () => expect(validateExpenseInput(base)).toBeNull());
  it.each([
    [{ amount: 0 }, "Amount must be greater than 0."],
    [{ amount: -5 }, "Amount must be greater than 0."],
    [{ amount: 10.123 }, "Amount can have at most 2 decimals."],
    [{ description: "  " }, "Write a short description."],
    [{ expenseDate: "invalid" }, "Enter the expense date."],
    [{ categoryId: "" }, "Choose a category."],
    [{ paymentMethod: "visa" as never }, "Choose a payment method."],
  ])("rejects %o", (patch, message) => expect(validateExpenseInput({ ...base, ...patch })).toBe(message));

  it("accepts images and PDFs up to 10 MB only", () => {
    const file = (type: string, size: number) => ({ fileName: "f", contentType: type, data: new ArrayBuffer(size) });
    expect(validateAttachment(file("application/pdf", 1000))).toBeNull();
    expect(validateAttachment(file("image/png", 1000))).toBeNull();
    expect(validateAttachment(file("application/zip", 1000))).toBe("Attach a JPG, PNG, WEBP image or a PDF.");
    expect(validateAttachment(file("image/jpeg", 10 * 1024 * 1024 + 1))).toBe("The file is larger than 10 MB.");
    expect(validateAttachment(file("image/jpeg", 0))).toBe("The file is empty.");
  });

  it("paid-from follows the payment method (same rule as the database)", () => {
    expect([paidFromFor("cash"), paidFromFor("card"), paidFromFor("bank_transfer"), paidFromFor("instapay"), paidFromFor("vodafone_cash")])
      .toEqual(["cash_drawer", "bank_account", "bank_account", "mobile_wallet", "mobile_wallet"]);
  });
});

describe("ExpensesManagement", () => {
  it("does not call the server for invalid input", async () => {
    const { repo, calls } = fakeRepo();
    const r = await new ExpensesManagement(repo).create({ ...base, amount: 0 });
    expect(r.isErr && r.error.code).toBe("EXPENSE_INVALID");
    expect(calls).toHaveLength(0);
  });

  it("uploads the attachment first, then creates with it; trims text and blanks", async () => {
    const { repo, calls } = fakeRepo();
    await new ExpensesManagement(repo).create(base, { markPaid: true, attachment: { fileName: "x.pdf", contentType: "application/pdf", data: new ArrayBuffer(10) } });
    expect(calls.map((c) => c.fn)).toEqual(["uploadAttachment", "create"]);
    expect(calls[1]?.args[0]).toMatchObject({ vendorName: "Landlord", notes: null, markPaid: true, attachment: { path: "b1/x.pdf" } });
  });

  it("refuses an invalid attachment before uploading anything", async () => {
    const { repo, calls } = fakeRepo();
    const r = await new ExpensesManagement(repo).create(base, { attachment: { fileName: "x.zip", contentType: "application/zip", data: new ArrayBuffer(5) } });
    expect(r.isErr).toBe(true);
    expect(calls).toHaveLength(0);
  });

  it("requires a reason to reject or cancel", async () => {
    const { repo, calls } = fakeRepo();
    const m = new ExpensesManagement(repo);
    expect((await m.reject("e1", " ")).isErr).toBe(true);
    expect((await m.cancel("e1", "no")).isErr).toBe(true);
    expect(calls).toHaveLength(0);
    await m.cancel("e1", "  paid twice  ");
    expect(calls[0]).toEqual({ fn: "cancel", args: ["e1", "paid twice"] });
  });

  it("rejects an inverted summary range", async () => {
    const { repo } = fakeRepo();
    expect((await new ExpensesManagement(repo).summary("b1", "2026-11-30", "2026-11-01")).isErr).toBe(true);
  });
});
