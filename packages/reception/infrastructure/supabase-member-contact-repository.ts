import { err, ok } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import type { SavedMemberSegment } from "../domain/member-contact";
import { rpcError } from "./rpc-error";

/** Contact log, notifications and saved segments (20261229000006_members_list_power_ups.sql). */
export class SupabaseMemberContactRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  private rpc(fn: string, args: Record<string, unknown>) {
    return this.client.rpc(fn as never, args as never);
  }

  async logWhatsApp(input: { memberId: string; templateKey: string | null; text: string; batchId: string | null }): Promise<Result<string>> {
    const { data, error } = await this.rpc("log_member_contact", {
      p_member_id: input.memberId,
      p_channel: "whatsapp",
      p_template_key: input.templateKey,
      p_message_text: input.text,
      p_batch_id: input.batchId,
    });
    if (error) return err(rpcError(error.message, "LOG_CONTACT_FAILED"));
    return ok(String(data));
  }

  async pushReach(memberIds: string[]): Promise<Result<{ total: number; reachable: number }>> {
    const { data, error } = await this.rpc("member_push_reach", { p_member_ids: memberIds });
    if (error) return err(rpcError(error.message, "PUSH_REACH_FAILED"));
    const row = (Array.isArray(data) ? data[0] : data) as { total: number; reachable: number } | undefined;
    return ok({ total: Number(row?.total ?? 0), reachable: Number(row?.reachable ?? 0) });
  }

  async notify(memberIds: string[], title: string, body: string): Promise<Result<{ total: number; reached: number }>> {
    const { data, error } = await this.rpc("notify_members", { p_member_ids: memberIds, p_title: title, p_body: body });
    if (error) return err(rpcError(error.message, "NOTIFY_FAILED"));
    const row = (Array.isArray(data) ? data[0] : data) as { total: number; reached: number } | undefined;
    return ok({ total: Number(row?.total ?? 0), reached: Number(row?.reached ?? 0) });
  }

  async listSegments(): Promise<Result<SavedMemberSegment[]>> {
    const { data, error } = await this.client
      .from("saved_member_segments" as never)
      .select("id, name, filters, owner_id, created_at")
      .order("name", { ascending: true });
    if (error) return err(rpcError(error.message, "LIST_SEGMENTS_FAILED"));
    return ok(
      ((data ?? []) as unknown as { id: string; name: string; filters: Record<string, unknown>; owner_id: string; created_at: string }[]).map((s) => ({
        id: s.id,
        name: s.name,
        filters: s.filters,
        ownerId: s.owner_id,
        createdAt: s.created_at,
      })),
    );
  }

  async saveSegment(name: string, filters: Record<string, unknown>): Promise<Result<string>> {
    const { data, error } = await this.rpc("save_member_segment", { p_name: name, p_filters: filters });
    if (error) return err(rpcError(error.message, "SAVE_SEGMENT_FAILED"));
    return ok(String(data));
  }

  async deleteSegment(id: string): Promise<Result<void>> {
    const { error } = await this.rpc("delete_member_segment", { p_segment_id: id });
    if (error) return err(rpcError(error.message, "DELETE_SEGMENT_FAILED"));
    return ok(undefined);
  }
}
