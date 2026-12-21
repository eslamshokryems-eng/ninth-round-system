import { describe, expect, it, vi } from "vitest";
import { ok } from "@9thround/shared-kernel";
import { AddTrainingNoteUseCase } from "./training-notes";
import { ReportTrainingAlertUseCase } from "./training-alerts";
import { SearchTrainingMembersUseCase } from "./search-members";
import type { SmartCoachRepository } from "../domain/smart-coach-repository";

function repo(overrides: Partial<SmartCoachRepository>): SmartCoachRepository {
  return overrides as SmartCoachRepository;
}

describe("AddTrainingNoteUseCase", () => {
  it("does not call the database when the focus is missing", async () => {
    const addNote = vi.fn();
    const r = await new AddTrainingNoteUseCase(repo({ addNote })).execute({ memberId: "m", trainingFocus: [], notes: "", followUpRequired: false, clientRequestId: "r" });
    expect(r.isErr && r.error.code).toBe("TRAINING_FOCUS_REQUIRED");
    expect(addNote).not.toHaveBeenCalled();
  });
  it("sends the validated, de-duplicated payload with its request id", async () => {
    const addNote = vi.fn().mockResolvedValue(ok({ note: {}, duplicate: false }));
    await new AddTrainingNoteUseCase(repo({ addNote })).execute({ memberId: "m", trainingFocus: ["footwork", "footwork"], notes: " ok ", followUpRequired: true, clientRequestId: "req-1" });
    expect(addNote).toHaveBeenCalledWith({ memberId: "m", trainingFocus: ["footwork"], notes: "ok", followUpRequired: true, clientRequestId: "req-1", checkInId: null });
  });
});

describe("ReportTrainingAlertUseCase", () => {
  it("rejects an empty description before any write", async () => {
    const reportAlert = vi.fn();
    const r = await new ReportTrainingAlertUseCase(repo({ reportAlert })).execute({ memberId: "m", category: "back", description: "", trainingPrecautions: "", source: "member_reported", reviewDate: null });
    expect(r.isErr && r.error.code).toBe("ALERT_DESCRIPTION_REQUIRED");
    expect(reportAlert).not.toHaveBeenCalled();
  });
});

describe("SearchTrainingMembersUseCase", () => {
  it("does not query for one character", async () => {
    const searchMembers = vi.fn();
    const r = await new SearchTrainingMembersUseCase(repo({ searchMembers })).execute(" a ");
    expect(r.isOk && r.value).toEqual([]);
    expect(searchMembers).not.toHaveBeenCalled();
  });
});
