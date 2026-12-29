export type MembershipStatus = "active" | "expired" | "cancelled" | "transferred";

export interface MemberSearchResult {
  memberId: string;
  memberCode: string;
  fullName: string;
  phone: string;
  /** null when the member has no membership yet (e.g. record exists but registration is incomplete — shouldn't happen via the app, but is possible via direct DB access). */
  activeMembershipStatus: MembershipStatus | null;
  activeMembershipEndDate: string | null;
  /** First day back when the current membership is frozen today; null otherwise (20261229000001_membership_freeze.sql). */
  frozenUntil?: string | null;
  /** Freeze days still left on the current membership's allowance. */
  freezeDaysLeft?: number | null;
  /** Current membership's price before discount, paid price, and bonus days (20261229000003_flexible_sale_form.sql). */
  currentPrice?: number | null;
  currentFinalPrice?: number | null;
  currentBonusDays?: number | null;
  /** Money still due on the current membership (only memberships sold with the flexible form track it). */
  balanceDue?: number | null;
  currentMembershipId?: string | null;
  /** The receiver when the current membership was transferred (20261229000007_membership_transfer.sql). */
  transferredToMemberId?: string | null;
}

/** One member with their current membership (same "current" rule as the Members list), for Export to Excel. */
export interface MemberExportRow extends MemberSearchResult {
  gender: string | null;
  branchName: string | null;
  membershipTypeName: string | null;
  membershipStartDate: string | null;
}
