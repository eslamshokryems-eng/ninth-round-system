"use client";

import type { ButtonHTMLAttributes } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
}

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: "bg-brand text-white shadow-xs hover:bg-brand-hover active:bg-brand-active",
  secondary: "border border-line-strong bg-surface text-ink shadow-xs hover:bg-surface-subtle active:bg-subtle",
  ghost: "bg-transparent text-ink-2 hover:bg-subtle hover:text-ink",
  danger: "border border-danger/40 bg-surface text-danger shadow-xs hover:bg-danger-soft",
};

const SIZE_CLASS: Record<ButtonSize, string> = {
  sm: "min-h-8 px-3 py-1.5 text-13",
  md: "min-h-10 px-4 py-2 text-sm",
  lg: "min-h-11 px-5 py-2.5 text-sm",
};

/** The one solid-red-fill variant ("primary") is for the single main action on a screen. */
export function Button({ variant = "primary", size = "md", isLoading, disabled, className = "", children, ...rest }: ButtonProps) {
  // A button is unusable while its action is running, whatever `disabled` says. (`disabled ?? isLoading` ignored isLoading whenever
  // a caller passed disabled={false}, so a pending save could be clicked or Enter-repeated again: incident 2026-11-09, 586 duplicate leads.)
  const isDisabled = Boolean(disabled) || Boolean(isLoading);
  return (
    <button
      disabled={isDisabled}
      aria-busy={isLoading ? true : undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-control font-semibold transition-colors focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20 disabled:cursor-not-allowed disabled:opacity-50 ${SIZE_CLASS[size]} ${VARIANT_CLASS[variant]} ${className}`}
      {...rest}
    >
      {isLoading ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" /> : null}
      {children}
    </button>
  );
}
