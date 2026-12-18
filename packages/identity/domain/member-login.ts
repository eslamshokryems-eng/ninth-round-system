/**
 * Member login identity for the Challenges pilot.
 *
 * A member has no email we can rely on and no Employee ID, so the login
 * identifier is their Egyptian mobile number. Behind it sits a synthetic,
 * non-deliverable email (the same pattern Add Employee uses for staff:
 * `<code>@staff.9thround.internal`), so the existing email+password
 * Supabase sign-in works unchanged and no new database function is needed.
 *
 * Accepted input forms (spaces, dashes and dots are ignored):
 *   01012345678, +201012345678, 00201012345678, 201012345678,
 *   and Arabic-Indic digits (٠١٠١٢٣٤٥٦٧٨).
 * Output is always the local 11-digit form `01XXXXXXXXX`.
 */
export const MEMBER_LOGIN_EMAIL_DOMAIN = "member.9thround.internal";

const ARABIC_INDIC_ZERO = 0x0660;
const EASTERN_ARABIC_INDIC_ZERO = 0x06f0;

function toAsciiDigits(value: string): string {
  return value.replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (char) => {
    const code = char.charCodeAt(0);
    const base = code >= EASTERN_ARABIC_INDIC_ZERO ? EASTERN_ARABIC_INDIC_ZERO : ARABIC_INDIC_ZERO;
    return String(code - base);
  });
}

/** Returns the normalised `01XXXXXXXXX` number, or null if the input is not an Egyptian mobile number. */
export function normalizeEgyptianMobile(input: string): string | null {
  let digits = toAsciiDigits(input.trim()).replace(/[\s\-.()]/g, "");
  if (digits.startsWith("+")) digits = digits.slice(1);
  if (digits.startsWith("0020")) digits = digits.slice(4);
  else if (digits.startsWith("20") && digits.length === 12) digits = digits.slice(2);
  if (/^1[0125]\d{8}$/.test(digits)) digits = `0${digits}`;
  return /^01[0125]\d{8}$/.test(digits) ? digits : null;
}

/** The synthetic login email behind a member's mobile number, or null if the number is not valid. */
export function memberLoginEmailFromPhone(input: string): string | null {
  const phone = normalizeEgyptianMobile(input);
  return phone ? `m${phone}@${MEMBER_LOGIN_EMAIL_DOMAIN}` : null;
}

/** True when an auth email is one of the synthetic member login emails. */
export function isMemberLoginEmail(email: string | null | undefined): boolean {
  return typeof email === "string" && email.endsWith(`@${MEMBER_LOGIN_EMAIL_DOMAIN}`);
}

/** Minimum length for a member password set by staff (same rule as Set Password for staff). */
export const MEMBER_PASSWORD_MIN_LENGTH = 6;
