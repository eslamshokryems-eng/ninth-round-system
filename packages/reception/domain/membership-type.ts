export interface MembershipType {
  id: string;
  name: string;
  durationDays: number;
  price: number;
  /** Offered only in the Upgrade Membership screen (hidden from registration, renew, add package and sales forms). */
  upgradeOnly: boolean;
  /** Freeze allowance copied to each membership sold with this package. */
  freezeDaysAllowed?: number;
  freezeTimesAllowed?: number;
}
