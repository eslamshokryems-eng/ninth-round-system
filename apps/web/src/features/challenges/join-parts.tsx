import type { ReactNode } from "react";
import Image from "next/image";
import { Card } from "../../components/ui/card";
import { TextField } from "../../components/ui/text-field";

/** What the two public sign-up pages, /join and /join/<competition>, have in common. */
export function JoinShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-bg px-4 py-8">
      <div className="mx-auto max-w-md space-y-6">
        <Image src="/brand/logo-wordmark-on-light.png" alt="9th Round" width={180} height={55} priority className="mx-auto h-auto w-[180px]" />
        <Card className="space-y-5 p-6">{children}</Card>
      </div>
    </div>
  );
}

export function OffersCheckbox({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex items-start gap-3 text-sm text-ink">
      <input
        type="checkbox"
        className="mt-0.5 h-4 w-4 accent-[#D92731]"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      Send me 9th Round offers and new competitions (optional)
    </label>
  );
}

export function PhoneField({ value, onChange, hint }: { value: string; onChange: (value: string) => void; hint?: string }) {
  return (
    <TextField
      label="Mobile number"
      type="tel"
      autoComplete="tel"
      placeholder="01012345678"
      {...(hint ? { hint } : {})}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      required
    />
  );
}

export function SwitchMode({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="block w-full text-center text-sm font-semibold text-brand underline">
      {label}
    </button>
  );
}

export function Notice({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
        <p className="mt-1 text-sm text-muted">{text}</p>
      </div>
      {children}
    </div>
  );
}
