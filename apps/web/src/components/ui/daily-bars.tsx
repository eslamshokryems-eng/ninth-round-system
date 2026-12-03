"use client";

import { useState } from "react";
import { formatDate } from "../../lib/dates";

/**
 * Daily totals as columns: honest for day-by-day sums (days without spending show as empty, not as a sloping line).
 * Hover / focus shows the exact day and amount; the axis marks the first, middle and last day.
 */
export function DailyBars({ points, format }: { points: { date: string; total: number }[]; format: (v: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const max = Math.max(1, ...points.map((p) => p.total));
  const ticks = [0, Math.floor((points.length - 1) / 2), points.length - 1];
  const h = hover !== null ? points[hover] : null;
  return (
    <div>
      <div className="mb-2 h-5 text-13 text-ink-2" aria-live="polite">
        {h ? <><span className="font-semibold tabular-nums text-ink">{format(h.total)}</span> · {formatDate(h.date)}</> : <span className="text-muted">Hover a day for its total</span>}
      </div>
      <div className="relative h-44 border-b border-line">
        {[0.25, 0.5, 0.75].map((f) => <div key={f} className="absolute inset-x-0 border-t border-dashed border-line" style={{ bottom: `${f * 100}%` }} aria-hidden="true" />)}
        <div className="absolute inset-0 flex items-end gap-[3px]">
          {points.map((p, i) => (
            <button key={p.date} type="button" aria-label={`${formatDate(p.date)}: ${format(p.total)}`}
              onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}
              className="group flex h-full flex-1 items-end focus:outline-none">
              <span className={`block w-full rounded-t-[3px] transition-colors ${p.total ? (hover === i ? "bg-brand" : "bg-brand/75 group-hover:bg-brand") : "bg-subtle"}`}
                style={{ height: p.total ? `${Math.max((p.total / max) * 100, 3)}%` : "3px" }} />
            </button>
          ))}
        </div>
      </div>
      <div className="relative mt-2 h-4 text-xs tabular-nums text-muted">
        {ticks.filter((t, i, a) => a.indexOf(t) === i).map((t) => (
          <span key={t} className="absolute -translate-x-1/2 whitespace-nowrap first:translate-x-0 last:-translate-x-full"
            style={{ left: `${points.length > 1 ? (t / (points.length - 1)) * 100 : 0}%` }}>{formatDate(points[t]?.date).slice(0, 5)}</span>
        ))}
      </div>
    </div>
  );
}
