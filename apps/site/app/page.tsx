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
  alternates: { canonical: "/" },
};

export default function HomePage() {
  return <HomeContent />;
}
