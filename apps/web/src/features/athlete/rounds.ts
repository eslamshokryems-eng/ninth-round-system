import { copy, day } from "./copy";

export const ROUNDS = 9;
const DAY_MS = 86_400_000;

export interface RoundState {
  phase: "before" | "running" | "after";
  /** 0 to 1 of the run that has passed. */
  progress: number;
  /** 1 to 9. */
  round: number;
  label: string;
  /** "17 days left"; empty before and after the run. */
  detail: string;
}

/** Where a competition is in its run, in nine equal rounds. This is TIME passed, not the member's effort. */
export function roundState(startsAt: string, endsAt: string, now: Date): RoundState {
  const start = new Date(startsAt).getTime();
  const end = new Date(endsAt).getTime();
  const at = now.getTime();
  if (at < start) return { phase: "before", progress: 0, round: 1, label: copy.round.before(day(startsAt, now)), detail: "" };
  if (at >= end) return { phase: "after", progress: 1, round: ROUNDS, label: copy.round.after, detail: "" };
  const progress = (at - start) / (end - start);
  const round = Math.min(ROUNDS, Math.floor(progress * ROUNDS) + 1);
  return { phase: "running", progress, round, label: copy.round.label(round), detail: copy.round.daysLeft(Math.ceil((end - at) / DAY_MS)) };
}

/** How full each of the nine segments is, 0 to 1. */
export function segmentFills(progress: number): number[] {
  return Array.from({ length: ROUNDS }, (_, i) => Math.min(1, Math.max(0, progress * ROUNDS - i)));
}
