import type { HTMLAttributes } from "react";

/** White surface with a hairline border and a soft shadow: the container for every section, widget and table. */
export function Card({ className = "", ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={`rounded-card border border-line bg-surface p-5 shadow-sm ${className}`} {...rest} />;
}
