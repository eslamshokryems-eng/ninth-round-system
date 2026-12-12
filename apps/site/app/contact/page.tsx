import type { Metadata } from "next";
import { ContactContent } from "./contact-content";

export const metadata: Metadata = {
  title: "Contact",
  description: "Contact 9th Round — Kenpo & Fitness — WhatsApp, phone, and location.",
  alternates: { canonical: "/contact" },
  openGraph: {
    title: "Contact",
    description: "Contact 9th Round — Kenpo & Fitness — WhatsApp, phone, and location.",
    type: "website",
    images: ["/opengraph-image"],
  },
};

export default function ContactPage() {
  return <ContactContent />;
}
