/** Guest passes and guest check-in (20261229000002_guest_passes.sql). */
export type GuestVisitType = "member_invite" | "free_trial" | "paid_day_pass";

export const GUEST_VISIT_TYPES: { value: GuestVisitType; label: string }[] = [
  { value: "member_invite", label: "Member's guest" },
  { value: "free_trial", label: "Free trial" },
  { value: "paid_day_pass", label: "Paid day pass" },
];

export interface GuestVisit {
  visitId: string;
  branchId: string;
  visitType: GuestVisitType;
  hostMemberId: string | null;
  hostName: string | null;
  guestName: string;
  /** E.164, e.g. +201012345678 */
  guestPhone: string;
  visitedAt: string;
  visitDay: string;
  checkedInByName: string | null;
  leadId: string | null;
  /** The guest later became a member (lead converted). */
  convertedMemberId: string | null;
  notes: string | null;
}

export interface CheckInGuestInput {
  branchId: string;
  visitType: GuestVisitType;
  guestName: string;
  guestPhone: string;
  hostMemberId: string | null;
  notes: string | null;
}

export interface CheckInGuestOutput {
  visitId: string;
  leadId: string;
  leadCreated: boolean;
  assignedToName: string | null;
  hostName: string | null;
  /** Passes the host has left after this visit (invites only). */
  passesLeft: number | null;
}

export interface GuestReportMonth {
  month: string;
  visits: number;
  uniqueGuests: number;
  invites: number;
  freeTrials: number;
  dayPasses: number;
  converted: number;
}

export interface GuestTopHost {
  hostMemberId: string;
  hostName: string;
  guests: number;
  converted: number;
}

/**
 * Egyptian mobile to E.164 (+20 1x xxxx xxxx), same rule as public.normalize_eg_mobile(). Accepts 01xxxxxxxxx,
 * 1xxxxxxxxx, +20..., 0020... and Arabic-Indic digits. null when it is not a valid Egyptian mobile.
 */
export function normalizeEgMobile(phone: string): string | null {
  const digits = phone
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, "");
  let ten: string | null = null;
  if (/^00201[0125]\d{8}$/.test(digits)) ten = digits.slice(-10);
  else if (/^201[0125]\d{8}$/.test(digits)) ten = digits.slice(-10);
  else if (/^01[0125]\d{8}$/.test(digits)) ten = digits.slice(-10);
  else if (/^1[0125]\d{8}$/.test(digits)) ten = digits;
  return ten ? `+20${ten}` : null;
}

/** "+201012345678" -> "01012345678" (how staff read and type numbers). */
export function localEgMobile(e164: string): string {
  return /^\+20\d{10}$/.test(e164) ? `0${e164.slice(3)}` : e164;
}

/** Live hint while typing: digits typed of 11, and whether it is valid. */
export function egMobileProgress(phone: string): { typed: number; isValid: boolean } {
  const digits = phone.replace(/\D/g, "");
  const local = digits.startsWith("20") ? `0${digits.slice(2)}` : digits.startsWith("1") ? `0${digits}` : digits;
  return { typed: Math.min(local.length, 11), isValid: normalizeEgMobile(phone) !== null };
}
