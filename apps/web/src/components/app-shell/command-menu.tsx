"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { NAV_META } from "./nav-meta";
import { CornerDownLeft, Plus, Search, type Icon } from "../ui/icons";

interface Entry { label: string; hint: string; href: string; icon?: Icon | undefined }

/**
 * Quick find (Ctrl/⌘ K): jump to any page the signed-in user can open, plus common "new …" actions that are already
 * in their menu. It only lists links the role's menu contains, so it never offers a page the user cannot see.
 */
export function CommandMenu({ open, onClose, items }: { open: boolean; onClose: () => void; items: { href: string; label: string }[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const hrefs = new Set(items.map((i) => i.href));
  const entries: Entry[] = useMemo(() => {
    const pages = items.map((i) => ({ label: i.label, hint: NAV_META[i.href]?.group ?? "", href: i.href, icon: NAV_META[i.href]?.icon }));
    const actions: Entry[] = [];
    if (hrefs.has("/expenses")) actions.push({ label: "New expense", hint: "Finance", href: "/expenses/new", icon: Plus });
    if (hrefs.has("/sales")) actions.push({ label: "New lead", hint: "Sales", href: "/sales/leads/new", icon: Plus });
    return [...actions, ...pages];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);
  const shown = entries.filter((e) => `${e.label} ${e.hint}`.toLowerCase().includes(q.trim().toLowerCase()));
  useEffect(() => { if (open) { setQ(""); setCursor(0); setTimeout(() => input.current?.focus(), 0); } }, [open]);
  useEffect(() => setCursor(0), [q]);
  if (!open) return null;
  const go = (e: Entry | undefined) => { if (!e) return; onClose(); router.push(e.href); };
  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]" role="dialog" aria-modal="true" aria-label="Quick find">
      <button type="button" aria-label="Close quick find" onClick={onClose} className="absolute inset-0 bg-ink/30" />
      <div className="relative w-full max-w-lg overflow-hidden rounded-dialog border border-line bg-surface shadow-lg">
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Search className="h-4 w-4 text-muted" aria-hidden="true" />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Go to a page or start an action…"
            aria-label="Find a page or action" className="h-12 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-muted"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setCursor((c) => Math.min(c + 1, shown.length - 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setCursor((c) => Math.max(c - 1, 0)); }
              if (e.key === "Enter") { e.preventDefault(); go(shown[cursor]); }
              if (e.key === "Escape") onClose();
            }} />
          <kbd className="rounded border border-line px-1.5 py-0.5 text-2xs text-muted">Esc</kbd>
        </div>
        <ul className="max-h-[50vh] overflow-y-auto p-2" role="listbox" aria-label="Results">
          {shown.length === 0 ? <li className="px-3 py-6 text-center text-sm text-muted">No matching page.</li> : null}
          {shown.map((e, i) => (
            <li key={e.href} role="option" aria-selected={i === cursor}>
              <button type="button" onMouseEnter={() => setCursor(i)} onClick={() => go(e)}
                className={`flex w-full items-center gap-3 rounded-control px-3 py-2.5 text-left text-sm ${i === cursor ? "bg-subtle text-ink" : "text-ink-2"}`}>
                {e.icon ? <e.icon className="h-4 w-4 text-muted" aria-hidden="true" /> : null}
                <span className="flex-1 font-medium">{e.label}</span>
                <span className="text-xs text-muted">{e.hint}</span>
                {i === cursor ? <CornerDownLeft className="h-3.5 w-3.5 text-muted" aria-hidden="true" /> : null}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
