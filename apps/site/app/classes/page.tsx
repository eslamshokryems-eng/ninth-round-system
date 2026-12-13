import type { Metadata } from "next";
import { ClassesContent } from "./classes-content";

export const metadata: Metadata = {
  // Title is absolute so it bypasses the "%s | 9th Round — Kenpo & Fitness"
  // template in app/layout.tsx; with the template appended these would run
  // past 75 characters and be truncated in results.
  title: { absolute: "Class Times & Open Gym Hours in New Cairo" },
  description: "Open circuit hours daily from 12:00 PM to 11:00 PM, plus MMA and kickboxing classes Sunday and Tuesday at 9:00 PM. 9th Round, Fifth Settlement, New Cairo.",
  alternates: { canonical: "/classes" },
  openGraph: {
    title: "Class Times & Open Gym Hours in New Cairo",
    description: "Open circuit hours daily from 12:00 PM to 11:00 PM, plus MMA and kickboxing classes Sunday and Tuesday at 9:00 PM. 9th Round, Fifth Settlement, New Cairo.",
    type: "website",
    url: "/classes",
    locale: "en_US",
    // Next replaces the whole openGraph object rather than merging it, so
    // the inherited share card has to be named again here or the page
    // ships with no og:image at all.
    images: ["/opengraph-image"],
  },
};

export default function ClassesPage() {
  return <ClassesContent />;
}
