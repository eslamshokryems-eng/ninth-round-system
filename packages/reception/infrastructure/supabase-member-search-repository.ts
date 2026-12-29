import { domainError, err, ok } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import type { MemberSearchRepository } from "../domain/member-search-repository";
import type { MemberExportRow, MemberSearchResult, MembershipStatus } from "../domain/member-search-result";
import { freezeDaysLeft, frozenUntil } from "../domain/membership-freeze";

interface FreezeEmbedRow {
  start_date: string;
  planned_days: number;
  end_date: string | null;
  cancelled_at: string | null;
}

/** Cairo calendar day, same as public.cairo_today(). */
export function cairoTodayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

const MEMBERSHIP_EMBED =
  "memberships(id, status, end_date, price, final_price, bonus_days, tracks_balance, freeze_days_allowed, freeze_days_used, transferred_to_member_id, " +
  "membership_freezes(start_date, planned_days, end_date, cancelled_at), membership_payments(amount))";

interface MemberSearchRow {
  id: string;
  member_code: string;
  full_name: string;
  phone: string;
  memberships: {
    id?: string;
    status: MembershipStatus;
    end_date: string | null;
    price?: number | null;
    final_price?: number | null;
    bonus_days?: number | null;
    tracks_balance?: boolean | null;
    membership_payments?: { amount: number }[] | null;
    freeze_days_allowed?: number | null;
    freeze_days_used?: number | null;
    membership_freezes?: FreezeEmbedRow[] | null;
  }[];
}

interface MemberExportDbRow {
  id: string;
  member_code: string;
  full_name: string;
  phone: string;
  gender: string | null;
  branch: { name: string | null } | null;
  memberships:
    | (FreezeFieldsSource & { start_date: string | null; end_date: string | null; membership_type: { name: string | null } | null })[]
    | null;
}

// RLS's one-active-membership-per-member constraint means at most one
// membership row here has status "active" — prefer that one, since it's
// what Reception needs at a glance. But a member's most recent period can
// also be expired/cancelled (no active row at all), and that's still the
// member's real current status — falling through to "no membership" for
// them instead of "expired" is what broke the Members page's Expired
// filter for anyone whose membership had actually lapsed. So when there's
// no active row, fall back to the most recent one by end_date.
export function pickCurrentMembership<M extends { status: MembershipStatus; end_date: string | null }>(memberships: M[]): M | null {
  return (
    memberships.find((m) => m.status === "active") ??
    memberships.reduce<M | null>((latest, m) => {
      if (!m.end_date) return latest;
      if (!latest || !latest.end_date || m.end_date > latest.end_date) return m;
      return latest;
    }, null)
  );
}

type FreezeFieldsSource = {
  status: MembershipStatus;
  freeze_days_allowed?: number | null;
  freeze_days_used?: number | null;
  membership_freezes?: FreezeEmbedRow[] | null;
};

/** Frozen-until and freeze-days-left for the current membership (only an active one can be frozen). */
export function freezeFields(current: FreezeFieldsSource | null, todayIso: string): { frozenUntil: string | null; freezeDaysLeft: number | null } {
  if (!current || current.status !== "active") return { frozenUntil: null, freezeDaysLeft: null };
  const input = {
    daysAllowed: current.freeze_days_allowed ?? 0,
    daysUsed: current.freeze_days_used ?? 0,
    freezes: (current.membership_freezes ?? []).map((f) => ({
      startDate: f.start_date,
      plannedDays: f.planned_days,
      endDate: f.end_date,
      cancelledAt: f.cancelled_at,
    })),
  };
  return { frozenUntil: frozenUntil(input, todayIso), freezeDaysLeft: input.daysAllowed > 0 ? freezeDaysLeft(input) : null };
}

type PriceFieldsSource = {
  id?: string;
  price?: number | null;
  final_price?: number | null;
  bonus_days?: number | null;
  tracks_balance?: boolean | null;
  membership_payments?: { amount: number }[] | null;
};

/** Price, paid price, bonus and balance due of the current membership. */
export function priceFields(current: PriceFieldsSource | null): {
  currentMembershipId: string | null;
  currentPrice: number | null;
  currentFinalPrice: number | null;
  currentBonusDays: number | null;
  balanceDue: number | null;
} {
  if (!current) return { currentMembershipId: null, currentPrice: null, currentFinalPrice: null, currentBonusDays: null, balanceDue: null };
  const finalPrice = current.final_price === null || current.final_price === undefined ? null : Number(current.final_price);
  const paid = (current.membership_payments ?? []).reduce((sum, p) => sum + Number(p.amount), 0);
  const due = current.tracks_balance && finalPrice !== null ? Math.max(0, Math.round((finalPrice - paid) * 100) / 100) : null;
  return {
    currentMembershipId: current.id ?? null,
    currentPrice: current.price === null || current.price === undefined ? null : Number(current.price),
    currentFinalPrice: finalPrice,
    currentBonusDays: current.bonus_days ?? null,
    balanceDue: due && due > 0 ? due : null,
  };
}

export function toSearchResult(row: MemberSearchRow, todayIso: string = cairoTodayIso()): MemberSearchResult {
  const current = pickCurrentMembership(row.memberships);
  const freeze = freezeFields(current, todayIso);
  return {
    memberId: row.id,
    memberCode: row.member_code,
    fullName: row.full_name,
    phone: row.phone,
    activeMembershipStatus: current?.status ?? null,
    activeMembershipEndDate: current?.end_date ?? null,
    frozenUntil: freeze.frozenUntil,
    freezeDaysLeft: freeze.freezeDaysLeft,
    ...priceFields(current),
    transferredToMemberId: (current as { transferred_to_member_id?: string | null } | null)?.transferred_to_member_id ?? null,
  };
}

export class SupabaseMemberSearchRepository implements MemberSearchRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  async search(query: string): Promise<Result<MemberSearchResult[]>> {
    const escaped = query.replace(/[%,]/g, "");
    const { data, error } = await this.client
      .from("members")
      .select(`id, member_code, full_name, phone, ${MEMBERSHIP_EMBED}`)
      .or(`full_name.ilike.%${escaped}%,phone.ilike.%${escaped}%,member_code.ilike.%${escaped}%`)
      .limit(25);

    if (error) {
      return err(domainError("MEMBER_SEARCH_FAILED", error.message));
    }
    return ok((data as unknown as MemberSearchRow[]).map((row) => toSearchResult(row)));
  }

  async list(): Promise<Result<MemberSearchResult[]>> {
    // A flat 200-row cap, not real pagination — fine for a single-branch
    // club today; once membership count grows past that, this needs a
    // proper paginated/infinite-scroll list instead of a bigger limit.
    const { data, error } = await this.client
      .from("members")
      .select(`id, member_code, full_name, phone, ${MEMBERSHIP_EMBED}`)
      .order("full_name", { ascending: true })
      .limit(200);

    if (error) {
      return err(domainError("MEMBER_LIST_FAILED", error.message));
    }
    return ok((data as unknown as MemberSearchRow[]).map((row) => toSearchResult(row)));
  }

  async listForExport(query: string | null): Promise<Result<MemberExportRow[]>> {
    const PAGE = 1000;
    const escaped = query?.trim() ? query.replace(/[%,]/g, "") : null;
    const out: MemberExportRow[] = [];
    const today = cairoTodayIso();
    for (let fromRow = 0; ; fromRow += PAGE) {
      let q = this.client
        .from("members")
        .select("id, member_code, full_name, phone, gender, branch:branches (name), memberships(status, start_date, end_date, freeze_days_allowed, freeze_days_used, membership_type:membership_types (name), membership_freezes(start_date, planned_days, end_date, cancelled_at))");
      if (escaped) q = q.or(`full_name.ilike.%${escaped}%,phone.ilike.%${escaped}%,member_code.ilike.%${escaped}%`);
      const { data, error } = await q.order("full_name", { ascending: true }).order("id", { ascending: true }).range(fromRow, fromRow + PAGE - 1);
      if (error) {
        return err(domainError("MEMBER_LIST_FAILED", error.message));
      }
      const rows = data as unknown as MemberExportDbRow[];
      for (const row of rows) {
        const current = pickCurrentMembership(row.memberships ?? []);
        out.push({
          memberId: row.id,
          memberCode: row.member_code,
          fullName: row.full_name,
          phone: row.phone,
          gender: row.gender,
          branchName: row.branch?.name ?? null,
          activeMembershipStatus: current?.status ?? null,
          activeMembershipEndDate: current?.end_date ?? null,
          membershipStartDate: current?.start_date ?? null,
          membershipTypeName: current?.membership_type?.name ?? null,
          ...freezeFields(current, today),
        });
      }
      if (rows.length < PAGE) break;
    }
    return ok(out);
  }

  async findByQrCode(qrCode: string): Promise<Result<MemberSearchResult | null>> {
    const { data, error } = await this.client
      .from("members")
      .select(`id, member_code, full_name, phone, ${MEMBERSHIP_EMBED}`)
      .eq("qr_code", qrCode)
      .maybeSingle();

    if (error) {
      return err(domainError("MEMBER_LOOKUP_FAILED", error.message));
    }
    return ok(data ? toSearchResult(data as unknown as MemberSearchRow) : null);
  }
}
