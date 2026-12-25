"use client";

/** A row of views to switch between. Plain toggle buttons: every one is reachable with Tab. */
export function Segmented<T extends string>({ label, items, value, onChange }: { label: string; items: Readonly<Record<T, string>>; value: T; onChange: (id: T) => void }) {
  return (
    <div role="group" aria-label={label} className="mb-5 flex border-b border-line">
      {(Object.keys(items) as T[]).map((id) => (
        <button
          key={id}
          type="button"
          aria-pressed={id === value}
          onClick={() => onChange(id)}
          className={`-mb-px min-h-12 flex-1 border-b-[3px] px-2 ${id === value ? "border-brand font-semibold text-ink" : "border-transparent text-ink-2 hover:text-ink"}`}
        >
          {items[id]}
        </button>
      ))}
    </div>
  );
}
