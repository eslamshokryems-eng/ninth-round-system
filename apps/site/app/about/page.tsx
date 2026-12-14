import type { Metadata } from "next";
import { AboutContent } from "./about-content";

export const metadata: Metadata = {
  // Title is absolute so it bypasses the "%s | 9th Round — Kenpo & Fitness"
  // template in app/layout.tsx; with the template appended these would run
  // past 75 characters and be truncated in results.
  title: { absolute: "About 9th Round — Combat Fitness in New Cairo" },
  description: "9th Round is a combat fitness gym in Highland Park, Fifth Settlement, New Cairo, founded by Islam Shokry. Nine stations, thirty minutes, a coach every round.",
  alternates: { canonical: "/about" },
  openGraph: {
    title: "About 9th Round — Combat Fitness in New Cairo",
    description: "9th Round is a combat fitness gym in Highland Park, Fifth Settlement, New Cairo, founded by Islam Shokry. Nine stations, thirty minutes, a coach every round.",
    type: "website",
    url: "/about",
    locale: "en_US",
    // Next replaces the whole openGraph object rather than merging it, so
    // the inherited share card has to be named again here or the page
    // ships with no og:image at all.
    images: ["/opengraph-image"],
  },
};

export default function AboutPage() {
  return <AboutContent />;
}
