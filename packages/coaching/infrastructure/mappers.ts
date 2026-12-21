import type {
  AlertSummary,
  CheckInCard,
  CoachShift,
  DailyFocus,
  DayStats,
  FollowUpItem,
  Handover,
  ManagerOverview,
  MemberSearchHit,
  MemberTrainingProfile,
  ShiftOpenItems,
  SmartCoachSettings,
  StationInfo,
  StationListItem,
  StationSnapshot,
  TrainingAlert,
  TrainingNote,
  VisitStats,
} from "../domain/smart-coach";

/**
 * Maps the snake_case JSON the sc_* functions return to the domain types. Each mapper reads only the fields it names,
 * so an extra field added to a function later can never leak into the UI by accident.
 */
type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const strOrNull = (v: unknown): string | null => (v == null || v === "" ? null : String(v));
const num = (v: unknown): number => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const bool = (v: unknown): boolean => v === true;

export function toVisitStats(v: unknown): VisitStats {
  const j = obj(v);
  return {
    firstVisitAt: strOrNull(j.first_visit_at),
    lastVisitAt: strOrNull(j.last_visit_at),
    totalVisits: num(j.total_visits),
    visitsWithNotes: num(j.visits_with_notes),
    latestFocus: arr(j.latest_focus).map(str) as VisitStats["latestFocus"],
    latestNoteAt: strOrNull(j.latest_note_at),
  };
}

function toAlertSummary(v: unknown): AlertSummary {
  const j = obj(v);
  return { category: str(j.category) as AlertSummary["category"], description: str(j.description), source: str(j.source) as AlertSummary["source"] };
}

export function toCheckInCard(v: unknown): CheckInCard {
  const j = obj(v);
  return {
    checkInId: str(j.check_in_id),
    memberId: str(j.member_id),
    memberName: str(j.member_name),
    memberCode: str(j.member_code),
    profileImageUrl: strOrNull(j.profile_image_url),
    checkedInAt: str(j.checked_in_at),
    source: (str(j.source) || "reception") as CheckInCard["source"],
    operatorName: strOrNull(j.operator_name),
    memberSince: strOrNull(j.member_since),
    activeAlerts: arr(j.active_alerts).map(toAlertSummary),
    followUpOpen: bool(j.follow_up_open),
    hasNoteToday: bool(j.has_note_today),
    visits: toVisitStats(j.visits),
  };
}

export function toAlert(v: unknown): TrainingAlert {
  const j = obj(v);
  return {
    id: str(j.id),
    memberId: str(j.member_id),
    category: str(j.category) as TrainingAlert["category"],
    description: str(j.description),
    trainingPrecautions: strOrNull(j.training_precautions),
    source: (str(j.source) || "member_reported") as TrainingAlert["source"],
    status: (str(j.status) || "active") as TrainingAlert["status"],
    reviewDate: strOrNull(j.review_date),
    reportedByName: str(j.reported_by_name),
    reportedAt: str(j.reported_at),
    updatedAt: str(j.updated_at),
    resolvedByName: strOrNull(j.resolved_by_name),
    resolvedAt: strOrNull(j.resolved_at),
    resolutionNote: strOrNull(j.resolution_note),
  };
}

export function toNote(v: unknown): TrainingNote {
  const j = obj(v);
  return {
    id: str(j.id),
    memberId: str(j.member_id),
    coachId: strOrNull(j.coach_id),
    coachName: str(j.coach_name),
    checkInId: strOrNull(j.check_in_id),
    operatingDay: str(j.operating_day),
    trainingFocus: arr(j.training_focus).map(str) as TrainingNote["trainingFocus"],
    notes: strOrNull(j.notes),
    followUpRequired: bool(j.follow_up_required),
    followUpOpen: bool(j.follow_up_open),
    createdAt: str(j.created_at),
    correctedAt: strOrNull(j.corrected_at),
    correctionCount: num(j.correction_count),
    relatedAlertCategories: arr(j.related_alert_categories).map(str) as TrainingNote["relatedAlertCategories"],
  };
}

export function toMemberProfile(v: unknown): MemberTrainingProfile {
  const j = obj(v);
  const m = obj(j.member);
  const ms = obj(j.membership);
  const today = j.today_check_in ? obj(j.today_check_in) : null;
  const can = obj(j.can);
  return {
    member: {
      id: str(m.id),
      fullName: str(m.full_name),
      memberCode: str(m.member_code),
      profileImageUrl: strOrNull(m.profile_image_url),
      registeredAt: str(m.registered_at),
      branchId: str(m.branch_id),
    },
    membership: {
      firstStartDate: strOrNull(ms.first_start_date),
      status: (str(ms.status) || "none") as MemberTrainingProfile["membership"]["status"],
      currentStartDate: strOrNull(ms.current_start_date),
      currentEndDate: strOrNull(ms.current_end_date),
      programType: strOrNull(ms.program_type),
    },
    visits: toVisitStats(j.visits),
    todayCheckIn: today ? { id: str(today.id), checkedInAt: str(today.checked_in_at), source: str(today.source) as "reception" | "coach" } : null,
    alerts: arr(j.alerts).map(toAlert),
    notes: arr(j.notes).map(toNote),
    notesHasMore: bool(j.notes_has_more),
    operatingDay: str(j.operating_day),
    can: {
      writeNotes: bool(can.write_notes),
      manageNotes: bool(can.manage_notes),
      manageAlerts: bool(can.manage_alerts),
      checkIn: bool(can.check_in),
    },
  };
}

export function toSearchHit(v: unknown): MemberSearchHit {
  const j = obj(v);
  return {
    memberId: str(j.member_id),
    fullName: str(j.full_name),
    memberCode: str(j.member_code),
    profileImageUrl: strOrNull(j.profile_image_url),
    membershipActive: bool(j.membership_active),
    activeAlertCount: num(j.active_alert_count),
    lastVisitAt: strOrNull(j.last_visit_at),
  };
}

export function toShift(v: unknown): CoachShift {
  const j = obj(v);
  return {
    id: str(j.id),
    branchId: str(j.branch_id),
    stationId: strOrNull(j.station_id),
    stationName: strOrNull(j.station_name),
    coachId: strOrNull(j.coach_id),
    coachName: str(j.coach_name),
    operatingDay: str(j.operating_day),
    startedAt: str(j.started_at),
    endedAt: strOrNull(j.ended_at),
    status: (str(j.status) || "active") as CoachShift["status"],
    handoverSummary: strOrNull(j.handover_summary),
    endedByName: strOrNull(j.ended_by_name),
    endReason: strOrNull(j.end_reason),
  };
}

export function toFollowUp(v: unknown): FollowUpItem {
  const j = obj(v);
  return {
    kind: (str(j.kind) || "note") as FollowUpItem["kind"],
    id: str(j.id),
    memberId: str(j.member_id),
    memberName: str(j.member_name),
    memberCode: str(j.member_code),
    text: str(j.text),
    by: str(j.by),
    since: str(j.since),
  };
}

export function toOpenItems(v: unknown): ShiftOpenItems {
  const j = obj(v);
  return {
    checkInsDuringShift: num(j.check_ins_during_shift),
    notesWritten: num(j.notes_written),
    membersWithoutNote: arr(j.members_without_note).map((x) => {
      const m = obj(x);
      return { memberId: str(m.member_id), memberName: str(m.member_name), memberCode: str(m.member_code) };
    }),
    openFollowUps: arr(j.open_follow_ups).map(toFollowUp),
  };
}

export function toHandover(v: unknown): Handover {
  const j = obj(v);
  const items = j.open_items && Object.keys(obj(j.open_items)).length ? toOpenItems(j.open_items) : null;
  return {
    id: str(j.id),
    stationId: strOrNull(j.station_id),
    stationName: strOrNull(j.station_name),
    outgoingShiftId: str(j.outgoing_shift_id),
    outgoingCoachName: str(j.outgoing_coach_name),
    incomingCoachName: strOrNull(j.incoming_coach_name),
    handoverNotes: strOrNull(j.handover_notes),
    openItems: items,
    handedOverAt: str(j.handed_over_at),
    receivedAt: strOrNull(j.received_at),
    status: (str(j.status) || "pending") as Handover["status"],
    closedByName: strOrNull(j.closed_by_name),
    closeNote: strOrNull(j.close_note),
  };
}

function toSettings(v: unknown): SmartCoachSettings {
  const j = obj(v);
  return {
    timezone: str(j.timezone) || "Africa/Cairo",
    operatingDayStartsAt: (str(j.operating_day_starts_at) || "00:00").slice(0, 5),
    inactivityLockMinutes: num(j.inactivity_lock_minutes) || 10,
  };
}

function toStationInfo(v: unknown): StationInfo {
  const j = obj(v);
  return {
    id: str(j.id),
    deviceName: str(j.device_name),
    deviceCode: str(j.device_code),
    status: (str(j.status) || "active") as StationInfo["status"],
    activeShift: j.active_shift ? toShift(j.active_shift) : null,
    pendingHandover: j.pending_handover ? toHandover(j.pending_handover) : null,
  };
}

export function toStationListItem(v: unknown): StationListItem {
  const j = obj(v);
  return {
    ...toStationInfo(v),
    lastSeenAt: strOrNull(j.last_seen_at),
    lastSeenByName: strOrNull(j.last_seen_by_name),
    createdAt: str(j.created_at),
  };
}

export function toSnapshot(v: unknown): StationSnapshot {
  const j = obj(v);
  const b = j.branch ? obj(j.branch) : null;
  const can = obj(j.can);
  return {
    serverTime: str(j.server_time),
    operatingDay: str(j.operating_day),
    branch: b ? { id: str(b.id), name: str(b.name) } : null,
    settings: toSettings(j.settings),
    checkedInToday: num(j.checked_in_today),
    recentCheckIns: arr(j.recent_check_ins).map(toCheckInCard),
    activeAlertsToday: arr(j.active_alerts_today).map((x) => {
      const a = obj(x);
      return { memberId: str(a.member_id), memberName: str(a.member_name), memberCode: str(a.member_code), alert: toAlert(a.alert) };
    }),
    activeAlertsTotal: num(j.active_alerts_total),
    followUps: arr(j.follow_ups).map(toFollowUp),
    myShift: j.my_shift ? toShift(j.my_shift) : null,
    station: j.station ? toStationInfo(j.station) : null,
    lastHandover: j.last_handover ? toHandover(j.last_handover) : null,
    pendingHandovers: arr(j.pending_handovers).map(toHandover),
    startHandover: j.start_handover ? toHandover(j.start_handover) : null,
    dailyFocus: j.daily_focus ? toDailyFocus(j.daily_focus) : null,
    dayClosed: bool(j.day_closed),
    can: {
      writeNotes: bool(can.write_notes),
      manageAlerts: bool(can.manage_alerts),
      manageShifts: bool(can.manage_shifts),
      viewReports: bool(can.view_reports),
      manageDevices: bool(can.manage_devices),
      checkIn: bool(can.check_in),
    },
  };
}

export function toDailyFocus(v: unknown): DailyFocus {
  const j = obj(v);
  return {
    trainingFocus: arr(j.training_focus).map((f) => str(f)) as DailyFocus["trainingFocus"],
    setByName: str(j.set_by_name),
    setAt: str(j.set_at),
  };
}

function toDayStats(v: unknown): DayStats {
  const j = obj(v);
  return {
    checkIns: num(j.check_ins),
    membersCheckedIn: num(j.members_checked_in),
    coachCheckIns: num(j.coach_check_ins),
    notes: num(j.notes),
    membersWithoutNote: num(j.members_without_note),
    alertsReported: num(j.alerts_reported),
    alertsResolved: num(j.alerts_resolved),
    shifts: num(j.shifts),
  };
}

export function toManagerOverview(v: unknown): ManagerOverview {
  const j = obj(v);
  const can = obj(j.can);
  const closure = j.day_closure ? obj(j.day_closure) : null;
  return {
    operatingDay: str(j.operating_day),
    currentOperatingDay: str(j.current_operating_day),
    stats: toDayStats(j.stats),
    activeShifts: arr(j.active_shifts).map(toShift),
    shifts: arr(j.shifts).map(toShift),
    handovers: arr(j.handovers).map(toHandover),
    pendingHandovers: arr(j.pending_handovers).map(toHandover),
    followUps: arr(j.follow_ups).map(toFollowUp),
    stations: arr(j.stations).map(toStationListItem),
    dayClosure: closure ? { closedAt: str(closure.closed_at), closedByName: str(closure.closed_by_name), summary: obj(closure.summary) } : null,
    can: { manageShifts: bool(can.manage_shifts), manageDevices: bool(can.manage_devices), manageSettings: bool(can.manage_settings) },
    settings: toSettings(j.settings),
  };
}
