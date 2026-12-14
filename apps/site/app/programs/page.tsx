import type { Metadata } from "next";
import { ProgramsContent } from "./programs-content";

export const metadata: Metadata = {
  // Title is absolute so it bypasses the "%s | 9th Round — Kenpo & Fitness"
  // template in app/layout.tsx; with the template appended these would run
  // past 75 characters and be truncated in results.
  title: { absolute: "Boxing, Kickboxing & MMA Programs in New Cairo" },
  description: "Boxing, kickboxing, MMA, Kenpo, strength and cardio in one circuit at 9th Round, Fifth Settlement. Coached every round, built for any starting point.",
  alternates: { canonical: "/programs" },
  openGraph: {
    title: "Boxing, Kickboxing & MMA Programs in New Cairo",
    description: "Boxing, kickboxing, MMA, Kenpo, strength and cardio in one circuit at 9th Round, Fifth Settlement. Coached every round, built for any starting point.",
    type: "website",
    url: "/programs",
    locale: "en_US",
    // Next replaces the whole openGraph object rather than merging it, so
    // the inherited share card has to be named again here or the page
    // ships with no og:image at all.
    images: ["/opengraph-image"],
  },
};

export default function ProgramsPage() {
  return <ProgramsContent />;
}
