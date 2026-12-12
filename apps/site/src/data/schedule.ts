/**
 * When 9th Round actually runs.
 *
 * Two different things, deliberately modelled separately, because the
 * club works two different ways:
 *
 *   1. The 9-round circuit has NO timetable. That is the format, not an
 *      omission — you walk in any time the floor is open and start at
 *      whichever station is free.
 *   2. A small number of COACHED classes do run at fixed times.
 *
 * Content provenance: both entries below carry the times already
 * confirmed and published in `src/i18n/dictionary.ts` (pages.classes),
 * which is what the live site shows today. Nothing here is invented.
 *
 * `display` strings are the club's own wording, kept verbatim per locale
 * rather than machine-formatted, so the Egyptian Arabic voice survives.
 * `opensAt`/`closesAt`/`time` are the 24-hour machine-readable values,
 * used for structured data and ordering — keep the two in step when
 * editing, and treat a stale time here as a lead's wasted trip.
 */

type Localized = { en: string; ar: string };

export interface CircuitHours {
  days: Localized;
  /** 24-hour "HH:MM". */
  opensAt: string;
  closesAt: string;
  display: Localized;
  note: Localized;
}

export interface FixedClass {
  id: string;
  name: Localized;
  days: Localized;
  /** 24-hour "HH:MM". */
  time: string;
  display: Localized;
}

/** The circuit floor: open hours, no fixed start times. */
export const CIRCUIT_HOURS: CircuitHours = {
  days: { en: "Daily", ar: "كل يوم" },
  opensAt: "12:00",
  closesAt: "23:00",
  display: { en: "12:00 PM – 11:00 PM", ar: "من 12 الضهر لـ 11 بالليل" },
  note: {
    en: "No fixed times — walk in whenever suits you.",
    ar: "مفيش مواعيد ثابتة — تعالى في أي وقت يناسبك.",
  },
};

/** Coached classes that DO run at a set time. */
export const FIXED_CLASSES: FixedClass[] = [
  {
    id: "mma-kickboxing",
    name: { en: "MMA / Kickboxing", ar: "MMA / كيك بوكسينج" },
    days: { en: "Sunday & Tuesday", ar: "الأحد والثلاثاء" },
    time: "21:00",
    display: { en: "9:00 PM", ar: "9 مساءً" },
  },
];
