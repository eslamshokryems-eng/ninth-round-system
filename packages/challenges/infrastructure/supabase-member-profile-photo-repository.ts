import { domainError, err, ok } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import type { MemberProfilePhotoRepository } from "../domain/member-profile-photo";

/** Keeps the id list in the request URL to a safe length. */
const CHUNK = 100;

export class SupabaseMemberProfilePhotoRepository implements MemberProfilePhotoRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  async getOwn(): Promise<Result<string | null>> {
    const { data } = await this.client.auth.getUser();
    if (!data.user) return err(domainError("NOT_AUTHENTICATED", "You must be signed in."));
    const own = await this.listFor([data.user.id]);
    return own.isErr ? err(own.error) : ok(own.value.get(data.user.id) ?? null);
  }

  async setOwn(image: string | null): Promise<Result<void>> {
    const { error } = await this.client.rpc("set_my_photo", { p_image: image });
    return error ? err(domainError("PROFILE_PHOTO_FAILED", error.message)) : ok(undefined);
  }

  async removeFor(profileId: string): Promise<Result<void>> {
    const { error } = await this.client.rpc("remove_member_photo", { p_profile_id: profileId });
    return error ? err(domainError("PROFILE_PHOTO_FAILED", error.message)) : ok(undefined);
  }

  async listFor(profileIds: string[]): Promise<Result<Map<string, string>>> {
    const photos = new Map<string, string>();
    for (let from = 0; from < profileIds.length; from += CHUNK) {
      const { data, error } = await this.client
        .from("member_profile_photos")
        .select("profile_id, image")
        .in("profile_id", profileIds.slice(from, from + CHUNK));
      if (error) return err(domainError("PROFILE_PHOTO_FAILED", error.message));
      for (const row of (data ?? []) as { profile_id: string; image: string }[]) photos.set(row.profile_id, row.image);
    }
    return ok(photos);
  }
}
