import type { Metadata } from "next";
import { HomeContent } from "./home-content";

/**
 * The homepage body is a client component (it reads the language
 * context), and a client component cannot export `metadata` in the App
 * Router - which is why the homepage was the one route on the site
 * shipping no canonical URL at all. Splitting the route into this server
 * shell plus ./home-content.tsx is the standard fix and changes nothing
 * about what renders.
 */
export const metadata: Metadata = {
  title: { absolute: "Boxing & Kickboxing Gym in New Cairo | 9th Round" },
  description: "Boxing, kickboxing and MMA at 9th Round in Highland Park, Fifth Settlement, New Cairo. Nine stations, thirty minutes, a coach every round. First session free.",
  alternates: { canonical: "/" },
  openGraph: {
    title: "Boxing & Kickboxing Gym in New Cairo | 9th Round",
    description: "Boxing, kickboxing and MMA at 9th Round in Highland Park, Fifth Settlement, New Cairo. Nine stations, thirty minutes, a coach every round. First session free.",
    type: "website",
    url: "/",
    locale: "en_US",
    images: ["/opengraph-image"],
  },
};

export default function HomePage() {
  return <HomeContent />;
}
