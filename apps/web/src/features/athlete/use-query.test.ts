import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { domainError, err, ok, type Result } from "@9thround/shared-kernel";
import { moment } from "./copy";
import { seasonRows } from "./standings-view";
import { createQueryGroup, hasOldData, load, SLOW_REFRESH_MS } from "./use-query";

const down = async () => err(domainError("DOWN", "down"));
/** A read that answers when told to. */
function pending<T>() {
  let answer: (value: Result<T>) => void = () => {};
  const read = new Promise<Result<T>>((resolve) => { answer = resolve; });
  return { run: () => read, answer };
}

describe("load", () => {
  beforeEach(() => void vi.useFakeTimers({ now: new Date(2026, 0, 5, 14, 5) }));
  afterEach(() => void vi.useRealTimers());

  it("keeps the last answer and its time when a refresh fails, until one succeeds", async () => {
    const group = createQueryGroup();
    group.mounted.set(async () => {}, "board");
    await load(group, "board", async () => ok("first"));
    const readAt = new Date();
    expect(hasOldData(group)).toBe(false);

    vi.advanceTimersByTime(60_000);
    await load(group, "board", down);
    expect(group.entries.get("board")).toEqual({ data: "first", updatedAt: readAt, failed: true });
    expect(hasOldData(group)).toBe(true);

    await load(group, "board", async () => ok("second"));
    expect(group.entries.get("board")).toEqual({ data: "second", updatedAt: new Date(), failed: false });
    expect(hasOldData(group)).toBe(false);
  });

  it("treats a read that throws as failed", async () => {
    const group = createQueryGroup();
    await load(group, "board", () => Promise.reject(new Error("offline")));
    expect(group.entries.get("board")).toEqual({ data: undefined, updatedAt: null, failed: true });
  });

  it("does not call a first load that failed 'old': there is nothing to show", async () => {
    const group = createQueryGroup();
    group.mounted.set(async () => {}, "board");
    await load(group, "board", down);
    expect(hasOldData(group)).toBe(false);
  });

  it("ignores old data that is not on screen", async () => {
    const group = createQueryGroup();
    await load(group, "board", async () => ok("first"));
    await load(group, "board", down);
    expect(hasOldData(group)).toBe(false);
  });

  it("marks data as old while a refresh hangs, and clears that when it answers", async () => {
    const group = createQueryGroup();
    await load(group, "board", async () => ok("first"));
    const slow = pending<string>();
    const refresh = load(group, "board", slow.run);
    vi.advanceTimersByTime(SLOW_REFRESH_MS - 1);
    expect(group.entries.get("board")?.failed).toBe(false);
    vi.advanceTimersByTime(1);
    expect(group.entries.get("board")).toMatchObject({ data: "first", failed: true });
    slow.answer(ok("second"));
    await refresh;
    expect(group.entries.get("board")).toMatchObject({ data: "second", failed: false });
  });

  it("never lets an older answer, or its slowness, replace a newer one", async () => {
    const group = createQueryGroup();
    await load(group, "board", async () => ok("first"));
    const slow = pending<string>();
    const older = load(group, "board", slow.run);
    await load(group, "board", async () => ok("newer"));
    vi.advanceTimersByTime(SLOW_REFRESH_MS);
    expect(group.entries.get("board")).toMatchObject({ data: "newer", failed: false });
    slow.answer(ok("older"));
    await older;
    expect(group.entries.get("board")).toMatchObject({ data: "newer", failed: false });
  });
});

describe("words and numbers around old or private data", () => {
  it("gives the time alone today, and the day as well otherwise", () => {
    const now = new Date(2026, 0, 6, 9, 0);
    expect(moment(new Date(2026, 0, 6, 8, 3), now)).toBe("08:03");
    expect(moment(new Date(2026, 0, 5, 14, 5), now)).toBe("5 January, 14:05");
  });

  it("shows season points on the member's own row only, whether or not the database sends the others", () => {
    const row = (participantProfileId: string, totalPoints: number | null) => ({ seasonId: "s", participantProfileId, displayName: participantProfileId, totalPoints, rank: 1 });
    expect(seasonRows([row("me", 90), row("sent", 100), row("hidden", null)], "me").map((r) => r.value)).toEqual(["90 points", null, null]);
  });
});
