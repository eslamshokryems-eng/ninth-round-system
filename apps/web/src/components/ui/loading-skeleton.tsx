/** Shared skeleton primitives: shape-matching placeholders for KPI rows and tables while data loads. */

export function SkeletonCard() {
  return (
    <div className="animate-pulse rounded-card border border-line bg-surface p-5 shadow-sm">
      <div className="h-3 w-20 rounded bg-subtle" />
      <div className="mt-3 h-7 w-16 rounded bg-subtle" />
      <div className="mt-2 h-2.5 w-24 rounded bg-surface-subtle" />
    </div>
  );
}

export function SkeletonCardRow({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, index) => (
        <SkeletonCard key={index} />
      ))}
    </div>
  );
}

export function SkeletonRow({ columns = 4 }: { columns?: number }) {
  return (
    <tr className="animate-pulse border-t border-line">
      {Array.from({ length: columns }).map((_, index) => (
        <td key={index} className="px-4 py-3.5">
          <div className="h-3 w-full max-w-[8rem] rounded bg-subtle" />
        </td>
      ))}
    </tr>
  );
}

export function SkeletonTable({ rows = 5, columns = 4 }: { rows?: number; columns?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, index) => (
        <SkeletonRow key={index} columns={columns} />
      ))}
    </>
  );
}
