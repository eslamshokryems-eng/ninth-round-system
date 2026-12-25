"use client";

import { ChevronLeft, ChevronRight } from "./icons";

export interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  noun?: string;
}

/** "Showing 1–10 of 24" with previous / page numbers / next. Hidden when everything fits on one page. */
export function Pagination({ page, pageSize, total, onPage, noun = "results" }: PaginationProps) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  const nums = Array.from({ length: pages }, (_, i) => i + 1).filter((n) => n === 1 || n === pages || Math.abs(n - page) <= 1);
  const btn = "flex h-8 min-w-8 items-center justify-center rounded-control px-2 text-13 font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40";
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-5 py-3">
      <p className="text-13 text-muted">
        Showing <span className="font-medium text-ink">{from}–{to}</span> of <span className="font-medium text-ink">{total}</span> {noun}
      </p>
      {pages > 1 ? (
        <nav className="flex items-center gap-1" aria-label="Pagination">
          <button type="button" className={`${btn} text-ink-2 hover:bg-subtle`} onClick={() => onPage(page - 1)} disabled={page === 1} aria-label="Previous page">
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          {nums.map((n, i) => (
            <span key={n} className="flex items-center">
              {i > 0 && n - (nums[i - 1] ?? n) > 1 ? <span className="px-1 text-muted">…</span> : null}
              <button type="button" aria-current={n === page ? "page" : undefined} onClick={() => onPage(n)}
                className={`${btn} ${n === page ? "bg-solid text-white" : "text-ink-2 hover:bg-subtle"}`}>{n}</button>
            </span>
          ))}
          <button type="button" className={`${btn} text-ink-2 hover:bg-subtle`} onClick={() => onPage(page + 1)} disabled={page === pages} aria-label="Next page">
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </nav>
      ) : null}
    </div>
  );
}
