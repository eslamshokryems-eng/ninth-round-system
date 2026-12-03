import type { Metadata } from "next";
import type { ReactNode } from "react";
import { Inter } from "next/font/google";
import { AuthBootstrapProvider } from "../src/features/auth/auth-bootstrap-provider";
import "./globals.css";

// Inter, self-hosted by next/font at build time (no request to Google from the browser).
const inter = Inter({ subsets: ["latin"], display: "swap", variable: "--font-inter" });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000"),
  title: "9th Round — Reception",
  description: "9th Round Reception & Membership System",
  // Home Screen app (PWA): required on iPhone (iOS 16.4+) for Web Push reminders
  applicationName: "9th Round",
  appleWebApp: { capable: true, title: "9th Round", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/icons/apple-touch-icon.png" },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={inter.variable}>
      <body className="bg-bg font-sans text-ink antialiased">
        <AuthBootstrapProvider>{children}</AuthBootstrapProvider>
      </body>
    </html>
  );
}
