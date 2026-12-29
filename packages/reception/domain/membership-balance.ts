import type { SalePayment } from "@9thround/shared-kernel";

/** A membership sold with the flexible sale form that still has money due (view public.membership_balances). */
export interface MembershipBalance {
  membershipId: string;
  memberId: string;
  memberName: string;
  memberPhone: string;
  memberCode: string;
  receiptNumber: string;
  finalPrice: number;
  paid: number;
  balance: number;
  startDate: string;
  endDate: string;
  soldByName: string | null;
  soldById: string | null;
}

export interface CollectBalanceInput {
  membershipId: string;
  payments: SalePayment[];
}

export interface CollectBalanceOutput {
  paid: number;
  balance: number;
  paymentStatus: "paid" | "partial" | "unpaid";
}
