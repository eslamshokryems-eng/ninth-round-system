import { ArrowDownRight, ArrowUpRight } from "./icons";

export type StatCardTone = "default" | "warning" | "success" | "danger" | "info" | "brand";

export interface StatCardProps {
  label: string;
  value: string | number;
  tone?: StatCardTone;
  /** Any icon component: the shared lucide set (src/components/ui/icons) or a page's own SVG. */
  icon?: (props: { className?: string }) => JSX.Element;
  hint?: string;
  /** e.g. "+12% vs last week" / "-3 vs yesterday" — only pass this when the caller already has the comparison value; this component never computes one itself. */
  deltaLabel?: string;
  deltaDirection?: "up" | "down";
}

const TILE: Record<StatCardTone, string> = {
  default: "bg-subtle text-ink-2",
  warning: "bg-warning-soft text-warning",
  success: "bg-success-soft text-success",
  danger: "bg-danger-soft text-danger",
  info: "bg-info-soft text-info",
  brand: "bg-brand-soft text-brand",
};

const DOT: Record<StatCardTone, string> = {
  default: "bg-line-strong",
  warning: "bg-warning",
  success: "bg-success",
  danger: "bg-danger",
  info: "bg-info",
  brand: "bg-brand",
};

/**
 * The app's metric card (same design as KpiCard): icon tile (or a tone dot) beside the label, a large navy value, then a
 * comparison chip or a hint. Color marks meaning only — the tile / dot — never the number itself. Props are unchanged.
 */
export function StatCard({ label, value, tone = "default", icon: Icon, hint, deltaLabel, deltaDirection }: StatCardProps) {
  return (
    <div className="flex min-w-0 flex-1 flex-col rounded-card border border-line bg-surface p-5 shadow-sm">
      <div className="flex min-w-0 items-center gap-3">
        {Icon ? (
          <span className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-control [&_svg]:h-[18px] [&_svg]:w-[18px] ${TILE[tone]}`}>
            <Icon />
          </span>
        ) : (
          <span className={`h-2 w-2 flex-shrink-0 rounded-full ${DOT[tone]}`} aria-hidden="true" />
        )}
        <p className="min-w-0 text-13 font-medium leading-snug text-ink-2" title={label}>{label}</p>
      </div>
      <p className={`${Icon ? "mt-4" : "mt-3"} break-words text-2xl font-semibold leading-tight sm:text-[1.75rem] sm:leading-none tracking-tight tabular-nums text-ink`}>{value}</p>
      {deltaLabel ? (
        <p className={`mt-3 inline-flex w-fit items-center gap-0.5 rounded-pill px-1.5 py-0.5 text-xs font-semibold ${deltaDirection === "down" ? "bg-danger-soft text-danger" : "bg-success-soft text-success"}`}>
          {deltaDirection === "down" ? <ArrowDownRight className="h-3.5 w-3.5" aria-hidden="true" /> : <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />}
          {deltaLabel}
        </p>
      ) : hint ? (
        <p className="mt-3 truncate text-xs text-muted" title={hint}>{hint}</p>
      ) : null}
    </div>
  );
}
