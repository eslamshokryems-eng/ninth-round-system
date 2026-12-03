import type { ReactNode } from "react";
import type { Icon } from "./icons";
import { ArrowDownRight, ArrowUpRight } from "./icons";
import { Sparkline } from "./sparkline";

export type KpiTone = "neutral" | "brand" | "success" | "warning" | "info" | "danger";

const TILE: Record<KpiTone, string> = {
  neutral: "bg-subtle text-ink-2",
  brand: "bg-brand-soft text-brand",
  success: "bg-success-soft text-success",
  warning: "bg-warning-soft text-warning",
  info: "bg-info-soft text-info",
  danger: "bg-danger-soft text-danger",
};

export interface KpiCardProps {
  label: string;
  value: string;
  icon: Icon;
  tone?: KpiTone;
  /** Secondary line under the value ("3 expenses"). */
  caption?: ReactNode;
  /** Only pass when computed from real data for a comparable period. `goodWhenUp=false` for costs. */
  delta?: { percent: number; label: string; goodWhenUp?: boolean } | null;
  trend?: number[] | null;
  trendColor?: string;
}

/**
 * Premium KPI card: icon tile + label, a large value, then either a comparison chip or a caption, and an optional
 * sparkline. The value is always in navy; color only marks meaning (the icon tile, the comparison chip).
 */
export function KpiCard({ label, value, icon: IconCmp, tone = "neutral", caption, delta, trend, trendColor }: KpiCardProps) {
  const up = (delta?.percent ?? 0) >= 0;
  const good = delta ? (delta.goodWhenUp === false ? !up : up) : true;
  return (
    <div className="relative flex min-w-0 flex-col rounded-card border border-line bg-surface p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-control ${TILE[tone]}`}>
            <IconCmp className="h-[18px] w-[18px]" aria-hidden="true" />
          </span>
          <p className="min-w-0 text-13 font-medium leading-snug text-ink-2">{label}</p>
        </div>
      </div>
      <p className="mt-4 break-words text-2xl font-semibold leading-tight sm:text-[1.75rem] sm:leading-none tracking-tight tabular-nums text-ink" title={value}>{value}</p>
      <div className="mt-3 flex min-h-[22px] items-center gap-2 text-xs text-muted">
        {delta ? (
          <span className={`inline-flex items-center gap-0.5 rounded-pill px-1.5 py-0.5 font-semibold ${good ? "bg-success-soft text-success" : "bg-danger-soft text-danger"}`}>
            {up ? <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" />}
            {Math.abs(delta.percent).toFixed(delta.percent !== 0 && Math.abs(delta.percent) < 10 ? 1 : 0)}%
          </span>
        ) : null}
        {delta ? <span>{delta.label}</span> : caption ? <span>{caption}</span> : null}
        {delta && caption ? <span className="text-line-strong">·</span> : null}
        {delta && caption ? <span>{caption}</span> : null}
        {trend ? <Sparkline values={trend} color={trendColor} className="ml-auto h-6 w-20 flex-shrink-0" /> : null}
      </div>
    </div>
  );
}
