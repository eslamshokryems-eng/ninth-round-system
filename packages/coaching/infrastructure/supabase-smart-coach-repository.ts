import { domainError, err, ok } from "@9thround/shared-kernel";
import type { Result } from "@9thround/shared-kernel";
import type { TypedSupabaseClient } from "@9thround/supabase-client";
import type { AddNotePayload, AlertPayload, SmartCoachRepository } from "../domain/smart-coach-repository";
import type { CoachCheckInResult, StationCredentials, TrainingFocus } from "../domain/smart-coach";
import { errorCodeFromMessage } from "../domain/rules";
import {
  toAlert,
  toCheckInCard,
  toDailyFocus,
  toHandover,
  toManagerOverview,
  toMemberProfile,
  toNote,
  toOpenItems,
  toSearchHit,
  toShift,
  toSnapshot,
  toStationListItem,
} from "./mappers";

interface RpcError {
  message: string;
  code?: string;
}

/** Postgres CHECK / unique violations become an input error, everything else keeps the function's own code. */
export function toDomainError(error: RpcError, fallback: string) {
  if (error.code === "23514") return domainError("INVALID_INPUT", error.message);
  return domainError(errorCodeFromMessage(error.message, fallback), error.message);
}

type Json = Record<string, unknown>;

export class SupabaseSmartCoachRepository implements SmartCoachRepository {
  constructor(private readonly client: TypedSupabaseClient) {}

  /** The sc_* functions are not in the generated Database type yet; the casts are confined to this one method. */
  private async call<T>(fn: string, args: Record<string, unknown>, fallback: string, map: (data: unknown) => T): Promise<Result<T>> {
    const { data, error } = await this.client.rpc(fn as never, args as never);
    if (error) return err(toDomainError(error as RpcError, fallback));
    try {
      return ok(map(data));
    } catch (e) {
      return err(domainError(fallback, e instanceof Error ? e.message : "Unexpected response"));
    }
  }

  stationSnapshot(input: { branchId?: string | null; stationId?: string | null }) {
    return this.call("sc_station_snapshot", { p_branch_id: input.branchId ?? null, p_station_id: input.stationId ?? null, p_limit: 60 },
      "SMART_COACH_LOAD_FAILED", toSnapshot);
  }

  checkInCard(checkInId: string) {
    return this.call("sc_get_check_in_card", { p_check_in_id: checkInId }, "SMART_COACH_LOAD_FAILED", toCheckInCard);
  }

  memberProfile(memberId: string) {
    return this.call("sc_member_profile", { p_member_id: memberId, p_notes_limit: 20 }, "SMART_COACH_LOAD_FAILED", toMemberProfile);
  }

  memberNotes(memberId: string, before: string) {
    return this.call("sc_member_notes", { p_member_id: memberId, p_before: before, p_limit: 20 }, "SMART_COACH_LOAD_FAILED",
      (d) => {
        const j = (d ?? {}) as Json;
        return { notes: (Array.isArray(j.notes) ? j.notes : []).map(toNote), hasMore: j.has_more === true };
      });
  }

  searchMembers(term: string) {
    return this.call("sc_search_members", { p_term: term, p_branch_id: null, p_limit: 20 }, "SMART_COACH_SEARCH_FAILED",
      (d) => (Array.isArray(d) ? d.map(toSearchHit) : []));
  }

  async checkIn(memberId: string): Promise<Result<CoachCheckInResult>> {
    const { data, error } = await this.client.rpc("check_in_member", { p_member_id: memberId }).single();
    if (error) return err(toDomainError(error as RpcError, "CHECK_IN_FAILED"));
    const row = data as unknown as { check_in_id: string; checked_in_at: string; already_checked_in?: boolean; source?: string };
    return ok({
      checkInId: row.check_in_id,
      checkedInAt: row.checked_in_at,
      alreadyCheckedIn: row.already_checked_in === true,
      source: row.source === "coach" ? "coach" : "reception",
    });
  }

  addNote(p: AddNotePayload) {
    return this.call("sc_add_note", {
      p_member_id: p.memberId, p_training_focus: p.trainingFocus, p_notes: p.notes, p_follow_up_required: p.followUpRequired,
      p_client_request_id: p.clientRequestId, p_check_in_id: p.checkInId,
    }, "SAVE_NOTE_FAILED", (d) => {
      const j = (d ?? {}) as Json;
      return { note: toNote(j.note), duplicate: j.duplicate === true };
    });
  }

  correctNote(noteId: string, p: { trainingFocus: AddNotePayload["trainingFocus"]; notes: string | null; followUpRequired: boolean; reason: string | null }) {
    return this.call("sc_correct_note", {
      p_note_id: noteId, p_training_focus: p.trainingFocus, p_notes: p.notes, p_follow_up_required: p.followUpRequired, p_reason: p.reason,
    }, "SAVE_NOTE_FAILED", toNote);
  }

  clearFollowUp(noteId: string) {
    return this.call("sc_clear_follow_up", { p_note_id: noteId }, "SAVE_NOTE_FAILED", toNote);
  }

  reportAlert(memberId: string, p: AlertPayload) {
    return this.call("sc_report_alert", {
      p_member_id: memberId, p_category: p.category, p_description: p.description, p_training_precautions: p.trainingPrecautions,
      p_source: p.source, p_review_date: p.reviewDate,
    }, "SAVE_ALERT_FAILED", toAlert);
  }

  updateAlert(alertId: string, p: AlertPayload) {
    return this.call("sc_update_alert", {
      p_alert_id: alertId, p_category: p.category, p_description: p.description, p_training_precautions: p.trainingPrecautions,
      p_source: p.source, p_review_date: p.reviewDate,
    }, "SAVE_ALERT_FAILED", toAlert);
  }

  resolveAlert(alertId: string, resolutionNote: string | null) {
    return this.call("sc_resolve_alert", { p_alert_id: alertId, p_resolution_note: resolutionNote }, "SAVE_ALERT_FAILED", toAlert);
  }

  listStations() {
    return this.call("sc_list_stations", { p_branch_id: null }, "SMART_COACH_LOAD_FAILED", (d) => (Array.isArray(d) ? d.map(toStationListItem) : []));
  }

  registerStation(deviceName: string) {
    return this.call("sc_register_station", { p_device_name: deviceName, p_branch_id: null }, "STATION_SAVE_FAILED", toCredentials);
  }

  resetStationToken(stationId: string) {
    return this.call("sc_reset_station_token", { p_station_id: stationId }, "STATION_SAVE_FAILED", toCredentials);
  }

  setStationStatus(stationId: string, status: "active" | "disabled") {
    return this.call("sc_set_station_status", { p_station_id: stationId, p_status: status }, "STATION_SAVE_FAILED", () => undefined);
  }

  stationHeartbeat(stationId: string, token: string) {
    return this.call("sc_station_heartbeat", { p_station_id: stationId, p_token: token }, "STATION_HEARTBEAT_FAILED", (d) => {
      const j = (d ?? {}) as Json;
      return { ok: j.ok === true, reason: typeof j.reason === "string" ? j.reason : null, deviceName: typeof j.device_name === "string" ? j.device_name : null };
    });
  }

  startShift(input: { stationId: string | null; stationToken: string | null; receiveHandoverId: string | null }) {
    return this.call("sc_start_shift", {
      p_station_id: input.stationId, p_station_token: input.stationToken, p_receive_handover_id: input.receiveHandoverId,
    }, "SHIFT_FAILED", toShift);
  }

  shiftSummary(shiftId: string) {
    return this.call("sc_shift_summary", { p_shift_id: shiftId }, "SHIFT_FAILED", (d) => {
      const j = (d ?? {}) as Json;
      return { shift: toShift(j.shift), openItems: toOpenItems(j.open_items) };
    });
  }

  endShift(shiftId: string, handoverSummary: string | null) {
    return this.call("sc_end_shift", { p_shift_id: shiftId, p_handover_summary: handoverSummary }, "SHIFT_FAILED", toShiftAndHandover);
  }

  forceEndShift(shiftId: string, reason: string) {
    return this.call("sc_force_end_shift", { p_shift_id: shiftId, p_reason: reason }, "SHIFT_FAILED", toShiftAndHandover);
  }

  closeHandover(handoverId: string, note: string | null) {
    return this.call("sc_close_handover", { p_handover_id: handoverId, p_note: note }, "SHIFT_FAILED", toHandover);
  }

  receiveHandover(handoverId: string) {
    return this.call("sc_receive_handover", { p_handover_id: handoverId }, "SHIFT_FAILED", toHandover);
  }

  setDailyFocus(focus: TrainingFocus[]) {
    return this.call("sc_set_daily_focus", { p_training_focus: focus, p_branch_id: null }, "NOTE_FAILED",
      (d) => (d ? toDailyFocus(d) : null));
  }

  managerOverview(day: string | null) {
    return this.call("sc_manager_overview", { p_branch_id: null, p_day: day }, "SMART_COACH_LOAD_FAILED", toManagerOverview);
  }

  shiftHistory(from: string | null, to: string | null) {
    return this.call("sc_shift_history", { p_branch_id: null, p_from: from, p_to: to }, "SMART_COACH_LOAD_FAILED", (d) =>
      (Array.isArray(d) ? d : []).map((x) => {
        const j = (x ?? {}) as Json;
        return { shift: toShift(j.shift), handover: j.handover ? toHandover(j.handover) : null };
      }));
  }

  closeDay(day: string | null, note: string | null) {
    return this.call("sc_close_day", { p_branch_id: null, p_day: day, p_note: note }, "CLOSE_DAY_FAILED", (d) => ({
      operatingDay: String(((d ?? {}) as Json).operating_day ?? ""),
    }));
  }

  saveSettings(input: { branchId: string; timezone: string; operatingDayStartsAt: string; inactivityLockMinutes: number }) {
    return this.call("sc_save_branch_settings", {
      p_branch_id: input.branchId, p_timezone: input.timezone, p_operating_day_starts_at: input.operatingDayStartsAt,
      p_inactivity_lock_minutes: input.inactivityLockMinutes,
    }, "SETTINGS_SAVE_FAILED", () => undefined);
  }
}

function toCredentials(d: unknown): StationCredentials {
  const j = (d ?? {}) as Json;
  return { stationId: String(j.station_id ?? ""), deviceCode: String(j.device_code ?? ""), deviceName: String(j.device_name ?? ""), token: String(j.token ?? "") };
}

function toShiftAndHandover(d: unknown) {
  const j = (d ?? {}) as Json;
  return { shift: toShift(j.shift), handover: toHandover(j.handover) };
}
