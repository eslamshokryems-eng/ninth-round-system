import type { ReactNode } from "react";
import { AlertTriangle, Inbox } from "./icons";
import { Button } from "./button";

export interface EmptyStateProps {
  message: string;
  variant?: "empty" | "error";
  actionLabel?: string | undefined;
  onAction?: (() => void) | undefined;
  icon?: ReactNode;
}

/**
 * One "nothing to show" surface for both empty results and load failures: same layout, the message, icon and color
 * change. An error gets a real recovery action whenever the caller passes one.
 */
export function EmptyState({ message, variant = "empty", actionLabel, onAction, icon }: EmptyStateProps) {
  const isError = variant === "error";
  return (
    <div
      role={isError ? "alert" : undefined}
      className="flex flex-col items-center justify-center gap-3 rounded-card border border-line bg-surface px-6 py-12 text-center shadow-sm"
    >
      <div
        className={`flex h-11 w-11 items-center justify-center rounded-pill ${isError ? "bg-danger-soft text-danger" : "bg-subtle text-muted"}`}
      >
        {icon ?? (isError ? <AlertTriangle className="h-5 w-5" aria-hidden="true" /> : <Inbox className="h-5 w-5" aria-hidden="true" />)}
      </div>
      <p className={isError ? "max-w-md text-sm font-medium text-danger" : "max-w-md text-sm text-ink-2"}>{message}</p>
      {actionLabel && onAction ? (
        <Button variant="secondary" size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      ) : null}
    </div>
  );
}
