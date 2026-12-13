import type { Metadata } from "next";
import { TrialContent } from "./trial-content";

export const metadata: Metadata = {
  // Title is absolute so it bypasses the "%s | 9th Round — Kenpo & Fitness"
  // template in app/layout.tsx; with the template appended these would run
  // past 75 characters and be truncated in results.
  title: { absolute: "Free First Boxing Session in New Cairo | 9th Round" },
  description: "Book a free first session at 9th Round in Fifth Settlement, New Cairo. No experience needed — a coach takes you through all nine stations in thirty minutes.",
  alternates: { canonical: "/trial" },
  openGraph: {
    title: "Free First Boxing Session in New Cairo | 9th Round",
    description: "Book a free first session at 9th Round in Fifth Settlement, New Cairo. No experience needed — a coach takes you through all nine stations in thirty minutes.",
    type: "website",
    url: "/trial",
    locale: "en_US",
    // Next replaces the whole openGraph object rather than merging it, so
    // the inherited share card has to be named again here or the page
    // ships with no og:image at all.
    images: ["/opengraph-image"],
  },
};

export default function TrialPage() {
  return <TrialContent />;
}
