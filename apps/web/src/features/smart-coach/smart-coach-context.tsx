"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useStationFeed } from "./use-station-feed";

type Feed = ReturnType<typeof useStationFeed>;

const SmartCoachContext = createContext<Feed | null>(null);

/** One station feed (snapshot + realtime) for every Smart Coach page, so switching pages never drops the subscription. */
export function SmartCoachProvider({ children }: { children: ReactNode }) {
  const feed = useStationFeed();
  return <SmartCoachContext.Provider value={feed}>{children}</SmartCoachContext.Provider>;
}

export function useSmartCoach(): Feed {
  const feed = useContext(SmartCoachContext);
  if (!feed) throw new Error("useSmartCoach must be used inside SmartCoachProvider");
  return feed;
}
