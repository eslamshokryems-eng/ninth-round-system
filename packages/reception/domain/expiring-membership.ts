export interface ExpiringMembership {
  membershipId: string;
  memberId: string;
  memberFullName: string;
  memberPhone: string;
  membershipNumber: string;
  endDate: string;
}

/** One expiring membership with the extra columns the Excel export needs. */
export interface ExpiringMembershipExport extends ExpiringMembership {
  memberCode: string;
  membershipTypeName: string | null;
  startDate: string;
  status: "active" | "expired" | "cancelled";
  branchName: string | null;
}
