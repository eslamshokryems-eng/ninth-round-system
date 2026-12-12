"use client";

import { Container } from "../../src/components/container";
import { ScheduleCards } from "../../src/components/schedule-cards";
import { StationsGrid } from "../../src/components/stations-grid";
import { PrimaryCta } from "../../src/components/cta-buttons";
import { useLanguage } from "../../src/i18n/language-provider";

/**
 * Hours and classes.
 *
 * Previously two bare boxes holding a line of text each. Now it answers
 * the three things a visitor actually arrives asking: when can I come,
 * what runs at a fixed time, and what happens when I get there - the
 * last of which is why the stations are repeated here rather than left
 * on the homepage only.
 */
export function ClassesContent() {
  const { dict } = useLanguage();

  return (
    <Container className="py-16">
      <h1 className="font-display text-4xl uppercase text-bone sm:text-5xl">{dict.pages.classes.title}</h1>
      <p className="mt-4 max-w-2xl text-grey">{dict.schedule.sub}</p>

      <div className="mt-10">
        <ScheduleCards variant="full" headingLevel={2} />
      </div>

      <section className="mt-16 border-t border-bone/10 pt-12">
        <p className="font-condensed text-sm font-bold uppercase tracking-[0.3em] text-red">
          {dict.howItWorks.eyebrow}
        </p>
        <h2 className="mt-3 font-display text-3xl uppercase text-bone sm:text-4xl">{dict.howItWorks.heading}</h2>
        <StationsGrid />
      </section>

      <div className="mt-12 flex justify-center">
        <PrimaryCta href="/trial" placement="section">{dict.trialCta.cta}</PrimaryCta>
      </div>
    </Container>
  );
}
