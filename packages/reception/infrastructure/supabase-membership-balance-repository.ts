import { err, ok, round2 } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import type { CollectBalanceInput, CollectBalanceOutput, MembershipBalance } from "../domain/membership-balance";
import { rpcError } from "./rpc-error";

interface BalanceRow {
  membership_id: string;
  member_id: string;
  final_price: number;
  paid: number;
  balance: number;
  receipt_number: string;
  start_date: string;
  end_date: string;
  sold_by: string | null;
}

/** Reads public.membership_balances (RLS of memberships / payments applies) and pays through collect_membership_balance(). */
export class SupabaseMembershipBalanceRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  /** Every tracked membership with money due; memberId narrows it to one member. */
  async listDue(memberId?: string | null): Promise<Result<MembershipBalance[]>> {
    let q = this.client
      .from("membership_balances")
      .select("membership_id, member_id, final_price, paid, balance, receipt_number, start_date, end_date, sold_by")
      .gt("balance", 0);
    if (memberId) q = q.eq("member_id", memberId);
    const { data, error } = await q.order("start_date", { ascending: false }).limit(1000);
    if (error) return err(rpcError(error.message, "LIST_BALANCES_FAILED"));
    const rows = (data ?? []) as unknown as BalanceRow[];
    if (rows.length === 0) return ok([]);

    const memberIds = [...new Set(rows.map((r) => r.member_id))];
    const sellerIds = [...new Set(rows.map((r) => r.sold_by).filter((v): v is string => !!v))];
    const [{ data: members }, { data: sellers }] = await Promise.all([
      this.client.from("members").select("id, full_name, phone, member_code").in("id", memberIds),
      sellerIds.length
        ? this.client.from("profiles").select("id, full_name").in("id", sellerIds)
        : Promise.resolve({ data: [] as { id: string; full_name: string | null }[] }),
    ]);
    const byMember = new Map(((members ?? []) as { id: string; full_name: string; phone: string; member_code: string }[]).map((m) => [m.id, m]));
    const bySeller = new Map(((sellers ?? []) as { id: string; full_name: string | null }[]).map((p) => [p.id, p.full_name]));

    return ok(
      rows.map((r) => ({
        membershipId: r.membership_id,
        memberId: r.member_id,
        memberName: byMember.get(r.member_id)?.full_name ?? "—",
        memberPhone: byMember.get(r.member_id)?.phone ?? "",
        memberCode: byMember.get(r.member_id)?.member_code ?? "",
        receiptNumber: r.receipt_number,
        finalPrice: Number(r.final_price),
        paid: Number(r.paid),
        balance: Number(r.balance),
        startDate: r.start_date,
        endDate: r.end_date,
        soldById: r.sold_by,
        soldByName: r.sold_by ? (bySeller.get(r.sold_by) ?? null) : null,
      })),
    );
  }

  async collect(input: CollectBalanceInput): Promise<Result<CollectBalanceOutput>> {
    const { data, error } = await this.client.rpc("collect_membership_balance" as never, {
      p_membership_id: input.membershipId,
      p_payments: input.payments.map((p) => ({ method: p.method, amount: round2(p.amount), reference: p.reference?.trim() || null })),
    } as never);
    if (error) return err(rpcError(error.message, "COLLECT_BALANCE_FAILED"));
    const row = (Array.isArray(data) ? data[0] : data) as { paid: number; balance: number; payment_status: "paid" | "partial" | "unpaid" };
    return ok({ paid: Number(row.paid), balance: Number(row.balance), paymentStatus: row.payment_status });
  }
}
