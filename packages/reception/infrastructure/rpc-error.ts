import { domainError } from "@9thround/shared-kernel";
import type { DomainError } from "@9thround/shared-kernel";

/**
 * Database functions raise "CODE: human text". Keep the code (the app translates it) and the text (some screens show
 * details such as a date from it). Falls back to `fallback` for any other error.
 */
export function rpcError(message: string | null | undefined, fallback: string): DomainError {
  const text = (message ?? "").trim();
  const match = /^([A-Z][A-Z_]{2,})(?::\s*([\s\S]*))?$/.exec(text);
  if (match?.[1]) return domainError(match[1], match[2]?.trim() || match[1]);
  return domainError(fallback, text || fallback);
}
