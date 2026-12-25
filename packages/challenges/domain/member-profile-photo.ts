import type { Result } from "@9thround/shared-kernel";

/** The longest data URL the database accepts for a member's photo. */
export const MAX_PROFILE_PHOTO_LENGTH = 40_000;

/** Photos are small data URLs (JPEG or WebP), already shrunk on the member's phone. */
export interface MemberProfilePhotoRepository {
  getOwn(): Promise<Result<string | null>>;
  /** Null removes it. */
  setOwn(image: string | null): Promise<Result<void>>;
  /** A manager takes down somebody's unsuitable photo. */
  removeFor(profileId: string): Promise<Result<void>>;
  /** By profile id. People without a photo, or whom the caller may not see, are simply missing. */
  listFor(profileIds: string[]): Promise<Result<Map<string, string>>>;
}
