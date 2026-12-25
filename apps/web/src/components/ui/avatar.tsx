const SIZE = { sm: "h-7 w-7 text-2xs", md: "h-9 w-9 text-xs", lg: "h-20 w-20 text-xl" };

/** A person's photo, or their initials when there is none (staff have no photos). */
export function Avatar({ name, photo, size = "md" }: { name: string | null | undefined; photo?: string | null; size?: keyof typeof SIZE }) {
  if (photo) {
    // A small data URL: nothing for next/image to optimise.
    return <img src={photo} alt="" className={`flex-shrink-0 rounded-pill object-cover ${SIZE[size]}`} />;
  }
  const initials = (name ?? "?").trim().split(/\s+/).slice(0, 2).map((p) => p.charAt(0).toUpperCase()).join("") || "?";
  return (
    <span aria-hidden="true"
      className={`flex flex-shrink-0 items-center justify-center rounded-pill bg-ink font-semibold text-white ${SIZE[size]}`}>
      {initials}
    </span>
  );
}
