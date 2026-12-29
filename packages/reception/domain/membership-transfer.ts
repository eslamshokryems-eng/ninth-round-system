import type { SalePayment } from "@9thround/shared-kernel";

/** preview_membership_transfer() (20261229000007_membership_transfer.sql). problem is "CODE: text" when a transfer is not possible now. */
export interface TransferPreview {
  membershipId: string;
  memberId: string;
  memberName: string;
  daysLeft: number;
  paidDaysLeft: number;
  bonusDaysLeft: number;
  transferDays: number;
  newStartDate: string;
  newEndDate: string;
  fee: number;
  allowed: boolean;
  minDaysLeft: number;
  problem: string | null;
}

export interface TransferReceiver {
  /** An existing member of the branch ... */
  memberId: string | null;
  /** ... or a new member created by the transfer. */
  newMember: { fullName: string; phone: string; gender: "male" | "female" | "unspecified" } | null;
}

export interface TransferInput {
  membershipId: string;
  receiver: TransferReceiver;
  includeBonus: boolean;
  fee: number;
  payments: SalePayment[];
  reason: string;
}

export interface TransferResult {
  newMembershipId: string;
  receiverMemberId: string;
  startDate: string;
  endDate: string;
  transferDays: number;
  receiptNumber: string;
}

export interface TransferRequest {
  id: string;
  fromMembershipId: string;
  toMemberId: string | null;
  newMemberName: string | null;
  includeBonus: boolean;
  reason: string;
  status: "pending" | "approved" | "rejected";
  requestedAt: string;
}

export interface TransferSettings {
  allowed: boolean;
  minDaysLeft: number;
  fee: number;
}

/** The code of a preview problem ("TOO_FEW_DAYS: at least 14 days..." -> "TOO_FEW_DAYS"). */
export function transferProblemCode(problem: string | null): string | null {
  if (!problem) return null;
  return problem.split(":")[0]?.trim() || null;
}

/** Same rule as the database: a fee above 0 is paid in full now; a free transfer has no payment. */
export function transferPaymentProblem(fee: number, payments: SalePayment[]): string | null {
  if (!Number.isFinite(fee) || fee < 0) return "The fee must be 0 or more.";
  const total = Math.round(payments.reduce((sum, p) => sum + p.amount, 0) * 100) / 100;
  if (fee === 0) return payments.length > 0 ? "A free transfer has no payment." : null;
  if (payments.some((p) => !(p.amount > 0))) return "Each payment needs an amount.";
  return total === Math.round(fee * 100) / 100 ? null : `The payments must add up to the fee (${fee} EGP).`;
}
