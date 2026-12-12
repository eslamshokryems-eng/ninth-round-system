/**
 * Real contact details for 9th Round — Kenpo & Fitness.
 *
 * Numbers confirmed by the club on 2026-12-11. This file is the ONLY place
 * a phone number is written down; every link, button and label on the site
 * derives from it, so a number can never drift between two surfaces.
 *
 * One number carries WhatsApp. The investigation that led here found the
 * live site displaying 0122 999 2919 while its own wa.me short link
 * actually opened 201222266463 — two different numbers on the same button.
 * `whatsappNumber` below is now the single answer, and nothing else may be
 * used for a WhatsApp link.
 */

export interface ContactPhone {
  /** E.164 digits, no "+", for tel: and wa.me. */
  digits: string;
  /** How it is shown to a visitor. */
  display: string;
  /** Primary = the number WhatsApp opens and the one shown first. */
  isPrimary: boolean;
  /** Only the primary number is reachable on WhatsApp. */
  hasWhatsApp: boolean;
}

/**
 * The primary line, declared on its own so the WhatsApp number is a
 * non-optional value rather than PHONES[0], which TypeScript widens to
 * `ContactPhone | undefined` under noUncheckedIndexedAccess.
 */
const PRIMARY: ContactPhone = {
  digits: "201222266463",
  display: "0122 226 6463",
  isPrimary: true,
  hasWhatsApp: true,
};

/** All four club numbers, in the club's own order of preference. */
export const PHONES: readonly ContactPhone[] = [
  PRIMARY,
  { digits: "201279999530", display: "0127 999 9530", isPrimary: false, hasWhatsApp: false },
  { digits: "201229992919", display: "0122 999 2919", isPrimary: false, hasWhatsApp: false },
  { digits: "201221100707", display: "0122 110 0707", isPrimary: false, hasWhatsApp: false },
] as const;

/** `tel:` href for any club number. */
export function telHref(phone: ContactPhone): string {
  return `tel:+${phone.digits}`;
}

export const CONTACT = {
  /**
   * The ONLY number any WhatsApp link may open. Digits only, as wa.me
   * requires. The old `whatsappHref` short link (wa.me/message/…) was
   * removed: it resolved to this same number but hid which one it was, so
   * a reader could not tell the display and the link had diverged.
   */
  whatsappNumber: PRIMARY.digits,
  whatsappDisplay: PRIMARY.display,

  /** Primary call number — same line as WhatsApp. */
  callHref: telHref(PRIMARY),
  phoneDisplay: PRIMARY.display,

  /** Every number, for the places that list them all. */
  phones: PHONES,

  addressLine: "Inside Nordic Club, Highland Park, Fifth Settlement, New Cairo",
  mapHref: "https://maps.app.goo.gl/pJMLb8wjUrUga1KU9?g_st=ic",
  instagramHandle: "@9th.round",
  instagramHref: "https://instagram.com/9th.round",
  facebookHref: "https://www.facebook.com/share/1dqUBYg4FQ/?mibextid=wwXIfr",
} as const;
