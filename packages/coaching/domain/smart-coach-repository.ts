import type { Result } from "@9thround/shared-kernel";
import type {
  AlertCategory,
  AlertSource,
  CheckInCard,
  CoachCheckInResult,
  CoachShift,
  DailyFocus,
  Handover,
  ManagerOverview,
  MemberSearchHit,
  MemberTrainingProfile,
  ShiftHistoryEntry,
  ShiftOpenItems,
  StationCredentials,
  StationListItem,
  StationSnapshot,
  TrainingAlert,
  TrainingFocus,
  TrainingNote,
} from "./smart-coach";

export interface AddNotePayload {
  memberId: string;
  trainingFocus: TrainingFocus[];
  notes: string | null;
  followUpRequired: boolean;
  clientRequestId: string;
  checkInId: string | null;
}

export interface AlertPayload {
  category: AlertCategory;
  description: string;
  trainingPrecautions: string | null;
  source: AlertSource;
  reviewDate: string | null;
}

/** Every Smart Coach call goes through the sc_* database functions; nothing here reads or writes a table directly. */
export interface SmartCoachRepository {
  stationSnapshot(input: { branchId?: string | null; stationId?: string | null }): Promise<Result<StationSnapshot>>;
  checkInCard(checkInId: string): Promise<Result<CheckInCard>>;
  memberProfile(memberId: string): Promise<Result<MemberTrainingProfile>>;
  memberNotes(memberId: string, before: string): Promise<Result<{ notes: TrainingNote[]; hasMore: boolean }>>;
  searchMembers(term: string): Promise<Result<MemberSearchHit[]>>;
  checkIn(memberId: string): Promise<Result<CoachCheckInResult>>;

  addNote(payload: AddNotePayload): Promise<Result<{ note: TrainingNote; duplicate: boolean }>>;
  correctNote(noteId: string, payload: Omit<AddNotePayload, "memberId" | "clientRequestId" | "checkInId"> & { reason: string | null }): Promise<Result<TrainingNote>>;
  clearFollowUp(noteId: string): Promise<Result<TrainingNote>>;

  reportAlert(memberId: string, payload: AlertPayload): Promise<Result<TrainingAlert>>;
  updateAlert(alertId: string, payload: AlertPayload): Promise<Result<TrainingAlert>>;
  resolveAlert(alertId: string, resolutionNote: string | null): Promise<Result<TrainingAlert>>;

  listStations(): Promise<Result<StationListItem[]>>;
  registerStation(deviceName: string): Promise<Result<StationCredentials>>;
  resetStationToken(stationId: string): Promise<Result<StationCredentials>>;
  setStationStatus(stationId: string, status: "active" | "disabled"): Promise<Result<void>>;
  stationHeartbeat(stationId: string, token: string): Promise<Result<{ ok: boolean; reason: string | null; deviceName: string | null }>>;

  startShift(input: { stationId: string | null; stationToken: string | null; receiveHandoverId: string | null }): Promise<Result<CoachShift>>;
  shiftSummary(shiftId: string): Promise<Result<{ shift: CoachShift; openItems: ShiftOpenItems }>>;
  endShift(shiftId: string, handoverSummary: string | null): Promise<Result<{ shift: CoachShift; handover: Handover }>>;
  forceEndShift(shiftId: string, reason: string): Promise<Result<{ shift: CoachShift; handover: Handover }>>;
  closeHandover(handoverId: string, note: string | null): Promise<Result<Handover>>;
  /** One tap "received" for a coach already on shift. */
  receiveHandover(handoverId: string): Promise<Result<Handover>>;
  /** Today's workout for the branch. An empty list clears it (returns null). */
  setDailyFocus(focus: TrainingFocus[]): Promise<Result<DailyFocus | null>>;

  managerOverview(day: string | null): Promise<Result<ManagerOverview>>;
  shiftHistory(from: string | null, to: string | null): Promise<Result<ShiftHistoryEntry[]>>;
  closeDay(day: string | null, note: string | null): Promise<Result<{ operatingDay: string }>>;
  saveSettings(input: { branchId: string; timezone: string; operatingDayStartsAt: string; inactivityLockMinutes: number }): Promise<Result<void>>;
}
