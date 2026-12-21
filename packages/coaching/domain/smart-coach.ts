/**
 * Smart Coach domain types. Everything here is training data only: no phone, national ID, address, price or payment
 * field exists on any of these types, and the database functions that feed them never return one
 * (supabase/migrations/20261221000003_smart_coach_core.sql).
 */

export const TRAINING_FOCUS = [
  "basic_techniques",
  "boxing_combos",
  "power_strength",
  "speed_coordination",
  "footwork",
  "core_training",
  "endurance",
  "mobility",
  "other",
] as const;
export type TrainingFocus = (typeof TRAINING_FOCUS)[number];

export const TRAINING_FOCUS_LABEL: Record<TrainingFocus, string> = {
  basic_techniques: "Basic Techniques",
  boxing_combos: "Boxing Combos",
  power_strength: "Power & Strength",
  speed_coordination: "Speed & Coordination",
  footwork: "Footwork",
  core_training: "Core Training",
  endurance: "Endurance",
  mobility: "Mobility",
  other: "Other",
};

export const ALERT_CATEGORIES = ["knee", "back", "shoulder", "neck", "ankle", "hip", "wrist", "elbow", "other"] as const;
export type AlertCategory = (typeof ALERT_CATEGORIES)[number];

export const ALERT_CATEGORY_LABEL: Record<AlertCategory, string> = {
  knee: "Knee",
  back: "Back",
  shoulder: "Shoulder",
  neck: "Neck",
  ankle: "Ankle",
  hip: "Hip",
  wrist: "Wrist",
  elbow: "Elbow",
  other: "Other",
};

/** member_reported = what the member told a coach; clinician_diagnosed = a diagnosis the member says a clinician made. Neither is a diagnosis by the coach. */
export type AlertSource = "member_reported" | "clinician_diagnosed";
export const ALERT_SOURCE_LABEL: Record<AlertSource, string> = {
  member_reported: "Member-reported",
  clinician_diagnosed: "Clinician-diagnosed (per member)",
};

export const NOTE_MAX_LENGTH = 500;
export const ALERT_TEXT_MAX_LENGTH = 500;
export const HANDOVER_MAX_LENGTH = 1000;

export type CheckInSource = "reception" | "coach";

export interface VisitStats {
  firstVisitAt: string | null;
  lastVisitAt: string | null;
  totalVisits: number;
  visitsWithNotes: number;
  latestFocus: TrainingFocus[];
  latestNoteAt: string | null;
}

export interface AlertSummary {
  category: AlertCategory;
  description: string;
  source: AlertSource;
}

export interface CheckInCard {
  checkInId: string;
  memberId: string;
  memberName: string;
  memberCode: string;
  profileImageUrl: string | null;
  checkedInAt: string;
  source: CheckInSource;
  operatorName: string | null;
  /** First membership start date (or registration date): "member since". */
  memberSince: string | null;
  activeAlerts: AlertSummary[];
  followUpOpen: boolean;
  hasNoteToday: boolean;
  visits: VisitStats;
}

export interface TrainingAlert {
  id: string;
  memberId: string;
  category: AlertCategory;
  description: string;
  trainingPrecautions: string | null;
  source: AlertSource;
  status: "active" | "resolved";
  reviewDate: string | null;
  reportedByName: string;
  reportedAt: string;
  updatedAt: string;
  resolvedByName: string | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
}

export interface TrainingNote {
  id: string;
  memberId: string;
  coachId: string | null;
  coachName: string;
  checkInId: string | null;
  operatingDay: string;
  trainingFocus: TrainingFocus[];
  notes: string | null;
  followUpRequired: boolean;
  followUpOpen: boolean;
  createdAt: string;
  correctedAt: string | null;
  correctionCount: number;
  relatedAlertCategories: AlertCategory[];
}

export interface MemberTrainingProfile {
  member: {
    id: string;
    fullName: string;
    memberCode: string;
    profileImageUrl: string | null;
    registeredAt: string;
    branchId: string;
  };
  membership: {
    firstStartDate: string | null;
    status: "active" | "expired" | "none";
    currentStartDate: string | null;
    currentEndDate: string | null;
    programType: string | null;
  };
  visits: VisitStats;
  todayCheckIn: { id: string; checkedInAt: string; source: CheckInSource } | null;
  alerts: TrainingAlert[];
  notes: TrainingNote[];
  notesHasMore: boolean;
  operatingDay: string;
  can: { writeNotes: boolean; manageNotes: boolean; manageAlerts: boolean; checkIn: boolean };
}

export interface MemberSearchHit {
  memberId: string;
  fullName: string;
  memberCode: string;
  profileImageUrl: string | null;
  membershipActive: boolean;
  activeAlertCount: number;
  lastVisitAt: string | null;
}

export interface CoachShift {
  id: string;
  branchId: string;
  stationId: string | null;
  stationName: string | null;
  coachId: string | null;
  coachName: string;
  operatingDay: string;
  startedAt: string;
  endedAt: string | null;
  status: "active" | "ended" | "force_ended";
  handoverSummary: string | null;
  endedByName: string | null;
  endReason: string | null;
}

export interface FollowUpItem {
  kind: "note" | "alert_review";
  id: string;
  memberId: string;
  memberName: string;
  memberCode: string;
  text: string;
  by: string;
  since: string;
}

export interface ShiftOpenItems {
  checkInsDuringShift: number;
  notesWritten: number;
  membersWithoutNote: { memberId: string; memberName: string; memberCode: string }[];
  openFollowUps: FollowUpItem[];
}

export interface Handover {
  id: string;
  stationId: string | null;
  stationName: string | null;
  outgoingShiftId: string;
  outgoingCoachName: string;
  incomingCoachName: string | null;
  handoverNotes: string | null;
  openItems: ShiftOpenItems | null;
  handedOverAt: string;
  receivedAt: string | null;
  status: "pending" | "received" | "closed_by_manager";
  closedByName: string | null;
  closeNote: string | null;
}

export interface SmartCoachSettings {
  timezone: string;
  operatingDayStartsAt: string;
  inactivityLockMinutes: number;
}

export interface StationInfo {
  id: string;
  deviceName: string;
  deviceCode: string;
  status: "active" | "disabled";
  activeShift: CoachShift | null;
  pendingHandover: Handover | null;
}

export interface SmartCoachCapabilities {
  writeNotes: boolean;
  manageAlerts: boolean;
  manageShifts: boolean;
  viewReports: boolean;
  manageDevices: boolean;
  checkIn: boolean;
}

export interface StationSnapshot {
  serverTime: string;
  operatingDay: string;
  branch: { id: string; name: string } | null;
  settings: SmartCoachSettings;
  checkedInToday: number;
  recentCheckIns: CheckInCard[];
  activeAlertsToday: { memberId: string; memberName: string; memberCode: string; alert: TrainingAlert }[];
  activeAlertsTotal: number;
  followUps: FollowUpItem[];
  myShift: CoachShift | null;
  station: StationInfo | null;
  lastHandover: Handover | null;
  /** Pending handovers in the branch this coach can receive (never their own), newest first. */
  pendingHandovers: Handover[];
  /** The handover this coach must confirm when starting a shift here (station, or station-less), if any. */
  startHandover: Handover | null;
  /** Today's workout: the focus set once for the operating day, used to pre-fill quick notes. */
  dailyFocus: DailyFocus | null;
  dayClosed: boolean;
  can: SmartCoachCapabilities;
}

export interface DailyFocus {
  trainingFocus: TrainingFocus[];
  setByName: string;
  setAt: string;
}

export interface StationListItem extends StationInfo {
  lastSeenAt: string | null;
  lastSeenByName: string | null;
  createdAt: string;
}

export interface StationCredentials {
  stationId: string;
  deviceCode: string;
  deviceName: string;
  token: string;
}

export interface DayStats {
  checkIns: number;
  membersCheckedIn: number;
  coachCheckIns: number;
  notes: number;
  membersWithoutNote: number;
  alertsReported: number;
  alertsResolved: number;
  shifts: number;
}

export interface ManagerOverview {
  operatingDay: string;
  currentOperatingDay: string;
  stats: DayStats;
  activeShifts: CoachShift[];
  shifts: CoachShift[];
  handovers: Handover[];
  pendingHandovers: Handover[];
  followUps: FollowUpItem[];
  stations: StationListItem[];
  dayClosure: { closedAt: string; closedByName: string; summary: Record<string, unknown> } | null;
  can: { manageShifts: boolean; manageDevices: boolean; manageSettings: boolean };
  settings: SmartCoachSettings;
}

export interface ShiftHistoryEntry {
  shift: CoachShift;
  handover: Handover | null;
}

export interface CoachCheckInResult {
  checkInId: string;
  checkedInAt: string;
  alreadyCheckedIn: boolean;
  source: CheckInSource;
}
