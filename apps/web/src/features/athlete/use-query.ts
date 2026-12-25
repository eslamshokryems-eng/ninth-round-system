import { useCallback, useEffect, useRef, useSyncExternalStore } from "react";
import type { Result } from "@9thround/shared-kernel";

export interface Query<T> {
  /** The last answer. Kept when a later refresh fails, so the screen never goes blank. */
  data: T | undefined;
  /** When `data` was read. Null while there is none. */
  updatedAt: Date | null;
  /** The latest attempt failed, or is taking too long. With `data` still set, what is shown is the last update. */
  failed: boolean;
  reload: () => Promise<void>;
}

interface Entry {
  data: unknown;
  updatedAt: Date | null;
  failed: boolean;
}

/** Every read of the member area: what came back, and what to read again (coming back to the app, "Try again", after joining). */
export interface QueryGroup {
  entries: Map<string, Entry>;
  /** The reads on screen now, with their keys. */
  mounted: Map<() => Promise<void>, string>;
  listeners: Set<() => void>;
  /** Counts attempts, so an older answer never replaces a newer one. */
  attempts: number;
  settled: Map<string, number>;
}

/** With an answer already on screen, a refresh slower than this counts as failed until it arrives. */
export const SLOW_REFRESH_MS = 8000;

export function createQueryGroup(): QueryGroup {
  return { entries: new Map(), mounted: new Map(), listeners: new Set(), attempts: 0, settled: new Map() };
}

export const isOld = (query: Pick<Query<unknown>, "data" | "failed">) => query.failed && query.data !== undefined;

/** Something on screen could not be refreshed. */
export function hasOldData(group: QueryGroup): boolean {
  return [...group.mounted.values()].some((key) => {
    const entry = group.entries.get(key);
    return entry !== undefined && isOld(entry);
  });
}

const notify = (group: QueryGroup) => group.listeners.forEach((listener) => listener());

/**
 * One read. A failure keeps the last answer and marks it, and the mark stays until a read succeeds:
 * leaving the screen and coming back does not make old data look new.
 */
export async function load<T>(group: QueryGroup, key: string, run: () => Promise<Result<T>>): Promise<void> {
  const attempt = ++group.attempts;
  const isOutdated = () => attempt < (group.settled.get(key) ?? 0);
  const put = (entry: Entry) => {
    group.entries.set(key, entry);
    notify(group);
  };
  const fail = () => {
    const last = group.entries.get(key);
    put({ data: last?.data, updatedAt: last?.updatedAt ?? null, failed: true });
  };

  const slow = group.entries.get(key)?.updatedAt ? setTimeout(() => { if (!isOutdated()) fail(); }, SLOW_REFRESH_MS) : undefined;
  const result = await run().catch(() => null);
  clearTimeout(slow);
  if (isOutdated()) return;
  group.settled.set(key, attempt);
  if (result?.isOk) put({ data: result.value, updatedAt: new Date(), failed: false });
  else fail();
}

export function useGroupValue<V>(group: QueryGroup, read: () => V): V {
  const subscribe = useCallback(
    (listener: () => void) => {
      group.listeners.add(listener);
      return () => void group.listeners.delete(listener);
    },
    [group],
  );
  return useSyncExternalStore(subscribe, read, read);
}

/**
 * One read, on its own: a failure here never hides another query's answer.
 * `key` null means "not needed yet". Changing the key starts over.
 */
export function useQuery<T>(group: QueryGroup, key: string | null, run: () => Promise<Result<T>>): Query<T> {
  const latest = useRef(run);
  latest.current = run;

  const reload = useCallback(async () => {
    if (key !== null) await load(group, key, () => latest.current());
  }, [group, key]);

  useEffect(() => {
    if (key === null) return;
    group.mounted.set(reload, key);
    void reload();
    notify(group);
    return () => {
      group.mounted.delete(reload);
      notify(group);
    };
  }, [group, key, reload]);

  const entry = useGroupValue(group, () => (key === null ? undefined : group.entries.get(key)));
  return { data: entry?.data as T | undefined, updatedAt: entry?.updatedAt ?? null, failed: entry?.failed ?? false, reload };
}
