"use client";

import { createPortal } from "react-dom";
import { useEffect, type ReactNode } from "react";
import { Button } from "./button";

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: "primary" | "danger";
  /** While true the confirm button shows a spinner and cannot be pressed again (double-submit protection). */
  isLoading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Centered confirmation for actions that change money or status. */
export function ConfirmDialog({ open, title, description, confirmLabel, cancelLabel = "Cancel", tone = "primary", isLoading, onConfirm, onCancel }: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !isLoading) onCancel();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, isLoading, onCancel]);
  if (!open) return null;
  // rendered at the document root so no parent spacing / overflow can offset or clip it
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-end justify-center p-4 sm:items-center" role="alertdialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Dismiss" onClick={() => !isLoading && onCancel()} className="absolute inset-0 bg-ink/40" />
      <div className="relative w-full max-w-md rounded-dialog border border-line bg-surface p-6 shadow-lg">
        <h2 className="text-lg font-semibold text-ink">{title}</h2>
        {description ? <div className="mt-2 text-sm text-ink-2">{description}</div> : null}
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onCancel} disabled={isLoading}>
            {cancelLabel}
          </Button>
          <Button
            variant={tone === "danger" ? "danger" : "primary"}
            className={tone === "danger" ? "!border-danger !bg-danger !text-white hover:!bg-danger/90" : ""}
            isLoading={Boolean(isLoading)}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
,
    document.body,
  );
}
