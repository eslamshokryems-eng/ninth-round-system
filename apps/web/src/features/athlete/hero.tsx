import type { ReactNode } from "react";
import Image from "next/image";

/** The gym's ring behind the top of Home. It slides under the header, which is 72px high. */
export function Hero({ children }: { children?: ReactNode }) {
  return (
    <section className="relative -mx-4 -mt-[72px] flex min-h-[270px] flex-col justify-end overflow-hidden px-4 pb-[18px] pt-[88px] md:min-h-[340px]">
      <Image src="/athlete/gym-ring.jpg" alt="" fill priority quality={60} sizes="(min-width: 1080px) 1080px, 100vw" className="object-cover object-[50%_58%]" />
      <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(rgb(var(--c-bg)/0.4),rgb(var(--c-bg)/0.2)_30%,rgb(var(--c-bg)/0.9)_74%,rgb(var(--c-bg)))]" />
      <div className="relative">{children}</div>
    </section>
  );
}
