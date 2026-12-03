"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import { useDismiss } from "./use-dismiss";
import type { Icon } from "./icons";

export interface MenuItem {
  label: string;
  icon?: Icon;
  onSelect?: () => void;
  href?: string;
  tone?: "default" | "danger";
  hidden?: boolean;
}

export interface DropdownMenuProps {
  /** Renders the trigger; call `toggle` from it. */
  trigger: (args: { open: boolean; toggle: () => void }) => ReactNode;
  items: MenuItem[];
  align?: "left" | "right";
  /** Optional block above the items (e.g. the signed-in user). */
  header?: ReactNode;
  width?: string;
}

/** Small contextual menu: row actions, export options, the user menu. Closes on outside click, Escape or selection. */
export function DropdownMenu({ trigger, items, align = "right", header, width = "w-52" }: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, ref, close);
  const visible = items.filter((i) => !i.hidden);
  return (
    <div ref={ref} className="relative inline-flex">
      {trigger({ open, toggle: () => setOpen((o) => !o) })}
      {open ? (
        <div
          role="menu"
          className={`absolute top-full z-40 mt-2 ${width} overflow-hidden rounded-control border border-line bg-surface py-1 shadow-lg ${align === "right" ? "right-0" : "left-0"}`}
        >
          {header ? <div className="border-b border-line px-3 py-2.5">{header}</div> : null}
          {visible.map((item) => {
            const cls = `flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm transition-colors hover:bg-surface-subtle ${
              item.tone === "danger" ? "text-danger" : "text-ink"
            }`;
            const content = (
              <>
                {item.icon ? <item.icon className={`h-4 w-4 ${item.tone === "danger" ? "text-danger" : "text-muted"}`} aria-hidden="true" /> : null}
                {item.label}
              </>
            );
            return item.href ? (
              <a key={item.label} role="menuitem" href={item.href} className={cls} onClick={close}>
                {content}
              </a>
            ) : (
              <button key={item.label} type="button" role="menuitem" className={cls} onClick={() => { close(); item.onSelect?.(); }}>
                {content}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
