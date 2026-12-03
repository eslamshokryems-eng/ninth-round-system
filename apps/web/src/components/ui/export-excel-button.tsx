"use client";

import { useRef, useState } from "react";
import { FileSpreadsheet } from "./icons";
import { useToast } from "./toast";
import { downloadTypedExcel, exportFileName, type ExportColumn } from "../../lib/export-xlsx";
import { todayIso } from "../../lib/dates";

export interface ExportExcelButtonProps<T> {
  /** Page name used in the file name and sheet name, e.g. "Members" -> Members_2026-12-03.xlsx */
  page: string;
  columns: ExportColumn<T>[];
  /** Fetches EVERY row matching the current filters (not just the visible page). Throw or return an Error message to fail. */
  fetchRows: () => Promise<T[] | { error: string }>;
  disabled?: boolean;
}

/** The export action on its own (spinner state, double-click guard, toasts), for the button below or a menu item. */
export function useExcelExport<T>({ page, columns, fetchRows }: Omit<ExportExcelButtonProps<T>, "disabled">) {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const toast = useToast();

  async function run() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      const result = await fetchRows();
      if (!Array.isArray(result)) { toast.show(`Export failed: ${result.error}`, "error"); return; }
      if (result.length === 0) { toast.show("Nothing to export for the current filters.", "info"); return; }
      const file = exportFileName(page, todayIso());
      downloadTypedExcel(file, page, columns, result);
      toast.show(`Exported ${result.length} row${result.length === 1 ? "" : "s"} to ${file}.`, "success");
    } catch (e) {
      toast.show(`Export failed: ${e instanceof Error ? e.message : "unexpected error"}`, "error");
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  return { run, busy };
}

/**
 * Icon-only "Export to Excel" button for table toolbars. Shows a spinner while the file is prepared, a success toast
 * with the row count, or an error toast. A second click while one export is running is ignored.
 */
export function ExportExcelButton<T>({ disabled, exporter, ...props }: ExportExcelButtonProps<T> & { exporter?: { run: () => Promise<void>; busy: boolean } }) {
  const own = useExcelExport(props);
  const { run, busy } = exporter ?? own;
  const isDisabled = Boolean(disabled) || busy;
  return (
    <span className="group relative inline-flex">
      <button
        type="button"
        onClick={() => void run()}
        disabled={isDisabled}
        aria-busy={busy || undefined}
        aria-label="Export to Excel"
        data-testid="export-excel"
        className="inline-flex h-10 w-10 items-center justify-center rounded-control border border-line-strong bg-surface text-ink-2 shadow-xs transition-colors hover:bg-surface-subtle hover:text-ink focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? (
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />
        ) : (
          <FileSpreadsheet className="h-[18px] w-[18px]" aria-hidden="true" />
        )}
      </button>
      <span role="tooltip"
        className="pointer-events-none absolute right-0 top-full z-30 mt-1.5 whitespace-nowrap rounded-control bg-ink px-2 py-1 text-xs font-medium text-white opacity-0 shadow-md transition-opacity group-hover:opacity-100 group-focus-within:opacity-100">
        {busy ? "Preparing file…" : "Export to Excel"}
      </span>
    </span>
  );
}
