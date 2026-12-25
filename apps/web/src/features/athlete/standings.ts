import type { ChallengeLeaderboardEntry, ChallengeListItem } from "@9thround/challenges";
import { copy } from "./copy";

/** How a competition is measured; everything needed to write a result in words. */
export type Measure = Pick<ChallengeListItem, "measurementType" | "measurementUnit" | "scoringDirection">;

const SECONDS = new Set(["s", "sec", "secs", "second", "seconds"]);
const inSeconds = (m: Measure) => m.measurementType === "TIME" && SECONDS.has(m.measurementUnit.trim().toLowerCase());
/** Avoids 0.30000000000000004. */
const tidy = (n: number) => Number(n.toFixed(2));

function clock(totalSeconds: number): string {
  const total = tidy(totalSeconds);
  const minutes = Math.floor(total / 60);
  const [whole = "0", fraction] = String(tidy(total - minutes * 60)).split(".");
  return `${minutes}:${whole.padStart(2, "0")}${fraction ? `.${fraction}` : ""}`;
}

/** "41 reps"; a time stored in seconds reads as m:ss. */
export function formatResult(value: number, measure: Measure): string {
  return inSeconds(measure) ? clock(value) : `${tidy(value)} ${measure.measurementUnit}`;
}

/** "Fastest time wins". */
export function scoringWords({ measurementType, measurementUnit, scoringDirection }: Measure): string {
  const higher = scoringDirection === "HIGHER_IS_BETTER";
  if (measurementType === "TIME") return higher ? copy.scoring.longest : copy.scoring.fastest;
  if (measurementType === "COUNT") return higher ? copy.scoring.most(measurementUnit) : copy.scoring.fewest(measurementUnit);
  return higher ? copy.scoring.highest(measurementUnit) : copy.scoring.lowest(measurementUnit);
}

function gapAmount(gap: number, measure: Measure): string | null {
  const higher = measure.scoringDirection === "HIGHER_IS_BETTER";
  const unit = measure.measurementUnit;
  if (measure.measurementType === "TIME") {
    // Another time unit could mean anything (minutes? m:ss typed as a number?), so say nothing.
    if (!inSeconds(measure)) return null;
    const amount = gap < 60 ? copy.seconds(gap) : clock(gap);
    return higher ? copy.amountLonger(amount) : copy.amountFaster(amount);
  }
  if (measure.measurementType === "COUNT") {
    if (!Number.isInteger(gap)) return null;
    const word = gap === 1 && /[^s]s$/i.test(unit) ? unit.slice(0, -1) : unit;
    return higher ? copy.amountMore(gap, word) : copy.amountFewer(gap, word);
  }
  return higher ? copy.amountMore(gap, unit) : copy.amountLess(`${gap} ${unit}`);
}

/**
 * How far the member is from the next better result: "Three more reps and you
 * are level with 3rd." Matching a result means LEVEL, since equal values share
 * a rank. Null when there is nothing safe to say.
 */
export function gapSentence(entries: readonly ChallengeLeaderboardEntry[], profileId: string, measure: Measure): string | null {
  const own = entries.find((e) => e.participantProfileId === profileId);
  if (!own) return null;
  const higher = measure.scoringDirection === "HIGHER_IS_BETTER";
  const lead = (e: ChallengeLeaderboardEntry) => (higher ? e.resultValue - own.resultValue : own.resultValue - e.resultValue);
  const better = entries.filter((e) => lead(e) > 0).sort((a, b) => lead(a) - lead(b))[0];
  if (!better) {
    if (own.overallRank !== 1) return null;
    return entries.some((e) => e !== own && e.resultValue === own.resultValue) ? copy.gap.sharedTop : copy.gap.top;
  }
  const amount = gapAmount(tidy(lead(better)), measure);
  return amount ? copy.gap.more(amount, better.overallRank) : null;
}

/** The member with up to `each` rows on both sides. Empty when the member is not listed. */
export function aroundMember<T extends { participantProfileId: string }>(rows: readonly T[], profileId: string, each: number): T[] {
  const at = rows.findIndex((row) => row.participantProfileId === profileId);
  return at === -1 ? [] : rows.slice(Math.max(0, at - each), at + each + 1);
}

/** The first three rows ranked 3rd or better. Styled by rank, so a tie stands level. */
export function podium<T extends { rank: number }>(rows: readonly T[]): T[] {
  return rows.filter((row) => row.rank <= 3).slice(0, 3);
}
