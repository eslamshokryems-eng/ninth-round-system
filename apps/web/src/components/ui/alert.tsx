import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, XCircle, type Icon } from "./icons";

export type AlertTone = "success" | "warning" | "danger" | "info";

export interface AlertProps {
  tone: AlertTone;
  title?: string;
  children?: ReactNode;
  /** Optional action (e.g. a Retry button) shown at the end of the alert. */
  action?: ReactNode;
  className?: string;
}

const TONE: Record<AlertTone, { box: string; icon: string; Icon: Icon }> = {
  success: { box: "border-success/25 bg-success-soft", icon: "text-success", Icon: CheckCircle2 },
  warning: { box: "border-warning/25 bg-warning-soft", icon: "text-warning", Icon: AlertTriangle },
  danger: { box: "border-danger/25 bg-danger-soft", icon: "text-danger", Icon: XCircle },
  info: { box: "border-info/25 bg-info-soft", icon: "text-info", Icon: Info },
};

/** Inline feedback banner: success after a save, an error with a retry, a warning before a risky action. */
export function Alert({ tone, title, children, action, className = "" }: AlertProps) {
  const t = TONE[tone];
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={`flex items-start gap-3 rounded-control border px-4 py-3 text-sm text-ink ${t.box} ${className}`}
    >
      <t.Icon className={`mt-0.5 h-4 w-4 flex-shrink-0 ${t.icon}`} aria-hidden="true" />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={title ? "mt-0.5 text-ink-2" : ""}>{children}</div> : null}
      </div>
      {action ? <div className="flex-shrink-0">{action}</div> : null}
    </div>
  );
}
