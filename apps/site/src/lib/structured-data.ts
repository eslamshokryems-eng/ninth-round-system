import { CIRCUIT_HOURS } from "../data/schedule";
import { CONTACT, PHONES } from "../data/contact";

/**
 * JSON-LD for the public site.
 *
 * Three nodes joined by `@id` so search engines read them as one entity
 * rather than three unrelated blobs: the Organization owns the WebSite and
 * is the parent of the gym itself.
 *
 * `ExerciseGym` is used rather than the broader `LocalBusiness` because it
 * is the most specific type that fits, and it still inherits everything
 * LocalBusiness rich results need (it descends from SportsActivityLocation,
 * which descends from LocalBusiness).
 *
 * EVERY VALUE HERE COMES FROM DATA ALREADY ON THE SITE. Nothing is invented:
 * phone numbers and social links from src/data/contact.ts, opening hours
 * from the machine-readable fields in src/data/schedule.ts, the address as
 * confirmed by the club.
 *
 * Deliberately ABSENT, because the information does not exist or would be a
 * fabricated claim - do not add any of these without the club confirming:
 *   geo               no coordinates supplied
 *   postalCode        not known
 *   foundingDate      not known (2007 is the founder's training career,
 *                     not the date the gym opened)
 *   priceRange        memberships are deliberately not published
 *   aggregateRating   there are no real reviews on the site, and marking up
 *   review            ratings that are not visible breaks Google's rules
 *   FAQPage           no FAQ is rendered anywhere on the site
 */

const SITE_NAME = "9th Round — Kenpo & Fitness";

/** Weekly schema.org day URIs. The circuit opens every day. */
const ALL_DAYS = [
  "https://schema.org/Monday",
  "https://schema.org/Tuesday",
  "https://schema.org/Wednesday",
  "https://schema.org/Thursday",
  "https://schema.org/Friday",
  "https://schema.org/Saturday",
  "https://schema.org/Sunday",
] as const;

export function buildStructuredData(siteUrl: string) {
  const base = siteUrl.replace(/\/$/, "");
  const organizationId = `${base}/#organization`;
  const websiteId = `${base}/#website`;
  const gymId = `${base}/#gym`;

  const sameAs = [CONTACT.instagramHref, CONTACT.facebookHref];
  const telephones = PHONES.map((p) => `+${p.digits}`);

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": organizationId,
        name: SITE_NAME,
        url: `${base}/`,
        logo: {
          "@type": "ImageObject",
          url: `${base}/brand/logo-lockup-dark.png`,
        },
        image: `${base}/opengraph-image`,
        telephone: telephones,
        sameAs,
      },
      {
        "@type": "WebSite",
        "@id": websiteId,
        name: SITE_NAME,
        url: `${base}/`,
        // The server renders English only today. When the /ar and /en
        // routes land this becomes an array and each page gets its own.
        inLanguage: "en",
        publisher: { "@id": organizationId },
      },
      {
        "@type": "ExerciseGym",
        "@id": gymId,
        name: SITE_NAME,
        url: `${base}/`,
        image: `${base}/opengraph-image`,
        telephone: telephones,
        sameAs,
        parentOrganization: { "@id": organizationId },
        address: {
          "@type": "PostalAddress",
          streetAddress: "Inside Nordic Club, Highland Park, Akoya Road",
          addressLocality: "New Cairo 3",
          addressRegion: "Cairo",
          addressCountry: "EG",
        },
        hasMap: CONTACT.mapHref,
        // The circuit floor is walk-in across these hours every day. The
        // coached MMA/kickboxing classes sit inside this window rather than
        // extending it, so they are not separate opening hours.
        openingHoursSpecification: [
          {
            "@type": "OpeningHoursSpecification",
            dayOfWeek: [...ALL_DAYS],
            opens: CIRCUIT_HOURS.opensAt,
            closes: CIRCUIT_HOURS.closesAt,
          },
        ],
      },
    ],
  };
}
