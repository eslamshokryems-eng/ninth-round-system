import { domainError, err } from "@9thround/shared-kernel";
import type { Result, UseCase } from "@9thround/shared-kernel";
import type { SmartCoachRepository } from "../domain/smart-coach-repository";
import type { TrainingNote } from "../domain/smart-coach";
import { validateNote, type NoteInput } from "../domain/rules";

const MESSAGES: Record<string, string> = {
  MISSING_MEMBER: "Choose a member first.",
  MISSING_REQUEST_ID: "Could not prepare the note. Try again.",
  TRAINING_FOCUS_REQUIRED: "Pick at least one training focus.",
  INVALID_TRAINING_FOCUS: "Pick the training focus from the list.",
  NOTE_TOO_LONG: "Keep the note under 500 characters.",
};

/** Post-session note. The client request id makes a retry after a dropped connection return the same note. */
export class AddTrainingNoteUseCase implements UseCase<NoteInput, { note: TrainingNote; duplicate: boolean }> {
  constructor(private readonly repo: SmartCoachRepository) {}

  async execute(input: NoteInput): Promise<Result<{ note: TrainingNote; duplicate: boolean }>> {
    const v = validateNote(input);
    if (!v.ok) return err(domainError(v.code, MESSAGES[v.code] ?? v.code));
    return this.repo.addNote(v.value);
  }
}

export interface CorrectNoteInput {
  noteId: string;
  memberId: string;
  trainingFocus: readonly string[];
  notes: string;
  followUpRequired: boolean;
  reason: string;
}

/** Corrections keep the original in the audit log (before/after); the author has 24 hours, a Head Coach any time. */
export class CorrectTrainingNoteUseCase implements UseCase<CorrectNoteInput, TrainingNote> {
  constructor(private readonly repo: SmartCoachRepository) {}

  async execute(input: CorrectNoteInput): Promise<Result<TrainingNote>> {
    const v = validateNote({ ...input, clientRequestId: "correction" });
    if (!v.ok) return err(domainError(v.code, MESSAGES[v.code] ?? v.code));
    return this.repo.correctNote(input.noteId, {
      trainingFocus: v.value.trainingFocus,
      notes: v.value.notes,
      followUpRequired: v.value.followUpRequired,
      reason: input.reason.trim() || null,
    });
  }
}
