import type { DomainError } from "@9thround/shared-kernel";
import { translateErrorCode } from "../../lib/translate-error";
import { formatDate } from "../../lib/dates";

/** Check-in error text; a frozen member gets the day they are back. */
export function checkInErrorText(error: DomainError): string {
  if (error.code === "MEMBERSHIP_FROZEN" && /^\d{4}-\d{2}-\d{2}$/.test(error.message)) {
    return `Frozen — back on ${formatDate(error.message)}. End the freeze on the member page to check in.`;
  }
  return translateErrorCode(error.code);
}
