"use client";

import { STATIONS } from "../data/stations";
import { useLanguage } from "../i18n/language-provider";

/**
 * The nine stations, in the club's own order.
 *
 * Names only. An earlier version printed a one-line description under
 * each station and a row of "programming phase" chips; both came from
 * the same unverified source as the station list that 9th Round has
 * since corrected, so they were removed rather than reworded. Nothing
 * here describes what happens at a station, because nobody has supplied
 * verified exercise content.
 *
 * The round number stays dir="ltr" even in Arabic: digits are written
 * left-to-right in both locales, and letting them flip inside an RTL
 * container is a classic bidi bug.
 */
export function StationsGrid() {
  const { locale } = useLanguage();

  return (
    <ol className="mt-10 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {STATIONS.map((station) => (
        <li
          key={station.round}
          className="flex items-center gap-4 rounded-card border border-bone/10 bg-bone/[0.03] p-5 transition-colors hover:border-bone/25"
        >
          <span dir="ltr" className="font-display text-3xl leading-none text-red">
            {String(station.round).padStart(2, "0")}
          </span>
          <h3 className="min-w-0 font-condensed text-base font-bold uppercase text-bone">
            {station.label[locale]}
          </h3>
        </li>
      ))}
    </ol>
  );
}
