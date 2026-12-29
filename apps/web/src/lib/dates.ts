/**
 * Calendar dates as plain "YYYY-MM-DD" strings (what the database stores), shown to staff as dd/mm/yyyy.
 * No Date-object time-zone conversion anywhere: arithmetic is done in UTC on the calendar date itself.
 */
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Arabic-Indic (٠-٩) and Persian (۰-۹) digits -> 0-9, everything else that is not a digit removed. */
export function toEnglishDigits(value: string): string {
  return value
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (c) => String(c.charCodeAt(0) - 0x06f0))
    .replace(/\D/g, "");
}

/** Today's calendar date on this device, as YYYY-MM-DD. */
export function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** Today's date in Cairo (the gym's time zone), as YYYY-MM-DD, whatever the device's time zone. */
export function cairoTodayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** true for a real calendar date (rejects 2026-02-30). */
export function isIsoDate(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y = 0, m = 0, d = 0] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return y >= 1900 && date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export function addDaysIso(iso: string, days: number): string | null {
  if (!isIsoDate(iso)) return null;
  const [y = 0, m = 1, d = 1] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** "2027-01-05" -> "05/01/2027" (anything else is returned unchanged, "—" for empty). */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/** "2027-01-05" -> "Tuesday 05 Jan 2027". */
export function formatLongDate(iso: string): string {
  if (!isIsoDate(iso)) return "";
  const [y = 0, m = 1, d = 1] = iso.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday} ${String(d).padStart(2, "0")} ${MONTHS[m - 1]} ${y}`;
}

/** A Date's LOCAL calendar date as YYYY-MM-DD (toISOString() would give the UTC date: yesterday before 02:00 in Cairo). */
export function localIso(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Date -> "02:30 PM" (English, 12-hour). */
export function formatTime(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return "—";
  const h = date.getHours();
  return `${String(h % 12 || 12).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Date -> "05/01/2027 02:30 PM". */
export function formatDateTime(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return "—";
  return `${formatDate(localIso(date))} ${formatTime(date)}`;
}

/** Date or ISO timestamp string -> "05/01/2027" in local time. Plain "YYYY-MM-DD" strings are formatted as-is. */
export function formatDay(value: Date | string | null | undefined): string {
  if (!value) return "—";
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) return formatDate(value);
  const date = typeof value === "string" ? new Date(value) : value;
  return Number.isNaN(date.getTime()) ? String(value) : formatDate(localIso(date));
}

/** "YYYY-MM-DDTHH:MM" (local, like <input type="datetime-local">) that is a real date and time. */
export function isDateTimeLocal(value: string | null | undefined): value is string {
  if (!value) return false;
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})$/.exec(value);
  return !!m && isIsoDate(m[1]) && Number(m[2]) < 24 && Number(m[3]) < 60;
}
