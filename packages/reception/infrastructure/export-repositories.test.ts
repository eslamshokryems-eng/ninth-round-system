import { describe, expect, it } from "vitest";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import { SupabaseMemberSearchRepository } from "./supabase-member-search-repository";
import { SupabaseExpiringMembershipRepository } from "./supabase-expiring-membership-repository";
import { SupabaseExpensesManagementRepository } from "./supabase-expenses-management-repository";

/** A fake supabase-js query builder: records every call and answers range() with the next prepared page. */
function fakeClient(pages: unknown[][]) {
  const calls: { table: string; ops: [string, unknown[]][] }[] = [];
  let page = 0;
  const client = {
    from(table: string) {
      const entry = { table, ops: [] as [string, unknown[]][] };
      calls.push(entry);
      const builder: Record<string, unknown> = {};
      for (const op of ["select", "eq", "gte", "lte", "or", "order", "limit"]) {
        builder[op] = (...args: unknown[]) => { entry.ops.push([op, args]); return builder; };
      }
      builder.range = (...args: unknown[]) => { entry.ops.push(["range", args]); return Promise.resolve({ data: pages[page++] ?? [], error: null }); };
      return builder;
    },
  };
  return { client: client as unknown as TypedSupabaseClient, calls };
}

const member = (i: number, memberships: unknown[] = []) => ({
  id: `m-${i}`, member_code: String(i), full_name: `Member ${i}`, phone: "010", gender: "female", branch: { name: "Nasr City" }, memberships,
});

describe("member export (no row cap)", () => {
  it("reads every page until a short page, so more than the Members list's 200 rows come back", async () => {
    const { client, calls } = fakeClient([Array.from({ length: 1000 }, (_, i) => member(i)), [member(1000), member(1001)]]);
    const r = await new SupabaseMemberSearchRepository(client).listForExport(null);
    expect(r.isOk && r.value.length).toBe(1002);
    expect(calls).toHaveLength(2);
    expect(calls[1]!.ops.find(([op]) => op === "range")?.[1]).toEqual([1000, 1999]);
    expect(calls[0]!.ops.some(([op]) => op === "or")).toBe(false);
  });

  it("applies the same name/phone/code search as the Members page and picks the same current membership", async () => {
    const { client, calls } = fakeClient([[member(7, [
      { status: "expired", start_date: "2026-01-01", end_date: "2026-01-31", membership_type: { name: "One Month" } },
      { status: "active", start_date: "2026-11-20", end_date: "2026-12-19", membership_type: { name: "Three Months" } },
    ])]]);
    const r = await new SupabaseMemberSearchRepository(client).listForExport("محمد");
    expect(calls[0]!.ops.find(([op]) => op === "or")?.[1]).toEqual(["full_name.ilike.%محمد%,phone.ilike.%محمد%,member_code.ilike.%محمد%"]);
    expect(r.isOk && r.value[0]).toMatchObject({
      memberCode: "7", gender: "female", branchName: "Nasr City", activeMembershipStatus: "active",
      activeMembershipEndDate: "2026-12-19", membershipStartDate: "2026-11-20", membershipTypeName: "Three Months",
    });
  });
});

describe("expiring export", () => {
  it("keeps list()'s branch, status and 7-day window and drops only the 100-row cap", async () => {
    const { client, calls } = fakeClient([[]]);
    await new SupabaseExpiringMembershipRepository(client).listAll("branch-1");
    const ops = calls[0]!.ops.map(([op, args]) => `${op}:${String(args[0])}`);
    expect(ops).toContain("eq:branch_id");
    expect(ops).toContain("eq:status");
    expect(ops.some((o) => o.startsWith("gte:end_date"))).toBe(true);
    expect(ops.some((o) => o.startsWith("lte:end_date"))).toBe(true);
    expect(ops.some((o) => o.startsWith("limit:"))).toBe(false);
  });
});

describe("expenses export", () => {
  it("uses the page's filters, reads past 1,000 rows and applies the same text search", async () => {
    const row = (i: number, description: string) => ({
      id: `e-${i}`, expense_number: `EXP-${i}`, branch_id: "b", category_id: "c", expense_date: "2026-11-01", description, amount: "10.50",
      payment_method: "cash", paid_from: "cash_drawer", vendor_name: null, notes: null, status: "paid", attachment_path: null, attachment_name: null,
      attachment_type: null, created_at: "", updated_at: "", approved_at: null, paid_at: null, rejected_at: null, rejection_reason: null,
      cancelled_at: null, cancel_reason: null, cancelled_from_status: null,
    });
    const { client, calls } = fakeClient([Array.from({ length: 1000 }, (_, i) => row(i, i === 5 ? "Treadmill belt" : "Rent")), [row(1000, "treadmill oil")]]);
    const r = await new SupabaseExpensesManagementRepository(client).listAll({ branchId: "b", from: "2026-11-01", to: "2026-11-30", status: "paid", search: "TREADMILL" });
    expect(r.isOk && r.value.map((e) => e.expenseNumber)).toEqual(["EXP-5", "EXP-1000"]);
    expect(r.isOk && r.value[0]!.amount).toBe(10.5);
    const ops = calls[0]!.ops.map(([op, args]) => `${op}:${String(args[0])}=${String(args[1])}`);
    expect(ops).toEqual(expect.arrayContaining(["eq:branch_id=b", "gte:expense_date=2026-11-01", "lte:expense_date=2026-11-30", "eq:status=paid"]));
  });
});
