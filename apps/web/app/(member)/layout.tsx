import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Anton, Barlow } from "next/font/google";
import { AthleteShell } from "../../src/features/athlete/athlete-shell";

// Self-hosted by next/font at build time. Loaded here only, so staff pages never download them.
const anton = Anton({ subsets: ["latin"], weight: "400", display: "swap", variable: "--font-anton" });
const barlow = Barlow({ subsets: ["latin"], weight: ["400", "600"], display: "swap", variable: "--font-barlow" });

export const metadata: Metadata = {
  title: "9th Round",
  description: "Your competitions, results and standings at 9th Round",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#0B0B0C" };

/** Athlete Mode: the one part of the web app a `member` account reaches. Design: docs/athlete-mode/SPEC.md. */
export default function MemberLayout({ children }: { children: ReactNode }) {
  // Dark from the first byte: the theme is on this element in the server's HTML, not added by a script.
  return (
    <div data-theme="athlete" className={`athlete min-h-screen bg-bg text-ink ${anton.variable} ${barlow.variable}`}>
      <AthleteShell>{children}</AthleteShell>
    </div>
  );
}
