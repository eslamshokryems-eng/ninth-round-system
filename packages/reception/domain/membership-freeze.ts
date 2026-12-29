/** Membership freeze (20261229000001_membership_freeze.sql). Dates are plain "YYYY-MM-DD" Cairo calendar days. */
export interface MembershipFreeze {
  freezeId: string;
  membershipId: string;
  startDate: string;
  plannedDays: number;
  /** First day back when the freeze was ended early; null while it runs its planned length. */
  endDate: string | null;
  actualDays: number | null;
  reason: string | null;
  overAllowance: boolean;
  createdAt: string;
  createdByName: string | null;
  endedByName: string | null;
  cancelledAt: string | null;
}

/** The days / times a membership may use without a manager, and what it has used. */
export interface FreezeAllowance {
  daysAllowed: number;
  timesAllowed: number;
  daysUsed: number;
}

export type FreezeState = "scheduled" | "active" | "finished" | "cancelled";

export interface FreezeMembershipInput {
  membershipId: string;
  startDate: string;
  days: number;
  reason: string | null;
}

export interface SetFreezeAllowanceInput {
  membershipId: string;
  days: number;
  times: number;
  reason: string | null;
}

export function addDaysToIso(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split("-").map(Number) as [number, number, number];
  const [y2, m2, d2] = toIso.split("-").map(Number) as [number, number, number];
  return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86_400_000);
}

/** The first day the member is back (exclusive end of the frozen period). */
export function freezeReturnDate(freeze: Pick<MembershipFreeze, "startDate" | "plannedDays" | "endDate">): string {
  return freeze.endDate ?? addDaysToIso(freeze.startDate, freeze.plannedDays);
}

/** Same rule as public.membership_freeze_on(): not cancelled and start <= day < return date. */
export function freezeState(freeze: MembershipFreeze, todayIso: string): FreezeState {
  if (freeze.cancelledAt) return "cancelled";
  if (freeze.startDate > todayIso) return "scheduled";
  if (todayIso < freezeReturnDate(freeze)) return "active";
  return "finished";
}

/** The freeze that covers today (frozen now), if any. */
export function currentFreeze(freezes: MembershipFreeze[], todayIso: string): MembershipFreeze | null {
  return freezes.find((f) => freezeState(f, todayIso) === "active") ?? null;
}

/** The open freeze (running now or scheduled): only one is allowed at a time. */
export function openFreeze(freezes: MembershipFreeze[], todayIso: string): MembershipFreeze | null {
  return freezes.find((f) => ["active", "scheduled"].includes(freezeState(f, todayIso))) ?? null;
}

export function freezeTimesUsed(freezes: MembershipFreeze[]): number {
  return freezes.filter((f) => !f.cancelledAt).length;
}

/** Whether a new freeze of `days` stays inside the allowance (reception may save it without a manager). */
export function isWithinAllowance(allowance: FreezeAllowance, timesUsed: number, days: number, startDate: string, todayIso: string): boolean {
  return allowance.daysUsed + days <= allowance.daysAllowed && timesUsed + 1 <= allowance.timesAllowed && startDate >= todayIso;
}

/** Freeze info for a list row: frozen-until date, or the days still left on the allowance. */
export interface FreezeBadgeInput {
  daysAllowed: number;
  daysUsed: number;
  freezes: { startDate: string; plannedDays: number; endDate: string | null; cancelledAt: string | null }[];
}

export function frozenUntil(input: FreezeBadgeInput, todayIso: string): string | null {
  const active = input.freezes.find(
    (f) => !f.cancelledAt && f.startDate <= todayIso && todayIso < freezeReturnDate(f),
  );
  return active ? freezeReturnDate(active) : null;
}

export function freezeDaysLeft(input: Pick<FreezeBadgeInput, "daysAllowed" | "daysUsed">): number {
  return Math.max(0, input.daysAllowed - input.daysUsed);
}
