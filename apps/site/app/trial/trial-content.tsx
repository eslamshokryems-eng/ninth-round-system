"use client";

import { Container } from "../../src/components/container";
import { TrialForm } from "../../src/components/trial-form";
import { CIRCUIT_HOURS } from "../../src/data/schedule";
import { useLanguage } from "../../src/i18n/language-provider";

/**
 * The trial page was a heading and a bare form. A first-time visitor
 * filling in their phone number is the most nervous person on the site,
 * so the reassurance that already exists elsewhere (the three "why"
 * pillars) is repeated beside the form rather than left on the homepage
 * where they may never have scrolled. Nothing here is new copy - it is
 * the same dictionary entries the homepage uses.
 */
export function TrialContent() {
  const { dict, locale } = useLanguage();

  return (
    <Container className="py-16">
      <div className="mx-auto max-w-2xl text-center">
        <h1 className="font-display text-4xl uppercase text-bone sm:text-5xl">{dict.trialCta.heading}</h1>
        <p className="mt-4 text-grey">{dict.trialCta.body}</p>
      </div>

      <div className="mx-auto mt-12 grid max-w-5xl gap-10 lg:grid-cols-[1fr_1.1fr] lg:items-start">
        <aside className="space-y-4">
          {dict.why.pillars.map((pillar) => (
            <div key={pillar.title} className="rounded-card border border-bone/15 bg-bone/[0.03] p-5">
              <h2 className="font-condensed text-base font-bold uppercase text-bone">{pillar.title}</h2>
              <p className="mt-1.5 text-sm text-grey">{pillar.body}</p>
            </div>
          ))}

          <div className="rounded-card border border-red/40 bg-red/5 p-5">
            <h2 className="font-condensed text-base font-bold uppercase text-bone">
              {dict.pages.classes.openHours}
            </h2>
            <p dir="auto" className="mt-1.5 font-display text-xl text-bone">
              {CIRCUIT_HOURS.display[locale]}
            </p>
            <p className="mt-1 text-sm text-grey">{CIRCUIT_HOURS.note[locale]}</p>
          </div>
        </aside>

        {/* TrialForm supplies its own card (border + padding); wrapping it
            in a second one produced visibly nested boxes. */}
        <TrialForm />
      </div>
    </Container>
  );
}
