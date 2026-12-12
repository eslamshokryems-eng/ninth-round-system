"use client";

import Image from "next/image";
import type { Coach } from "../data/coaches";
import type { Locale } from "../i18n/dictionary";

/**
 * A coach's portrait, or a branded initials monogram when there is no
 * photo yet.
 *
 * Replaces the bare empty circles the homepage and /coaches used to
 * render. An empty circle reads as a broken image; a monogram reads as
 * a deliberate design choice, so the page looks finished while photos
 * are still outstanding (see IMAGES.md). The moment a coach gets a
 * `photoUrl` in src/data/coaches.ts this component starts showing it —
 * no page edits needed.
 */

/**
 * Strips the honorific ("Coach" / "الكابتن") so the monogram uses the
 * person's own initials rather than two C's for everybody, then takes
 * the first letter of up to two remaining words.
 */
function initialsOf(fullName: string): string {
  const withoutTitle = fullName
    .replace(/^\s*(coach|captain)\s+/i, "")
    .replace(/^\s*(الكابتن|الكاب|كابتن)\s+/, "")
    .trim();

  const letters = withoutTitle
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => Array.from(word)[0] ?? "");

  return letters.join("");
}

export function CoachAvatar({
  coach,
  locale,
  size = "md",
}: {
  coach: Coach;
  locale: Locale;
  /** md = homepage preview (80px), lg = /coaches page (96px). */
  size?: "md" | "lg";
}) {
  const box = size === "lg" ? "h-24 w-24" : "h-20 w-20";
  const type = size === "lg" ? "text-2xl" : "text-xl";
  const name = coach.name[locale];

  if (coach.photoUrl) {
    return (
      <div className={`relative ${box} mx-auto overflow-hidden rounded-full border border-bone/20`}>
        <Image src={coach.photoUrl} alt={name} fill sizes="96px" className="object-cover" />
      </div>
    );
  }

  return (
    <div
      className={`${box} mx-auto flex items-center justify-center rounded-full border border-red/30 bg-gradient-to-b from-bone/10 to-transparent`}
      // The name is always rendered next to this, so the monogram is
      // decorative — announcing it would just repeat the name as letters.
      aria-hidden="true"
    >
      <span dir="auto" className={`font-display ${type} uppercase tracking-wide text-red`}>
        {initialsOf(name)}
      </span>
    </div>
  );
}
