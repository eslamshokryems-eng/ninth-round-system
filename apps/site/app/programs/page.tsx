import type { Metadata } from "next";
import { ProgramsContent } from "./programs-content";

export const metadata: Metadata = {
  title: "Programs",
  description: "Boxing, kickboxing, MMA, Kenpo, strength, and cardio at 9th Round — Kenpo & Fitness.",
  alternates: { canonical: "/programs" },
  openGraph: {
    title: "Programs",
    description: "Boxing, kickboxing, MMA, Kenpo, strength, and cardio at 9th Round — Kenpo & Fitness.",
    type: "website",
    images: ["/opengraph-image"],
  },
};

export default function ProgramsPage() {
  return <ProgramsContent />;
}
