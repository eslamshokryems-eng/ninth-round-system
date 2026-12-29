import type { SaleTerms } from "@9thround/shared-kernel";
import type { MemberReferral } from "./referral-source";
export type Gender = "female" | "male" | "unspecified";
export type PaymentMethod = "cash" | "visa" | "instapay" | "vodafone_cash";
/** The sport/program a membership is for — orthogonal to MembershipType (duration/price package). Never backfilled on historical rows; null means unclassified. */
export type ProgramType = "ninth_round" | "boxing" | "kickboxing" | "mma";

export interface RegisterMembershipInput {
  branchId: string;
  fullName: string;
  phone: string;
  gender: Gender | null;
  dateOfBirth: string | null;
  nationalId: string | null;
  membershipTypeId: string;
  receiptNumber: string;
  price: number;
  discount: number;
  startDate: string;
  paymentMethod: PaymentMethod;
  notes: string | null;
  address: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  photoUrl: string | null;
  /** No usage tracking — a plain recorded number, see supabase/migrations/20260812000002_membership_coach_assignment.sql. */
  coachId: string | null;
  sessionCount: number | null;
  programType: ProgramType | null;
  /**
   * Who sold this membership — any staff account, not just sales_employee.
   * Required by the web Reception UI (Save is disabled until one is
   * picked), but typed nullable here to match coachId/programType's shape:
   * the column stays nullable at the DB level (no backfill on historical
   * rows), and apps/mobile has no picker for this yet.
   */
  soldBy: string | null;
  /** Flexible sale form (20261229000003): months + days, bonus, % discount, split payments, automatic receipt number. Omitted = the old single-payment sale. */
  terms?: SaleTerms | null;
  /** Second phone (flexible sale form only). */
  phone2?: string | null;
  /** How they heard about us (20261229000004). Required by the sale form; omitted = left Unknown. */
  referral?: MemberReferral | null;
}

export interface RegisterMembershipOutput {
  memberId: string;
  membershipId: string;
  membershipNumber: string;
  memberQrCode: string;
}
