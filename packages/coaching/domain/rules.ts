import type { CheckInCard, TrainingFocus } from "./smart-coach";
import { ALERT_CATEGORIES, NOTE_MAX_LENGTH, TRAINING_FOCUS, ALERT_TEXT_MAX_LENGTH } from "./smart-coach";
import type { AlertCategory, AlertSource } from "./smart-coach";

/**
 * Station colour for a member card: RED = active training alert, ORANGE = follow-up required, GREEN = nothing open.
 * (GRAY is for resolved, historical alerts and is used on the profile, not on cards.)
 */
export type CardTone = "alert" | "follow_up" | "clear";

export function cardTone(card: Pick<CheckInCard, "activeAlerts" | "followUpOpen">): CardTone {
  if (card.activeAlerts.length > 0) return "alert";
  if (card.followUpOpen) return "follow_up";
  return "clear";
}

/**
 * Merges a check-in card into the station list: newest first, one entry per check-in id (a realtime event that
 * arrives twice, or after the initial load already contained it, replaces rather than duplicates). The list is capped.
 */
export function mergeCheckInCard(list: readonly CheckInCard[], card: CheckInCard, cap = 60): CheckInCard[] {
  const without = list.filter((c) => c.checkInId !== card.checkInId);
  return [card, ...without]
    .sort((a, b) => Date.parse(b.checkedInAt) - Date.parse(a.checkedInAt))
    .slice(0, cap);
}

export interface NoteInput {
  memberId: string;
  trainingFocus: readonly string[];
  notes: string;
  followUpRequired: boolean;
  clientRequestId: string;
  checkInId?: string | null;
}

export type NoteValidation =
  | { ok: true; value: { memberId: string; trainingFocus: TrainingFocus[]; notes: string | null; followUpRequired: boolean; clientRequestId: string; checkInId: string | null } }
  | { ok: false; code: "TRAINING_FOCUS_REQUIRED" | "INVALID_TRAINING_FOCUS" | "NOTE_TOO_LONG" | "MISSING_MEMBER" | "MISSING_REQUEST_ID" };

const FOCUS_SET: ReadonlySet<string> = new Set(TRAINING_FOCUS);

/** Same rules the database enforces (sc_add_note + the table's CHECK), checked first so the coach gets an instant answer. */
export function validateNote(input: NoteInput): NoteValidation {
  if (!input.memberId) return { ok: false, code: "MISSING_MEMBER" };
  if (!input.clientRequestId) return { ok: false, code: "MISSING_REQUEST_ID" };
  const focus = Array.from(new Set(input.trainingFocus));
  if (focus.length === 0) return { ok: false, code: "TRAINING_FOCUS_REQUIRED" };
  if (focus.some((f) => !FOCUS_SET.has(f))) return { ok: false, code: "INVALID_TRAINING_FOCUS" };
  const notes = input.notes.trim();
  if (notes.length > NOTE_MAX_LENGTH) return { ok: false, code: "NOTE_TOO_LONG" };
  return {
    ok: true,
    value: {
      memberId: input.memberId,
      trainingFocus: focus.sort() as TrainingFocus[],
      notes: notes.length ? notes : null,
      followUpRequired: input.followUpRequired,
      clientRequestId: input.clientRequestId,
      checkInId: input.checkInId ?? null,
    },
  };
}

export interface AlertInput {
  category: string;
  description: string;
  trainingPrecautions: string;
  source: AlertSource;
  reviewDate: string | null;
}

export type AlertValidation =
  | { ok: true; value: { category: AlertCategory; description: string; trainingPrecautions: string | null; source: AlertSource; reviewDate: string | null } }
  | { ok: false; code: "INVALID_ALERT_CATEGORY" | "ALERT_DESCRIPTION_REQUIRED" | "ALERT_TEXT_TOO_LONG" | "INVALID_REVIEW_DATE" };

const CATEGORY_SET: ReadonlySet<string> = new Set(ALERT_CATEGORIES);

export function validateAlert(input: AlertInput): AlertValidation {
  if (!CATEGORY_SET.has(input.category)) return { ok: false, code: "INVALID_ALERT_CATEGORY" };
  const description = input.description.trim();
  if (!description) return { ok: false, code: "ALERT_DESCRIPTION_REQUIRED" };
  const precautions = input.trainingPrecautions.trim();
  if (description.length > ALERT_TEXT_MAX_LENGTH || precautions.length > ALERT_TEXT_MAX_LENGTH) {
    return { ok: false, code: "ALERT_TEXT_TOO_LONG" };
  }
  if (input.reviewDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(input.reviewDate)) {
    return { ok: false, code: "INVALID_REVIEW_DATE" };
  }
  return {
    ok: true,
    value: {
      category: input.category as AlertCategory,
      description,
      trainingPrecautions: precautions.length ? precautions : null,
      source: input.source,
      reviewDate: input.reviewDate,
    },
  };
}

/** Turns a database error message ("NOT_AUTHORIZED: ...", "STATION_BUSY: ...") into its code. */
export function errorCodeFromMessage(message: string | null | undefined, fallback: string): string {
  const match = /^([A-Z][A-Z_]{2,})(?::|$)/.exec((message ?? "").trim());
  return match?.[1] ?? fallback;
}
