import { domainError, err, ok } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import {
  ANNOUNCEMENT_IMAGE_TYPES,
  MAX_ANNOUNCEMENT_IMAGE_BYTES,
  type AnnouncementAudience,
  type AnnouncementKind,
  type MemberAnnouncement,
  type MemberAnnouncementRepository,
  type PublishAnnouncementInput,
  type SentAnnouncement,
} from "../domain/member-announcement";

const BUCKET = "announcement-images";

interface AnnouncementRow {
  id: string;
  kind: AnnouncementKind;
  title: string;
  body: string;
  partner_name: string | null;
  discount_code: string | null;
  image_path: string | null;
  expires_at: string | null;
  created_at: string;
}

/** Offers, news and "registration is open". Every rule about who sees or sends what is in the RPCs. */
export class SupabaseMemberAnnouncementRepository implements MemberAnnouncementRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  async listOwn(): Promise<Result<MemberAnnouncement[]>> {
    const { data, error } = await this.client.rpc("my_announcements");
    if (error) return err(domainError("ANNOUNCEMENTS_LIST_FAILED", error.message));
    const rows = (data ?? []) as (AnnouncementRow & { link_url: string | null; challenge_id: string | null; is_read: boolean })[];
    return ok(
      rows.map((row) => ({ ...this.common(row), linkUrl: row.link_url, challengeId: row.challenge_id, isRead: row.is_read })),
    );
  }

  async markRead(ids: string[]): Promise<Result<void>> {
    const { error } = await this.client.rpc("mark_announcements_read", { p_ids: ids });
    return error ? err(domainError("ANNOUNCEMENTS_READ_FAILED", error.message)) : ok(undefined);
  }

  async getOffersConsent(): Promise<Result<boolean>> {
    const { data: userData } = await this.client.auth.getUser();
    if (!userData.user) return err(domainError("NOT_AUTHENTICATED", "You must be signed in."));
    const { data, error } = await this.client
      .from("challenge_signups")
      .select("marketing_opt_in")
      .eq("profile_id", userData.user.id)
      .maybeSingle();
    if (error) return err(domainError("OFFERS_CONSENT_FAILED", error.message));
    return ok((data as { marketing_opt_in: boolean } | null)?.marketing_opt_in ?? false);
  }

  async setOffersConsent(optIn: boolean): Promise<Result<void>> {
    const { error } = await this.client.rpc("set_offers_consent", { p_opt_in: optIn });
    return error ? err(domainError("OFFERS_CONSENT_FAILED", error.message)) : ok(undefined);
  }

  async listSent(): Promise<Result<SentAnnouncement[]>> {
    const { data, error } = await this.client.rpc("list_announcements");
    if (error) return err(domainError("ANNOUNCEMENTS_LIST_FAILED", error.message));
    const rows = (data ?? []) as (AnnouncementRow & {
      audience: string | null;
      withdrawn_at: string | null;
      reach: number;
      seen: number;
    })[];
    return ok(
      rows.map((row) => ({
        ...this.common(row),
        audience: row.audience,
        withdrawnAt: row.withdrawn_at,
        reach: row.reach,
        seen: row.seen,
      })),
    );
  }

  async countReach(audience: AnnouncementAudience): Promise<Result<number>> {
    const { data, error } = await this.client.rpc("announcement_reach", {
      p_kind: audience.kind,
      p_challenge_id: audience.challengeId,
      p_branch_id: audience.branchId,
    });
    return error ? err(domainError("ANNOUNCEMENT_REACH_FAILED", error.message)) : ok(Number(data));
  }

  async uploadImage(file: Blob): Promise<Result<string>> {
    const extension = ANNOUNCEMENT_IMAGE_TYPES[file.type];
    if (!extension) return err(domainError("ANNOUNCEMENT_IMAGE_TYPE", "The picture must be a JPG, PNG or WebP."));
    if (file.size > MAX_ANNOUNCEMENT_IMAGE_BYTES) return err(domainError("ANNOUNCEMENT_IMAGE_SIZE", "The picture must be under 3 MB."));
    const path = `${crypto.randomUUID()}.${extension}`;
    const { error } = await this.client.storage.from(BUCKET).upload(path, file, { contentType: file.type, upsert: false });
    return error ? err(domainError("ANNOUNCEMENT_IMAGE_FAILED", error.message)) : ok(path);
  }

  async publish(input: PublishAnnouncementInput): Promise<Result<void>> {
    const { error } = await this.client.rpc("publish_announcement", {
      p_kind: input.kind,
      p_title: input.title,
      p_body: input.body,
      p_partner_name: input.partnerName,
      p_discount_code: input.discountCode,
      p_link_url: input.linkUrl,
      p_image_path: input.imagePath,
      p_challenge_id: input.challengeId,
      p_branch_id: input.branchId,
      p_expires_at: input.expiresAt,
    });
    return error ? err(domainError("ANNOUNCEMENT_PUBLISH_FAILED", error.message)) : ok(undefined);
  }

  async withdraw(id: string): Promise<Result<void>> {
    const { error } = await this.client.rpc("withdraw_announcement", { p_id: id });
    return error ? err(domainError("ANNOUNCEMENT_WITHDRAW_FAILED", error.message)) : ok(undefined);
  }

  private common(row: AnnouncementRow) {
    return {
      id: row.id,
      kind: row.kind,
      title: row.title,
      body: row.body,
      partnerName: row.partner_name,
      discountCode: row.discount_code,
      imageUrl: row.image_path ? this.client.storage.from(BUCKET).getPublicUrl(row.image_path).data.publicUrl : null,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
    };
  }
}
