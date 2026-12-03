import type { HTMLAttributes, ReactNode, TableHTMLAttributes, TdHTMLAttributes, ThHTMLAttributes } from "react";

/**
 * Shared data-table building blocks. Existing tables get the same look through the `ui-table` class (globals.css);
 * new tables can use these components. Wide tables scroll sideways inside their card instead of the page.
 */
export function Table({ className = "", children, ...rest }: TableHTMLAttributes<HTMLTableElement> & { children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className={`ui-table ${className}`} {...rest}>
        {children}
      </table>
    </div>
  );
}

export function TH({ className = "", numeric, ...rest }: ThHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return <th className={`px-4 py-3 text-left ${numeric ? "num" : ""} ${className}`} {...rest} />;
}

export function TD({ className = "", numeric, ...rest }: TdHTMLAttributes<HTMLTableCellElement> & { numeric?: boolean }) {
  return <td className={`border-t border-line px-4 py-3.5 ${numeric ? "num" : ""} ${className}`} {...rest} />;
}

/** Card that holds a table edge to edge, with an optional title row. */
export function TableCard({ title, action, children, className = "", ...rest }: HTMLAttributes<HTMLDivElement> & { title?: string; action?: ReactNode }) {
  return (
    <div className={`overflow-hidden rounded-card border border-line bg-surface shadow-sm ${className}`} {...rest}>
      {title || action ? (
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          {title ? <h2 className="text-base font-semibold text-ink">{title}</h2> : <span />}
          {action}
        </div>
      ) : null}
      {children}
    </div>
  );
}
