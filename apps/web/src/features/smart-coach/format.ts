const DEFAULT_TZ = "Africa/Cairo";

export function formatTime(iso: string | null | undefined, timeZone = DEFAULT_TZ): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone });
}

export function formatDate(iso: string | null | undefined, timeZone = DEFAULT_TZ): string {
  if (!iso) return "—";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00Z`) : new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: /^\d{4}-\d{2}-\d{2}$/.test(iso) ? "UTC" : timeZone });
}

export function formatDateTime(iso: string | null | undefined, timeZone = DEFAULT_TZ): string {
  if (!iso) return "—";
  return `${formatDate(iso, timeZone)}, ${formatTime(iso, timeZone)}`;
}

export function relativeDays(iso: string | null | undefined): string {
  if (!iso) return "never";
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

export function programLabel(p: string | null): string {
  if (!p) return "—";
  return p.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

/** "Sep 2026" for a member-since date (date-only strings are read as calendar dates). */
export function formatMonthYear(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00Z`) : new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
}
