import * as XLSX from "xlsx";

export interface ExportSheet {
  name: string;
  rows: Record<string, string | number>[];
}

/** Client-side .xlsx generation — no server round-trip, nothing leaves the browser except the download itself. Sheet names are truncated to Excel's 31-character limit. */
export function exportToExcel(filename: string, sheets: ExportSheet[]): void {
  const workbook = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const worksheet = XLSX.utils.json_to_sheet(sheet.rows);
    XLSX.utils.book_append_sheet(workbook, worksheet, sheet.name.slice(0, 31));
  }
  XLSX.writeFile(workbook, filename);
}

/** Same client-side approach as exportToExcel, one sheet's worth as plain .csv — reuses the same `xlsx` dependency rather than adding a new one. */
export function exportToCsv(filename: string, rows: Record<string, string | number>[]): void {
  const worksheet = XLSX.utils.json_to_sheet(rows);
  const csv = XLSX.utils.sheet_to_csv(worksheet);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** One column of a typed export: how to read the value from a row and how Excel should treat it. */
export interface ExportColumn<T> {
  header: string;
  value: (row: T) => string | number | null | undefined;
  /** "date" = an ISO yyyy-mm-dd string written as a real Excel date (dd/mm/yyyy); "money" = number with 2 decimals; "int" = whole number. */
  type?: "text" | "date" | "money" | "int";
  width?: number;
}

const EXCEL_EPOCH = Date.UTC(1899, 11, 30);
/** yyyy-mm-dd -> Excel date serial, computed in UTC so the day never shifts with the browser's time zone. */
function excelDateSerial(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return null;
  return (Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - EXCEL_EPOCH) / 86400000;
}

/**
 * Builds a typed .xlsx workbook (one sheet): dates are real Excel dates shown as dd/mm/yyyy, amounts are numbers,
 * the header row gets an AutoFilter and each column a sensible width. Text is written as UTF-8, so Arabic names stay Arabic.
 */
export function buildTypedWorkbook<T>(sheetName: string, columns: ExportColumn<T>[], rows: T[]): XLSX.WorkBook {
  const ws: XLSX.WorkSheet = {};
  columns.forEach((c, ci) => { ws[XLSX.utils.encode_cell({ r: 0, c: ci })] = { t: "s", v: c.header }; });
  rows.forEach((row, ri) => {
    columns.forEach((c, ci) => {
      const raw = c.value(row);
      const ref = XLSX.utils.encode_cell({ r: ri + 1, c: ci });
      if (raw === null || raw === undefined || raw === "") return;
      if (c.type === "date" && typeof raw === "string") {
        const serial = excelDateSerial(raw);
        ws[ref] = serial === null ? { t: "s", v: raw } : { t: "n", v: serial, z: "dd/mm/yyyy" };
      } else if ((c.type === "money" || c.type === "int") && typeof raw === "number" && Number.isFinite(raw)) {
        ws[ref] = { t: "n", v: raw, z: c.type === "money" ? "#,##0.00" : "0" };
      } else {
        ws[ref] = { t: "s", v: String(raw) };
      }
    });
  });
  const range = { s: { r: 0, c: 0 }, e: { r: Math.max(rows.length, 1), c: Math.max(columns.length - 1, 0) } };
  ws["!ref"] = XLSX.utils.encode_range(range);
  ws["!autofilter"] = { ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: rows.length, c: columns.length - 1 } }) };
  ws["!cols"] = columns.map((c) => ({ wch: c.width ?? (c.type === "date" ? 12 : c.type === "money" ? 14 : Math.max(12, c.header.length + 2)) }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  return wb;
}

/** "Members" + 2026-12-03 -> "Members_2026-12-03.xlsx" */
export function exportFileName(page: string, isoDate: string): string {
  return `${page.replace(/[^A-Za-z0-9]+/g, "_")}_${isoDate}.xlsx`;
}

/** Writes the typed workbook and starts the browser download. */
export function downloadTypedExcel<T>(fileName: string, sheetName: string, columns: ExportColumn<T>[], rows: T[]): void {
  XLSX.writeFile(buildTypedWorkbook(sheetName, columns, rows), fileName, { compression: true });
}
