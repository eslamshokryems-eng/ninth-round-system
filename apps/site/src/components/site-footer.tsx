"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLanguage } from "../i18n/language-provider";
import { CONTACT, telHref } from "../data/contact";
import { whatsappHref } from "../lib/whatsapp-link";
import { trackPhoneClick, trackSocialClick, trackTrialCtaClick, trackWhatsAppClick } from "../lib/analytics";

export function SiteFooter() {
  const { dict, locale } = useLanguage();
  const pathname = usePathname();

  const navLinks = [
    { href: "/about", label: dict.nav.about },
    { href: "/programs", label: dict.nav.programs },
    { href: "/coaches", label: dict.nav.coaches },
    { href: "/classes", label: dict.nav.classes },
    { href: "/trial", label: dict.nav.bookTrial },
    { href: "/contact", label: dict.nav.contact },
  ];

  return (
    <footer className="border-t border-bone/10">
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-12 sm:grid-cols-3 sm:px-6 lg:px-8">
        <div>
          <Image
            src="/brand/logo-lockup-dark.png"
            alt="9th Round — Kenpo & Fitness"
            width={1030}
            height={340}
            sizes="150px"
            className="h-12 w-auto"
          />
          <p className="mt-3 text-sm text-grey">{dict.footer.tagline}</p>
        </div>

        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-grey">{dict.footer.navigate}</p>
          <ul className="mt-3 space-y-2">
            {navLinks.map((link) => (
              <li key={link.href}>
                <Link
                  href={link.href}
                  onClick={() => {
                    if (link.href === "/trial") trackTrialCtaClick(pathname, "footer");
                  }}
                  className="text-sm text-grey hover:text-bone"
                >
                  {link.label}
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-grey">{dict.footer.contact}</p>
          <ul className="mt-3 space-y-2 text-sm text-grey">
            <li>
              <a
                href={whatsappHref(locale, "general")}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackWhatsAppClick(pathname, "footer")}
                className="hover:text-bone"
              >
                WhatsApp — {CONTACT.whatsappDisplay}
              </a>
            </li>
            {/* The other three club lines. Call only — WhatsApp is the
                primary number above and nowhere else. */}
            {CONTACT.phones.filter((p) => !p.hasWhatsApp).map((p) => (
              <li key={p.digits}>
                <a
                  href={telHref(p)}
                  onClick={() => trackPhoneClick(pathname, "footer")}
                  className="hover:text-bone"
                >
                  <span dir="ltr">{p.display}</span>
                </a>
              </li>
            ))}
            <li>
              <a
                href={CONTACT.instagramHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackSocialClick("instagram", pathname, "footer")}
                className="hover:text-bone"
              >
                Instagram — {CONTACT.instagramHandle}
              </a>
            </li>
            <li>
              <a
                href={CONTACT.facebookHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackSocialClick("facebook", pathname, "footer")}
                className="hover:text-bone"
              >
                Facebook
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div className="border-t border-bone/10 px-4 py-6 text-center text-xs text-grey sm:px-6 lg:px-8">
        &copy; {new Date().getFullYear()} 9th Round — Kenpo &amp; Fitness. {dict.footer.rights}
      </div>
    </footer>
  );
}
