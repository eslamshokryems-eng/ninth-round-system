import type { Metadata } from "next";
import { ContactContent } from "./contact-content";

export const metadata: Metadata = {
  // Title is absolute so it bypasses the "%s | 9th Round — Kenpo & Fitness"
  // template in app/layout.tsx; with the template appended these would run
  // past 75 characters and be truncated in results.
  title: { absolute: "Contact & Location — Fifth Settlement, New Cairo" },
  description: "Visit 9th Round inside Nordic Club, Highland Park, Fifth Settlement, New Cairo. Call or message us on WhatsApp — open daily from 12:00 PM to 11:00 PM.",
  alternates: { canonical: "/contact" },
  openGraph: {
    title: "Contact & Location — Fifth Settlement, New Cairo",
    description: "Visit 9th Round inside Nordic Club, Highland Park, Fifth Settlement, New Cairo. Call or message us on WhatsApp — open daily from 12:00 PM to 11:00 PM.",
    type: "website",
    url: "/contact",
    locale: "en_US",
    // Next replaces the whole openGraph object rather than merging it, so
    // the inherited share card has to be named again here or the page
    // ships with no og:image at all.
    images: ["/opengraph-image"],
  },
};

export default function ContactPage() {
  return <ContactContent />;
}
