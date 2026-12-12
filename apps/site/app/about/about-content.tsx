"use client";

import Image from "next/image";
import { Container } from "../../src/components/container";
import { FounderSection } from "../../src/components/founder-section";
import { PrimaryCta } from "../../src/components/cta-buttons";
import { useLanguage } from "../../src/i18n/language-provider";

/**
 * The body copy used to be two hardcoded `locale === "ar" ? ... : ...`
 * ternaries inline in this component - the only place on the site that
 * bypassed the dictionary, so Arabic and English edits had to be made in
 * two different conventions. The strings moved verbatim into
 * dictionary.ts (pages.about.paragraphs); nothing was reworded.
 *
 * The nine stations are deliberately NOT repeated here: the homepage and
 * /classes both carry that grid, and a third copy would be padding. This
 * page is the story and the founder.
 */
export function AboutContent() {
  const { dict } = useLanguage();

  return (
    <>
      <Container className="py-16">
        <h1 className="font-display text-4xl uppercase text-bone sm:text-5xl">{dict.pages.about.title}</h1>

        <div className="mt-8 grid gap-8 sm:grid-cols-2 sm:items-center">
          <div className="space-y-4">
            {dict.pages.about.paragraphs.map((paragraph) => (
              <p key={paragraph.slice(0, 24)} className="text-grey">
                {paragraph}
              </p>
            ))}
          </div>
          <div className="relative aspect-[4/3] overflow-hidden rounded-card">
            <Image
              src="/gym/gym-floor-angle.jpg"
              alt={dict.hero.imageAlt}
              fill
              sizes="(min-width: 640px) 50vw, 100vw"
              className="object-cover"
            />
          </div>
        </div>
      </Container>

      <FounderSection />

      <Container className="pb-16">
        <div className="flex justify-center">
          <PrimaryCta href="/trial" placement="section">{dict.trialCta.cta}</PrimaryCta>
        </div>
      </Container>
    </>
  );
}
