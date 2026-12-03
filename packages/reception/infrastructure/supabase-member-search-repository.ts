import { domainError, err, ok } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import type { MemberSearchRepository } from "../domain/member-search-repository";
import type { MemberExportRow, MemberSearchResult, MembershipStatus } from "../domain/member-search-result";

interface MemberSearchRow {
  id: string;
  member_code: string;
  full_name: string;
  phone: string;
  memberships: { status: MembershipStatus; end_date: string | null }[];
}

interface MemberExportDbRow {
  id: string;
  member_code: string;
  full_name: string;
  phone: string;
  gender: string | null;
  branch: { name: string | null } | null;
  memberships: { status: MembershipStatus; start_date: string | null; end_date: string | null; membership_type: { name: string | null } | null }[] | null;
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

export function toSearchResult(row: MemberSearchRow): MemberSearchResult {
  const current = pickCurrentMembership(row.memberships);
  return {
    memberId: row.id,
    memberCode: row.member_code,
    fullName: row.full_name,
    phone: row.phone,
    activeMembershipStatus: current?.status ?? null,
    activeMembershipEndDate: current?.end_date ?? null,
  };
}

export class SupabaseMemberSearchRepository implements MemberSearchRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  async search(query: string): Promise<Result<MemberSearchResult[]>> {
    const escaped = query.replace(/[%,]/g, "");
    const { data, error } = await this.client
      .from("members")
      .select("id, member_code, full_name, phone, memberships(status, end_date)")
      .or(`full_name.ilike.%${escaped}%,phone.ilike.%${escaped}%,member_code.ilike.%${escaped}%`)
      .limit(25);

    if (error) {
      return err(domainError("MEMBER_SEARCH_FAILED", error.message));
    }
    return ok(data.map(toSearchResult));
  }

  async list(): Promise<Result<MemberSearchResult[]>> {
    // A flat 200-row cap, not real pagination — fine for a single-branch
    // club today; once membership count grows past that, this needs a
    // proper paginated/infinite-scroll list instead of a bigger limit.
    const { data, error } = await this.client
      .from("members")
      .select("id, member_code, full_name, phone, memberships(status, end_date)")
      .order("full_name", { ascending: true })
      .limit(200);

    if (error) {
      return err(domainError("MEMBER_LIST_FAILED", error.message));
    }
    return ok(data.map(toSearchResult));
  }

  async listForExport(query: string | null): Promise<Result<MemberExportRow[]>> {
    const PAGE = 1000;
    const escaped = query?.trim() ? query.replace(/[%,]/g, "") : null;
    const out: MemberExportRow[] = [];
    for (let fromRow = 0; ; fromRow += PAGE) {
      let q = this.client
        .from("members")
        .select("id, member_code, full_name, phone, gender, branch:branches (name), memberships(status, start_date, end_date, membership_type:membership_types (name))");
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
        });
      }
      if (rows.length < PAGE) break;
    }
    return ok(out);
  }

  async findByQrCode(qrCode: string): Promise<Result<MemberSearchResult | null>> {
    const { data, error } = await this.client
      .from("members")
      .select("id, member_code, full_name, phone, memberships(status, end_date)")
      .eq("qr_code", qrCode)
      .maybeSingle();

    if (error) {
      return err(domainError("MEMBER_LOOKUP_FAILED", error.message));
    }
    return ok(data ? toSearchResult(data) : null);
  }
}
