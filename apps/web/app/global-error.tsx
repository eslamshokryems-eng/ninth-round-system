"use client";

/**
 * A custom global error boundary (App Router's special file for this) —
 * same rationale as not-found.tsx: avoids Next's own built-in default,
 * which is broken under this monorepo's install (see next.config.mjs).
 */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body className="flex h-screen items-center justify-center bg-[#F4F6F8] text-center font-sans text-[#17212B]">
        <div>
          <p className="text-2xl font-semibold">Something went wrong</p>
          <button type="button" onClick={reset} className="mt-3 rounded-[8px] bg-[#D92731] px-4 py-2 text-sm font-semibold text-white hover:bg-[#BC1F28]">
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
