import { useCallback, useEffect, useRef, useState } from "react";
import type { Result } from "@9thround/shared-kernel";

export interface Query<T> {
  /** The last answer. Kept when a later refresh fails, so the screen never goes blank. */
  data: T | undefined;
  /** The latest attempt failed. With `data` still set, what is shown is the last update. */
  failed: boolean;
  reload: () => Promise<void>;
}

/** Joins the refreshes that the member area runs together (coming back to the app, "Try again", after joining). */
export interface QueryGroup {
  reloads: Set<() => Promise<void>>;
  cache: Map<string, unknown>;
}

/**
 * One read, on its own: a failure here never hides another query's answer.
 * `key` null means "not needed yet". Changing the key starts over.
 */
export function useQuery<T>(group: QueryGroup, key: string | null, run: () => Promise<Result<T>>): Query<T> {
  const [state, setState] = useState<{ key: string | null; data: T | undefined; failed: boolean }>({ key: null, data: undefined, failed: false });
  const latest = useRef(run);
  latest.current = run;
  const attempt = useRef(0);

  const reload = useCallback(async () => {
    if (key === null) return;
    const mine = ++attempt.current;
    const result = await latest.current().catch(() => null);
    // A newer read has started since: its answer wins.
    if (mine !== attempt.current) return;
    if (result?.isOk) {
      group.cache.set(key, result.value);
      setState({ key, data: result.value, failed: false });
    } else {
      setState({ key, data: group.cache.get(key) as T | undefined, failed: true });
    }
  }, [group, key]);

  useEffect(() => {
    void reload();
    group.reloads.add(reload);
    return () => {
      attempt.current++;
      group.reloads.delete(reload);
    };
  }, [group, reload]);

  const isCurrent = state.key === key;
  return {
    data: isCurrent ? state.data : key === null ? undefined : (group.cache.get(key) as T | undefined),
    failed: isCurrent && state.failed,
    reload,
  };
}
