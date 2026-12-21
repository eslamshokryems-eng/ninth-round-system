import { domainError, err } from "@9thround/shared-kernel";
import type { Result, UseCase } from "@9thround/shared-kernel";
import type { SmartCoachRepository } from "../domain/smart-coach-repository";
import type { TrainingAlert } from "../domain/smart-coach";
import { validateAlert, type AlertInput } from "../domain/rules";

const MESSAGES: Record<string, string> = {
  INVALID_ALERT_CATEGORY: "Choose the body area.",
  ALERT_DESCRIPTION_REQUIRED: "Describe what the member reported.",
  ALERT_TEXT_TOO_LONG: "Keep each field under 500 characters.",
  INVALID_REVIEW_DATE: "Enter a valid review date.",
};

export class ReportTrainingAlertUseCase implements UseCase<AlertInput & { memberId: string }, TrainingAlert> {
  constructor(private readonly repo: SmartCoachRepository) {}

  async execute(input: AlertInput & { memberId: string }): Promise<Result<TrainingAlert>> {
    const v = validateAlert(input);
    if (!v.ok) return err(domainError(v.code, MESSAGES[v.code] ?? v.code));
    return this.repo.reportAlert(input.memberId, v.value);
  }
}

export class UpdateTrainingAlertUseCase implements UseCase<AlertInput & { alertId: string }, TrainingAlert> {
  constructor(private readonly repo: SmartCoachRepository) {}

  async execute(input: AlertInput & { alertId: string }): Promise<Result<TrainingAlert>> {
    const v = validateAlert(input);
    if (!v.ok) return err(domainError(v.code, MESSAGES[v.code] ?? v.code));
    return this.repo.updateAlert(input.alertId, v.value);
  }
}
