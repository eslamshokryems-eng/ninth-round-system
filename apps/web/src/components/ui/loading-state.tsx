/** Spinner in the brand color. */
export function Spinner({ className = "h-5 w-5" }: { className?: string }) {
  return <span className={`inline-block animate-spin rounded-full border-2 border-brand border-t-transparent ${className}`} aria-hidden="true" />;
}

/** Inline "loading" line for sections without a skeleton: spinner + text, announced to screen readers. */
export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return (
    <p role="status" className="flex items-center gap-2 py-2 text-sm text-muted">
      <Spinner className="h-4 w-4" />
      {label}
    </p>
  );
}

/** Full-height centered spinner for whole-screen waits (auth hydration, device check). */
export function FullScreenSpinner() {
  return (
    <div className="flex h-screen items-center justify-center bg-bg" role="status" aria-label="Loading">
      <Spinner className="h-8 w-8" />
    </div>
  );
}
