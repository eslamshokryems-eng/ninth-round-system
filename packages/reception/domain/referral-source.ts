/** Where a member came from (20261229000004_member_referral_source.sql). null on members added before it = "Unknown". */
export type ReferralSource = "social_media" | "friend" | "walk_in" | "phone_call" | "website" | "guest_visit" | "other";

export const REFERRAL_SOURCES: { value: ReferralSource; label: string }[] = [
  { value: "social_media", label: "Social media" },
  { value: "friend", label: "A friend" },
  { value: "walk_in", label: "Walked in" },
  { value: "phone_call", label: "Phone call" },
  { value: "website", label: "Website" },
  { value: "guest_visit", label: "Guest visit" },
  { value: "other", label: "Other" },
];

export const SOCIAL_PLATFORMS: { value: string; label: string }[] = [
  { value: "facebook", label: "Facebook" },
  { value: "instagram", label: "Instagram" },
  { value: "tiktok", label: "TikTok" },
  { value: "youtube", label: "YouTube" },
  { value: "google", label: "Google" },
];

export interface MemberReferral {
  source: ReferralSource;
  /** Platform for social media (required there), free text otherwise. */
  detail: string | null;
  referredByMemberId: string | null;
}

/** One month x source row of members_by_source_report(). */
export interface SourceReportRow {
  month: string;
  source: ReferralSource | "unknown";
  newMembers: number;
  membershipsSold: number;
  soldValue: number;
  averagePrice: number;
  collected: number;
  renewed: number;
  renewalRate: number;
}

export function referralSourceLabel(source: string | null | undefined): string {
  if (!source || source === "unknown") return "Unknown";
  return REFERRAL_SOURCES.find((s) => s.value === source)?.label ?? source;
}

/** "Social media · Instagram", "A friend · Mona Ali", "Unknown". */
export function referralLine(source: string | null | undefined, detail: string | null | undefined, referredByName?: string | null): string {
  const base = referralSourceLabel(source);
  const platform = source === "social_media" && detail ? (SOCIAL_PLATFORMS.find((p) => p.value === detail)?.label ?? detail) : detail;
  const extra = [referredByName, platform].filter((v): v is string => !!v && v.trim() !== "");
  return extra.length ? `${base} · ${extra.join(" · ")}` : base;
}

/** Same checks as public.clean_referral_detail(): a source is needed, and social media needs the platform. */
export function referralProblem(referral: Partial<MemberReferral> | null): string | null {
  if (!referral?.source) return "Choose how they heard about us.";
  if (referral.source === "social_media" && !referral.detail?.trim()) return "Choose which platform.";
  return null;
}

/** Totals across rows; average price is weighted by memberships sold, renewal rate by new members. */
export function sourceReportTotals(rows: SourceReportRow[]): Omit<SourceReportRow, "month" | "source"> {
  const sum = (pick: (r: SourceReportRow) => number) => rows.reduce((acc, r) => acc + pick(r), 0);
  const newMembers = sum((r) => r.newMembers);
  const membershipsSold = sum((r) => r.membershipsSold);
  const soldValue = Math.round(sum((r) => r.soldValue) * 100) / 100;
  const renewed = sum((r) => r.renewed);
  return {
    newMembers,
    membershipsSold,
    soldValue,
    averagePrice: membershipsSold > 0 ? Math.round((soldValue / membershipsSold) * 100) / 100 : 0,
    collected: Math.round(sum((r) => r.collected) * 100) / 100,
    renewed,
    renewalRate: newMembers > 0 ? Math.round((1000 * renewed) / newMembers) / 10 : 0,
  };
}
