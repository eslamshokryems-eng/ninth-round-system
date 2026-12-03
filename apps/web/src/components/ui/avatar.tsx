/** Initials avatar (no photos stored for staff). */
export function Avatar({ name, size = "md" }: { name: string | null | undefined; size?: "sm" | "md" }) {
  const initials = (name ?? "?").trim().split(/\s+/).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join("") || "?";
  return (
    <span aria-hidden="true"
      className={`flex flex-shrink-0 items-center justify-center rounded-pill bg-ink font-semibold text-white ${size === "sm" ? "h-7 w-7 text-2xs" : "h-9 w-9 text-xs"}`}>
      {initials}
    </span>
  );
}
