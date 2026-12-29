import type { SaleTerms } from "@9thround/shared-kernel";
import type { PaymentMethod, ProgramType } from "./registration";

export interface RenewMembershipInput {
  memberId: string;
  membershipTypeId: string;
  receiptNumber: string;
  price: number;
  discount: number;
  paymentMethod: PaymentMethod;
  notes: string | null;
  coachId: string | null;
  sessionCount: number | null;
  programType: ProgramType | null;
  soldBy: string | null;
  /** Renew / Upgrade start date chosen by Reception (YYYY-MM-DD, any date). Omitted = server rule: greatest(current end date, today). */
  startDate?: string | null;
  /** Flexible sale form (20261229000003): months + days, bonus, % discount, split payments, automatic receipt number. Omitted = the old single-payment sale. */
  terms?: SaleTerms | null;
}

export interface RenewMembershipOutput {
  membershipId: string;
  membershipNumber: string;
  startDate: string;
  endDate: string;
}
