import type { Result } from "@9thround/shared-kernel";

/** offer: only members who agreed to offers. news: every member. competition: written by the database when registration opens. */
export type AnnouncementKind = "offer" | "news" | "competition";
export type SendableAnnouncementKind = Exclude<AnnouncementKind, "competition">;

export const MAX_ANNOUNCEMENT_TITLE_LENGTH = 80;
export const MAX_ANNOUNCEMENT_BODY_LENGTH = 600;
export const MAX_ANNOUNCEMENT_IMAGE_BYTES = 3 * 1024 * 1024;
export const ANNOUNCEMENT_IMAGE_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** A message as the signed-in member sees it. */
export interface MemberAnnouncement {
  id: string;
  kind: AnnouncementKind;
  title: string;
  body: string;
  partnerName: string | null;
  discountCode: string | null;
  linkUrl: string | null;
  imageUrl: string | null;
  challengeId: string | null;
  expiresAt: string | null;
  createdAt: string;
  isRead: boolean;
}

/** A sent message as managers see it, with how many it is for and how many saw it. */
export interface SentAnnouncement {
  id: string;
  kind: AnnouncementKind;
  title: string;
  body: string;
  partnerName: string | null;
  discountCode: string | null;
  imageUrl: string | null;
  /** Title of the competition whose athletes it is limited to, if any. */
  audience: string | null;
  expiresAt: string | null;
  withdrawnAt: string | null;
  createdAt: string;
  reach: number;
  seen: number;
}

export interface AnnouncementAudience {
  kind: SendableAnnouncementKind;
  /** Only this competition's athletes. Null: every member. */
  challengeId: string | null;
  /** Null: every branch (super admin) or the caller's own branch (branch manager). */
  branchId: string | null;
}

export interface PublishAnnouncementInput extends AnnouncementAudience {
  title: string;
  body: string;
  partnerName: string;
  discountCode: string;
  linkUrl: string;
  imagePath: string | null;
  expiresAt: string | null;
}

export interface MemberAnnouncementRepository {
  listOwn(): Promise<Result<MemberAnnouncement[]>>;
  markRead(ids: string[]): Promise<Result<void>>;
  /** Whether the signed-in member agreed to receive offers. */
  getOffersConsent(): Promise<Result<boolean>>;
  setOffersConsent(optIn: boolean): Promise<Result<void>>;
  listSent(): Promise<Result<SentAnnouncement[]>>;
  countReach(audience: AnnouncementAudience): Promise<Result<number>>;
  uploadImage(file: Blob): Promise<Result<string>>;
  publish(input: PublishAnnouncementInput): Promise<Result<void>>;
  withdraw(id: string): Promise<Result<void>>;
}
