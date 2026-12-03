"use client";

export interface OptionCardProps {
  label: string;
  description?: string;
  isSelected: boolean;
  onClick: () => void;
}

/** Web equivalent of packages/ui/native/option-card.tsx's selectable-card pattern (radio group rendered as cards). */
export function OptionCard({ label, description, isSelected, onClick }: OptionCardProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={isSelected}
      onClick={onClick}
      className={`flex w-full items-center justify-between gap-3 rounded-control border px-4 py-3 text-left transition-colors ${
        isSelected ? "border-brand bg-brand-soft ring-1 ring-brand" : "border-line-strong bg-surface hover:border-ink-2/40 hover:bg-surface-subtle"
      }`}
    >
      <span className="min-w-0">
        <span className="block break-words text-sm font-semibold text-ink">{label}</span>
        {description ? <span className="block text-xs text-muted">{description}</span> : null}
      </span>
      <span
        className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-pill text-xs font-bold ${
          isSelected ? "bg-brand text-white" : "border border-line-strong bg-surface"
        }`}
      >
        {isSelected ? "✓" : ""}
      </span>
    </button>
  );
}
