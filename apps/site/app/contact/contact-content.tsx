"use client";

import { usePathname } from "next/navigation";
import { Container } from "../../src/components/container";
import { ExternalCta, PrimaryCta } from "../../src/components/cta-buttons";
import { CONTACT } from "../../src/data/contact";
import { PhoneList } from "../../src/components/phone-list";
import { whatsappHref } from "../../src/lib/whatsapp-link";
import { CIRCUIT_HOURS, FIXED_CLASSES } from "../../src/data/schedule";
import { useLanguage } from "../../src/i18n/language-provider";
import { trackSocialClick } from "../../src/lib/analytics";

export function ContactContent() {
  const { dict, locale } = useLanguage();
  const pathname = usePathname();

  return (
    <Container className="py-16">
      <h1 className="font-display text-4xl uppercase text-bone sm:text-5xl">{dict.pages.contact.title}</h1>

      <div className="mt-8 flex flex-col gap-3 sm:flex-row">
        <ExternalCta href={whatsappHref(locale, "general")} placement="contact">
          {dict.location.whatsapp} — {CONTACT.whatsappDisplay}
        </ExternalCta>
        <ExternalCta href={CONTACT.callHref} placement="contact">
          {dict.location.phone} — {CONTACT.phoneDisplay}
        </ExternalCta>
        <PrimaryCta href="/trial" placement="contact">{dict.trialCta.cta}</PrimaryCta>
      </div>

      {/* All four club lines. Only the first carries WhatsApp. */}
      <div className="mt-8">
        <PhoneList />
      </div>

      <div className="mt-10 rounded-card border border-bone/15 bg-bone/[0.03] p-6">
        <h2 className="font-display text-lg uppercase text-bone">{dict.pages.contact.hoursHeading}</h2>
        <p dir="auto" className="mt-2 font-display text-2xl text-bone">
          {CIRCUIT_HOURS.display[locale]}
        </p>
        <p className="mt-1 text-sm text-grey">
          {CIRCUIT_HOURS.days[locale]} &mdash; {CIRCUIT_HOURS.note[locale]}
        </p>
        {FIXED_CLASSES.map((fixed) => (
          <p key={fixed.id} className="mt-3 text-sm text-grey">
            <span className="font-condensed font-bold uppercase text-bone">{fixed.name[locale]}</span>{" "}
            &mdash; {fixed.days[locale]}, <span dir="auto">{fixed.display[locale]}</span>
          </p>
        ))}
      </div>

      <div className="mt-8 grid gap-8 sm:grid-cols-2">
        <div>
          <h2 className="font-display text-lg uppercase text-bone">{dict.location.heading}</h2>
          <p className="mt-2 text-grey">{CONTACT.addressLine}</p>
          <a
            href={CONTACT.mapHref}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2 inline-block text-sm font-bold text-red hover:text-red/80"
          >
            {dict.location.getDirections} →
          </a>
        </div>
        <div>
          <h2 className="font-display text-lg uppercase text-bone">{dict.pages.contact.social}</h2>
          <p className="mt-2 text-grey">
            <a
              href={CONTACT.instagramHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackSocialClick("instagram", pathname, "contact")}
              className="hover:text-bone"
            >
              Instagram — {CONTACT.instagramHandle}
            </a>
          </p>
          <p className="text-grey">
            <a
              href={CONTACT.facebookHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackSocialClick("facebook", pathname, "contact")}
              className="hover:text-bone"
            >
              Facebook
            </a>
          </p>
        </div>
      </div>
    </Container>
  );
}
