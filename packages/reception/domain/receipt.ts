import type { PaymentMethod, ProgramType } from "./registration";

export interface Receipt {
  paymentId: string;
  receiptNumber: string;
  membershipNumber: string;
  memberFullName: string;
  amount: number;
  paymentMethod: PaymentMethod;
  paymentDate: string;
  programType: ProgramType | null;
  coachId: string | null;
  coachFullName: string | null;
  soldById: string | null;
  soldByFullName: string | null;
  /** The staff account that typed the receipt into the system (membership_payments.received_by). */
  enteredByFullName: string | null;
}

/** Combinable filters for the Receipts page — future coach-commission/revenue reporting by program and/or coach. */
export interface ReceiptFilters {
  programType?: ProgramType | null;
  coachId?: string | null;
}
