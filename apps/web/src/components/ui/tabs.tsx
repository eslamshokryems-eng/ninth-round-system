"use client";

export interface TabItem<T extends string> {
  id: T;
  label: string;
}

export interface TabsProps<T extends string> {
  items: ReadonlyArray<TabItem<T>>;
  value: T;
  onChange: (id: T) => void;
  /** Accessible name for the tab list. */
  label?: string;
}

/** Class for one tab, shared by <Tabs> and by pages whose tabs are links: underline style, red when active. */
export function tabClass(isActive: boolean): string {
  return `-mb-px whitespace-nowrap border-b-2 px-1 pb-3 pt-1 text-sm font-medium transition-colors ${
    isActive ? "border-brand text-brand" : "border-transparent text-muted hover:border-line-strong hover:text-ink"
  }`;
}

/** Class for the row that holds the tabs (bottom hairline, scrolls sideways on small screens). */
export const TAB_LIST_CLASS = "mb-6 flex gap-6 overflow-x-auto border-b border-line";

/** Underline tabs for switching between sections of one page. */
export function Tabs<T extends string>({ items, value, onChange, label }: TabsProps<T>) {
  return (
    <div role="tablist" aria-label={label} className={TAB_LIST_CLASS}>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          aria-selected={item.id === value}
          onClick={() => onChange(item.id)}
          className={tabClass(item.id === value)}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
