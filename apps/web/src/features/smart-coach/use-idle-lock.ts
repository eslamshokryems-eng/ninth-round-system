"use client";

import { useEffect, useRef, useState } from "react";

const EVENTS = ["pointerdown", "keydown", "touchstart", "wheel", "scroll"] as const;
const WARN_SECONDS = 30;

/**
 * Locks a shared station after `minutes` without a touch, click or key press: `onLock` runs (the caller signs the coach
 * out). For the last 30 seconds `secondsLeft` counts down so the coach can tap to stay. Unsaved note drafts live in
 * local storage, so a lock never loses them, and nothing already saved is touched.
 */
export function useIdleLock(minutes: number | null, onLock: () => void) {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const lastActivity = useRef(Date.now());
  const lockRef = useRef(onLock);
  lockRef.current = onLock;

  useEffect(() => {
    if (!minutes || minutes <= 0) return;
    const limitMs = minutes * 60_000;
    lastActivity.current = Date.now();
    const mark = () => {
      lastActivity.current = Date.now();
      setSecondsLeft(null);
    };
    EVENTS.forEach((e) => window.addEventListener(e, mark, { passive: true }));
    const timer = window.setInterval(() => {
      const idle = Date.now() - lastActivity.current;
      if (idle >= limitMs) {
        window.clearInterval(timer);
        lockRef.current();
        return;
      }
      const left = Math.ceil((limitMs - idle) / 1000);
      setSecondsLeft(left <= WARN_SECONDS ? left : null);
    }, 1000);
    return () => {
      window.clearInterval(timer);
      EVENTS.forEach((e) => window.removeEventListener(e, mark));
    };
  }, [minutes]);

  return { secondsLeft };
}
