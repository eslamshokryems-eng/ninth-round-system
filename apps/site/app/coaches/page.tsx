import type { Metadata } from "next";
import { CoachesContent } from "./coaches-content";

export const metadata: Metadata = {
  // Title is absolute so it bypasses the "%s | 9th Round — Kenpo & Fitness"
  // template in app/layout.tsx; with the template appended these would run
  // past 75 characters and be truncated in results.
  title: { absolute: "Boxing & MMA Coaches in New Cairo | 9th Round" },
  description: "Meet the coaches at 9th Round in Highland Park, Fifth Settlement, New Cairo — boxing, kickboxing and MMA, with a coach beside you every round.",
  alternates: { canonical: "/coaches" },
  openGraph: {
    title: "Boxing & MMA Coaches in New Cairo | 9th Round",
    description: "Meet the coaches at 9th Round in Highland Park, Fifth Settlement, New Cairo — boxing, kickboxing and MMA, with a coach beside you every round.",
    type: "website",
    url: "/coaches",
    locale: "en_US",
    // Next replaces the whole openGraph object rather than merging it, so
    // the inherited share card has to be named again here or the page
    // ships with no og:image at all.
    images: ["/opengraph-image"],
  },
};

export default function CoachesPage() {
  return <CoachesContent />;
}
