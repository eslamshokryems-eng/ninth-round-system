"use client";

import Link from "next/link";
import { CIRCUIT_HOURS, FIXED_CLASSES } from "../data/schedule";
import { whatsappHref } from "../lib/whatsapp-link";
import { useLanguage } from "../i18n/language-provider";

/**
 * The club's hours, told honestly in two parts.
 *
 * The circuit genuinely has no timetable - that is the format - so
 * inventing a weekly grid would misrepresent the product and send people
 * looking for a start time that does not exist. Coached classes DO run at
 * a set time, so they get real cards.
 *
 * One component serves both the homepage ("compact") and /classes
 * ("full"), so the two can never drift out of sync - which is how a
 * stale class time ends up published on one page but not the other.
 * All values come from src/data/schedule.ts.
 */
export function ScheduleCards({
  variant = "full",
  headingLevel = 3,
}: {
  variant?: "compact" | "full";
  /**
   * The card titles sit under an <h2> section heading on the homepage but
   * directly under the <h1> on /classes, where an <h3> would skip a level
   * and break the document outline for screen-reader users.
   */
  headingLevel?: 2 | 3;
}) {
  const Heading = (headingLevel === 2 ? "h2" : "h3") as "h2" | "h3";
  const { dict, locale } = useLanguage();
  const isFull = variant === "full";

  return (
    <div>
      <div className="grid gap-4 sm:grid-cols-2">
        {/* The circuit — open hours, no booking */}
        <div className="rounded-card border border-bone/15 bg-bone/[0.03] p-6">
          <Heading className="font-condensed text-lg font-bold uppercase text-bone">{dict.pages.classes.openHours}</Heading>
          <p dir="auto" className="mt-3 font-display text-2xl text-bone">
            {CIRCUIT_HOURS.display[locale]}
          </p>
          <p className="mt-1 font-condensed text-sm font-bold uppercase tracking-wide text-red">
            {CIRCUIT_HOURS.days[locale]}
          </p>
          <p className="mt-3 text-sm text-grey">{CIRCUIT_HOURS.note[locale]}</p>
        </div>

        {/* Coached classes — fixed times */}
        <div className="rounded-card border border-red/40 bg-red/5 p-6">
          <Heading className="font-condensed text-lg font-bold uppercase text-bone">{dict.schedule.classesLabel}</Heading>
          <ul className="mt-3 space-y-4">
            {FIXED_CLASSES.map((fixed) => (
              <li key={fixed.id}>
                <p className="font-condensed text-base font-bold uppercase text-bone">{fixed.name[locale]}</p>
                <p dir="auto" className="mt-1 font-display text-2xl text-bone">
                  {fixed.display[locale]}
                </p>
                <p className="mt-1 text-sm text-grey">{fixed.days[locale]}</p>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {isFull ? (
        <div className="mt-6 rounded-card border border-dashed border-bone/15 p-5">
          <p className="text-sm text-grey">{dict.pages.classes.confirmNote}</p>
          <a
            href={whatsappHref(locale, "general")}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex items-center justify-center rounded-pill border border-bone/30 px-5 py-2.5 font-condensed text-sm font-bold uppercase tracking-wide text-bone transition-colors hover:border-bone"
          >
            {dict.pages.classes.whatsappCta}
          </a>
        </div>
      ) : (
        <div className="mt-6 flex justify-center">
          <Link
            href="/classes"
            className="inline-flex items-center justify-center rounded-pill border border-bone/30 px-6 py-3 font-condensed text-sm font-bold uppercase tracking-wide text-bone transition-colors hover:border-bone"
          >
            {dict.schedule.seeAll}
          </Link>
        </div>
      )}
    </div>
  );
}
