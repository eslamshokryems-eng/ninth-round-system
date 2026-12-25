import { describe, expect, it } from "vitest";
import type { ChallengeLeaderboardEntry, ChallengeListItem, ChallengeParticipantRow, ChallengeResultRow } from "@9thround/challenges";
import { day, ordinal } from "./copy";
import { ownStanding, resolveNextMove, type NextMoveInput } from "./next-move";
import { roundState, segmentFills } from "./rounds";
import { aroundMember, formatResult, gapSentence, podium, scoringWords, type Measure } from "./standings";

const ME = "me";
const challenge = (id: string, over: Partial<ChallengeListItem> = {}): ChallengeListItem => ({
  id, seasonId: "s1", title: id, description: null, category: "strength", programType: "ninth_round", scope: "BRANCH", branchId: "b1",
  status: "active", measurementType: "COUNT", measurementUnit: "reps", scoringDirection: "HIGHER_IS_BETTER", weight: 1,
  registrationStartAt: "2027-01-01T00:00:00Z", registrationEndAt: "2027-01-10T00:00:00Z",
  startsAt: "2027-01-05T00:00:00Z", endsAt: "2027-01-31T00:00:00Z", createdBy: null, ...over,
});
const entry = (challengeId: string, status: ChallengeParticipantRow["status"] = "approved"): ChallengeParticipantRow => ({
  id: `p-${challengeId}`, challengeId, participantProfileId: ME, branchId: "b1", status, eligibilityResult: status === "approved",
  eligibilityReason: null, designatedCoachId: null, displayName: "Iron Fist", requestedAt: "2027-01-02T00:00:00Z",
});
const result = (challengeId: string, status: ChallengeResultRow["status"], over: Partial<ChallengeResultRow> = {}): ChallengeResultRow => ({
  id: `r-${challengeId}-${status}`, challengeId, challengeTitle: challengeId, participantProfileId: ME, displayName: "Iron Fist",
  enteredByProfileId: "coach", resultValue: 41, measurementUnit: "reps", performedAt: "2027-01-06T00:00:00Z", status,
  correctsResultId: null, supersededByResultId: null, createdAt: "2027-01-06T00:00:00Z", ...over,
});
const move = (over: Partial<NextMoveInput>) =>
  resolveNextMove({ fightName: "Iron Fist", challenges: [], participations: [], results: [], joinable: [], ...over });

describe("resolveNextMove, one per row", () => {
  it("1 no fight name comes before everything", () => {
    expect(move({ fightName: null, challenges: [challenge("a")], participations: [entry("a")], results: [result("a", "rejected")] })).toEqual({ kind: "name" });
  });
  it("2 a result that was not approved", () => {
    expect(move({ challenges: [challenge("a")], participations: [entry("a")], results: [result("a", "rejected")] })).toMatchObject({ kind: "rejected", challenge: { id: "a" } });
  });
  it("3 joined, running, no result", () => {
    expect(move({ challenges: [challenge("a")], participations: [entry("a")] })).toMatchObject({ kind: "findCoach", challenge: { id: "a" } });
  });
  it("4 a result in review", () => {
    expect(move({ challenges: [challenge("a")], participations: [entry("a")], results: [result("a", "pending")] })).toMatchObject({ kind: "waiting" });
  });
  it("5 an approved result", () => {
    expect(move({ challenges: [challenge("a")], participations: [entry("a")], results: [result("a", "approved")] })).toMatchObject({ kind: "ranked", result: { resultValue: 41 } });
  });
  it("6 joined, not started", () => {
    for (const status of ["published", "registration_open"] as const) {
      expect(move({ challenges: [challenge("a", { status })], participations: [entry("a")] })).toMatchObject({ kind: "upcoming" });
    }
  });
  it("7 the joinable one closing soonest", () => {
    const joinable = [challenge("late", { registrationEndAt: "2027-01-20T00:00:00Z" }), challenge("soon")];
    expect(move({ challenges: joinable, joinable })).toMatchObject({ kind: "join", challenge: { id: "soon" }, alsoOpen: 1 });
  });
  it("8 nothing to do", () => {
    expect(move({})).toEqual({ kind: "none" });
  });
});

describe("resolveNextMove, between rows", () => {
  const two = [challenge("a"), challenge("b", { endsAt: "2027-01-20T00:00:00Z" })];
  const both = [entry("a"), entry("b")];
  it("a refused result beats a competition with no result yet", () => {
    expect(move({ challenges: two, participations: both, results: [result("a", "rejected")] })).toMatchObject({ kind: "rejected", challenge: { id: "a" }, more: 1 });
  });
  it("no result yet beats one in review, which beats an approved one", () => {
    expect(move({ challenges: two, participations: both, results: [result("b", "pending")] })).toMatchObject({ kind: "findCoach", challenge: { id: "a" } });
    expect(move({ challenges: two, participations: both, results: [result("a", "pending"), result("b", "approved")] })).toMatchObject({ kind: "waiting", challenge: { id: "a" } });
  });
  it("an approved result beats one that has not started, and still says something is open to join", () => {
    const challenges = [challenge("a"), challenge("b", { status: "registration_open" })];
    expect(move({ challenges, participations: both, results: [result("a", "approved")], joinable: [challenge("c")] })).toMatchObject({ kind: "ranked", more: 1, alsoOpen: 1 });
  });
  it("not started beats joining another", () => {
    expect(move({ challenges: [challenge("a", { status: "published" })], participations: [entry("a")], joinable: [challenge("c")] })).toMatchObject({ kind: "upcoming", alsoOpen: 1 });
  });
  it("two of the same kind: the one ending soonest", () => {
    expect(move({ challenges: two, participations: both })).toMatchObject({ kind: "findCoach", challenge: { id: "b" }, more: 1 });
  });
  it("a refused entry is not a competition the member is in", () => {
    expect(move({ challenges: [challenge("a")], participations: [entry("a", "rejected")] })).toEqual({ kind: "none" });
  });
  it("a finished competition gives way, unless its result still needs something", () => {
    const challenges = [challenge("a", { status: "completed" })];
    const participations = [entry("a")];
    expect(move({ challenges, participations, results: [result("a", "approved")] })).toEqual({ kind: "none" });
    expect(move({ challenges, participations })).toEqual({ kind: "none" });
    expect(move({ challenges, participations, results: [result("a", "pending")] })).toMatchObject({ kind: "waiting", more: 0 });
    expect(move({ challenges, participations, results: [result("a", "rejected")] })).toMatchObject({ kind: "rejected" });
    expect(move({ challenges: [challenge("a", { status: "archived" })], participations, results: [result("a", "rejected")] })).toEqual({ kind: "none" });
  });
});

describe("ownStanding", () => {
  const later = "2027-01-07T00:00:00Z";
  it("a newer result replaces a refused one", () => {
    expect(ownStanding([result("a", "rejected"), result("a", "pending", { createdAt: later })], "a").state).toBe("waiting");
  });
  it("the approved result stands while a correction is in review or after it was refused", () => {
    for (const status of ["correction_pending", "rejected"] as const) {
      expect(ownStanding([result("a", "approved"), result("a", status, { createdAt: later, correctsResultId: "x" })], "a").state).toBe("approved");
    }
  });
  it("ignores a result that a correction replaced", () => {
    const standing = ownStanding([result("a", "approved", { supersededByResultId: "n" }), result("a", "approved", { id: "n", resultValue: 45, createdAt: later })], "a");
    expect(standing).toMatchObject({ state: "approved", result: { resultValue: 45 } });
  });
});

describe("roundState", () => {
  const from = "2027-01-01T00:00:00Z";
  const to = "2027-01-10T00:00:00Z";
  const at = (iso: string) => roundState(from, to, new Date(iso));
  it("before", () => expect(at("2026-12-31T00:00:00Z")).toMatchObject({ phase: "before", progress: 0 }));
  it("exact start", () => expect(at(from)).toMatchObject({ phase: "running", round: 1, label: "Round 1 of 9", detail: "9 days left" }));
  it("middle", () => expect(at("2027-01-05T12:00:00Z")).toMatchObject({ round: 5, progress: 0.5, detail: "5 days left" }));
  it("last moment", () => expect(at("2027-01-09T23:59:59Z")).toMatchObject({ round: 9, detail: "1 day left" }));
  it("exact end and after", () => {
    expect(at(to)).toMatchObject({ phase: "after", progress: 1, label: "Final bell" });
    expect(at("2027-02-01T00:00:00Z").phase).toBe("after");
  });
  it("equal dates never divide by zero", () => {
    expect(roundState(from, from, new Date(from))).toMatchObject({ phase: "after", progress: 1 });
    expect(roundState(from, from, new Date("2026-12-01T00:00:00Z")).phase).toBe("before");
  });
  it("fills segments up to now", () => {
    expect(segmentFills(0.5)).toEqual([1, 1, 1, 1, 0.5, 0, 0, 0, 0]);
    expect(segmentFills(1)).toEqual(Array(9).fill(1));
  });
});

describe("standings", () => {
  const reps: Measure = { measurementType: "COUNT", measurementUnit: "reps", scoringDirection: "HIGHER_IS_BETTER" };
  const time: Measure = { measurementType: "TIME", measurementUnit: "seconds", scoringDirection: "LOWER_IS_BETTER" };
  const kilos: Measure = { measurementType: "NUMERIC", measurementUnit: "kg", scoringDirection: "HIGHER_IS_BETTER" };
  const board = (...rows: [string, number, number][]): ChallengeLeaderboardEntry[] =>
    rows.map(([participantProfileId, resultValue, overallRank]) => ({
      resultId: participantProfileId, challengeId: "a", participantProfileId, branchId: null, displayName: participantProfileId, resultValue, overallRank, branchRank: overallRank, points: null,
    }));

  it("names the gap to the next better result, as level", () => {
    expect(gapSentence(board(["x", 52, 1], ["y", 47, 2], ["z", 44, 3], [ME, 41, 4]), ME, reps)).toBe("Three more reps and you are level with 3rd.");
    expect(gapSentence(board(["x", 42, 1], [ME, 41, 2]), ME, reps)).toBe("One more rep and you are level with 1st.");
    expect(gapSentence(board(["x", 60, 1], [ME, 41, 2]), ME, reps)).toBe("19 more reps and you are level with 1st.");
  });
  it("looks past a tie to the next better result", () => {
    expect(gapSentence(board(["x", 52, 1], ["y", 41, 2], [ME, 41, 2]), ME, reps)).toBe("11 more reps and you are level with 1st.");
  });
  it("respects lower is better", () => {
    expect(gapSentence(board(["x", 200, 1], [ME, 212, 2]), ME, time)).toBe("12 seconds faster and you are level with 1st.");
    expect(gapSentence(board(["x", 100, 1], [ME, 165, 2]), ME, time)).toBe("1:05 faster and you are level with 1st.");
  });
  it("handles decimals and the top", () => {
    expect(gapSentence(board(["x", 100.3, 1], [ME, 100, 2]), ME, kilos)).toBe("0.3 more kg and you are level with 1st.");
    expect(gapSentence(board([ME, 52, 1], ["x", 40, 2]), ME, reps)).toBe("You hold the top spot.");
    expect(gapSentence(board([ME, 52, 1], ["x", 52, 1]), ME, reps)).toBe("You share the top spot.");
  });
  it("says nothing when unsure", () => {
    expect(gapSentence(board(["x", 3, 1], [ME, 4, 2]), ME, { ...time, measurementUnit: "minutes" })).toBeNull();
    expect(gapSentence(board(["x", 52, 1]), ME, reps)).toBeNull();
  });
  it("formats results and scoring", () => {
    expect(formatResult(222, time)).toBe("3:42");
    expect(formatResult(61.5, time)).toBe("1:01.5");
    expect(formatResult(9, time)).toBe("0:09");
    expect(formatResult(4, { ...time, measurementUnit: "minutes" })).toBe("4 minutes");
    expect(formatResult(41, reps)).toBe("41 reps");
    expect(scoringWords(time)).toBe("Fastest time wins");
    expect(scoringWords(reps)).toBe("Most reps wins");
    expect(scoringWords(kilos)).toBe("Highest result wins, in kg");
  });
  it("finds the member's neighbours and the podium", () => {
    const rows = ["a", "b", "c", ME, "d"].map((participantProfileId, i) => ({ participantProfileId, rank: i + 1 }));
    expect(aroundMember(rows, ME, 1).map((r) => r.participantProfileId)).toEqual(["c", ME, "d"]);
    expect(aroundMember(rows, "nobody", 1)).toEqual([]);
    expect(aroundMember(rows, "a", 2)).toHaveLength(3);
    expect(podium([{ rank: 1 }, { rank: 1 }, { rank: 3 }, { rank: 3 }])).toHaveLength(3);
    expect(podium([{ rank: 1 }])).toHaveLength(1);
  });
});

describe("words", () => {
  it("ordinals", () => expect([1, 2, 3, 4, 11, 12, 13, 21, 102, 111].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "102nd", "111th"]));
  it("dates show the year only when it differs", () => {
    expect(day("2027-01-05T12:00:00Z", new Date("2027-03-01"))).toBe("5 January");
    expect(day("2027-01-05T12:00:00Z", new Date("2026-12-25"))).toBe("5 January 2027");
  });
});
