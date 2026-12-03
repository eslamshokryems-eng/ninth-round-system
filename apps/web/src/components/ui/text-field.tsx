"use client";

import { forwardRef, type InputHTMLAttributes, type TextareaHTMLAttributes } from "react";

export interface TextFieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  /** Optional help text under the field. */
  hint?: string;
  /** Optional validation message; also marks the field invalid for assistive tech. */
  error?: string;
}

export const FIELD_LABEL_CLASS = "text-13 font-medium text-ink-2";

function FieldMessage({ hint, error }: { hint?: string | undefined; error?: string | undefined }) {
  if (error) return <span className="text-xs text-danger">{error}</span>;
  if (hint) return <span className="text-xs text-muted">{hint}</span>;
  return null;
}

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(function TextField(
  { label, hint, error, className = "", id, ...rest },
  ref,
) {
  const fieldId = id ?? label.replace(/\s+/g, "-").toLowerCase();
  return (
    <label htmlFor={fieldId} className="flex flex-col gap-1.5">
      <span className={FIELD_LABEL_CLASS}>{label}</span>
      <input ref={ref} id={fieldId} aria-invalid={error ? true : undefined} className={`ui-field ${className}`} {...rest} />
      <FieldMessage hint={hint} error={error} />
    </label>
  );
});

export interface TextAreaFieldProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label: string;
  hint?: string;
  error?: string;
}

export function TextAreaField({ label, hint, error, className = "", id, ...rest }: TextAreaFieldProps) {
  const fieldId = id ?? label.replace(/\s+/g, "-").toLowerCase();
  return (
    <label htmlFor={fieldId} className="flex flex-col gap-1.5">
      <span className={FIELD_LABEL_CLASS}>{label}</span>
      <textarea id={fieldId} aria-invalid={error ? true : undefined} className={`ui-field min-h-[88px] ${className}`} {...rest} />
      <FieldMessage hint={hint} error={error} />
    </label>
  );
}
