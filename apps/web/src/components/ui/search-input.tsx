"use client";

import type { InputHTMLAttributes } from "react";
import { Search } from "./icons";

/** Search box with a leading icon. `label` is the accessible name (visually hidden). */
export function SearchInput({ label, className = "", ...rest }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <div className={`relative ${className}`}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
      <input type="search" aria-label={label} className="ui-field pl-9" {...rest} />
    </div>
  );
}
