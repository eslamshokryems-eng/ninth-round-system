"use client";

import { CONTACT, telHref } from "../data/contact";
import { whatsappHref } from "../lib/whatsapp-link";
import { useLanguage } from "../i18n/language-provider";

/**
 * All four club numbers, rendered the same way everywhere they appear.
 *
 * One component rather than three hand-written lists, because the live site
 * previously showed a WhatsApp number that differed from the one its own
 * button opened. A single renderer over a single data source makes that
 * class of drift impossible.
 *
 * Only the primary number is offered as WhatsApp; the other three are call
 * links. Numbers stay dir="ltr" in Arabic: digits read left-to-right in
 * both locales, and letting them reorder inside an RTL block is a bidi bug.
 */
export function PhoneList({ compact = false }: { compact?: boolean }) {
  const { dict, locale } = useLanguage();

  return (
    <ul className={compact ? "space-y-1" : "space-y-2"}>
      {CONTACT.phones.map((phone) => (
        <li key={phone.digits} className="text-grey">
          <a href={telHref(phone)} className="transition-colors hover:text-bone">
            <span className="font-condensed text-xs font-bold uppercase tracking-wide text-grey">
              {dict.location.phone}
            </span>{" "}
            <span dir="ltr" className="text-bone">
              {phone.display}
            </span>
          </a>
          {phone.hasWhatsApp && (
            <>
              {" · "}
              <a
                href={whatsappHref(locale, "general")}
                target="_blank"
                rel="noopener noreferrer"
                className="font-bold text-red transition-colors hover:text-red/80"
              >
                {dict.location.whatsapp}
              </a>
            </>
          )}
        </li>
      ))}
    </ul>
  );
}
