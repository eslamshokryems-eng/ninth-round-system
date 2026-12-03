"use client";

import type { SelectHTMLAttributes } from "react";

export interface SelectFieldProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label: string;
}

export function SelectField({ label, className = "", id, children, ...rest }: SelectFieldProps) {
  const fieldId = id ?? label.replace(/\s+/g, "-").toLowerCase();
  return (
    <label htmlFor={fieldId} className="flex flex-col gap-1.5">
      <span className="text-13 font-medium text-ink-2">{label}</span>
      <select id={fieldId} className={`ui-field cursor-pointer pr-8 ${className}`} {...rest}>
        {children}
      </select>
    </label>
  );
}
