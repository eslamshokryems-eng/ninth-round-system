import type { Gender, PaymentMethod, ProgramType } from "./registration";
import type { MembershipStatus } from "./member-search-result";

export interface MembershipHistoryEntry {
  membershipId: string;
  membershipNumber: string;
  membershipTypeName: string;
  startDate: string;
  endDate: string;
  price: number;
  discount: number;
  finalPrice: number;
  paymentMethod: PaymentMethod;
  status: MembershipStatus;
  coachId: string | null;
  coachFullName: string | null;
  sessionCount: number | null;
  programType: ProgramType | null;
  /** Freeze allowance on this membership (20261229000001_membership_freeze.sql). */
  freezeDaysAllowed?: number;
  freezeTimesAllowed?: number;
  freezeDaysUsed?: number;
  /** Guest passes on this membership (20261229000002_guest_passes.sql). */
  guestPassesTotal?: number;
  guestPassesUsed?: number;
  /** Free bonus days on this membership (20261229000003_flexible_sale_form.sql). */
  bonusDays?: number;
  /** Membership transfer (20261229000007). */
  transferredToMemberId?: string | null;
  transferredFromMembershipId?: string | null;
}

export interface MemberDetail {
  memberId: string;
  memberCode: string;
  qrCode: string;
  photoUrl: string | null;
  fullName: string;
  phone: string;
  email: string | null;
  gender: Gender | null;
  dateOfBirth: string | null;
  nationalId: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  address: string | null;
  notes: string | null;
  /** How they heard about us (20261229000004); null = Unknown. */
  referralSource?: string | null;
  referralDetail?: string | null;
  referredByMemberId?: string | null;
  referredByName?: string | null;
  membershipHistory: MembershipHistoryEntry[];
}
