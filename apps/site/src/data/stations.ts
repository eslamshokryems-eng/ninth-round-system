/**
 * The nine stations of the 9th Round circuit.
 *
 * Content provenance: the station names below are the OFFICIAL list and
 * order supplied directly by 9th Round (2026-12-10). They replace an
 * earlier list that had been ported from the
 * `claude/public-website-9throundegypt` branch and turned out to be
 * wrong in both naming and order.
 *
 * Labels only, deliberately. The previous version carried a one-line
 * "detail" per station describing the exercises; those descriptions were
 * part of the incorrect data and were removed rather than rewritten,
 * because nobody has supplied verified exercise content and a gym's
 * training content is not something to guess at.
 *
 * If per-station descriptions are wanted later, add a `detail` field
 * here and StationsGrid will need one line to render it - but only once
 * the club has supplied the text.
 *
 * This describes the FORMAT, not a timetable: opening hours and fixed
 * class times live in `./schedule.ts`.
 */

export interface Station {
  /** 1-9, in the club's own running order. */
  round: number;
  label: { en: string; ar: string };
}

export const STATIONS: Station[] = [
  { round: 1, label: { en: "Warm-up", ar: "إحماء" } },
  { round: 2, label: { en: "Strength", ar: "قوة" } },
  { round: 3, label: { en: "Coordination", ar: "كوردينيشن" } },
  { round: 4, label: { en: "Heavy Bag Boxing", ar: "بوكس شكارة تقيلة" } },
  { round: 5, label: { en: "Bear Bag — Boxing / Kickboxing", ar: "بير باج — بوكس / كيك بوكسينج" } },
  { round: 6, label: { en: "Kickboxing", ar: "كيك بوكسينج" } },
  { round: 7, label: { en: "MMA", ar: "MMA" } },
  { round: 8, label: { en: "Speed Ball", ar: "سبيد بول" } },
  { round: 9, label: { en: "Core", ar: "بطن" } },
];
