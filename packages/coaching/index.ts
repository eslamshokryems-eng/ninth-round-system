import type { TypedSupabaseClient } from "@9thround/supabase-client";
import { SupabaseSmartCoachRepository } from "./infrastructure/supabase-smart-coach-repository";
import { AddTrainingNoteUseCase, CorrectTrainingNoteUseCase } from "./application/training-notes";
import { ReportTrainingAlertUseCase, UpdateTrainingAlertUseCase } from "./application/training-alerts";
import { SearchTrainingMembersUseCase } from "./application/search-members";

export * from "./domain/smart-coach";
export * from "./domain/rules";
export * from "./domain/voice-note";
export type { SmartCoachRepository, AddNotePayload, AlertPayload } from "./domain/smart-coach-repository";
export { AddTrainingNoteUseCase, CorrectTrainingNoteUseCase, type CorrectNoteInput } from "./application/training-notes";
export { ReportTrainingAlertUseCase, UpdateTrainingAlertUseCase } from "./application/training-alerts";
export { SearchTrainingMembersUseCase } from "./application/search-members";

/**
 * Smart Coach (coaching context) composition root — same shape as createHrModule / createReceptionModule.
 * Validation-bearing actions are use cases; plain reads and state changes go straight to the repository, whose
 * database functions do the authorization (see supabase/migrations/20261221000003/4).
 */
export function createCoachingModule(client: TypedSupabaseClient) {
  const repo = new SupabaseSmartCoachRepository(client);
  return {
    repo,
    addNote: new AddTrainingNoteUseCase(repo),
    correctNote: new CorrectTrainingNoteUseCase(repo),
    reportAlert: new ReportTrainingAlertUseCase(repo),
    updateAlert: new UpdateTrainingAlertUseCase(repo),
    searchMembers: new SearchTrainingMembersUseCase(repo),
  };
}
