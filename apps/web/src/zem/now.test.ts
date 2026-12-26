import { describe, expect, it } from "vite-plus/test";
import {
  dropFromNow,
  EMPTY_NOW,
  nowRecentKeys,
  nowRecentSlots,
  reorderNow,
  seedNow,
  touchNow,
  type NowState,
} from "./now";

const always = (key: string) => key.length > 0;
const open = (state: NowState, key: string, nowMs: number, slots = 3, eligible = always) =>
  touchNow(state, key, { nowMs, slots, eligible });

describe("Now", () => {
  it("gives recent threads the room pins leave, never fewer than two", () => {
    expect(nowRecentSlots(0)).toBe(5);
    expect(nowRecentSlots(3)).toBe(2);
    expect(nowRecentSlots(9)).toBe(2);
  });

  it("puts a newly opened thread on top and makes the longest-untouched one leave when full", () => {
    let state = open(EMPTY_NOW, "a", 1);
    state = open(state, "b", 2);
    state = open(state, "c", 3);
    expect(state.order).toEqual(["c", "b", "a"]);
    state = open(state, "d", 4);
    expect(state.order).toEqual(["d", "c", "b"]);
  });

  it("keeps the order when a thread already in Now is opened or written in again", () => {
    let state = open(open(open(EMPTY_NOW, "a", 1), "b", 2), "c", 3);
    state = open(state, "a", 10);
    expect(state.order).toEqual(["c", "b", "a"]);
    // a was touched last, so the next newcomer pushes out b instead.
    state = open(state, "d", 11);
    expect(state.order).toEqual(["d", "c", "a"]);
  });

  it("does not count threads that cannot show against the room", () => {
    const hidden = (key: string) => key !== "b";
    let state = open(EMPTY_NOW, "a", 1, 2, hidden);
    state = open(state, "b", 2, 2, hidden);
    state = open(state, "c", 3, 2, hidden);
    expect(state.order).toEqual(["c", "b", "a"]);
    expect(nowRecentKeys(state, { pinned: new Set(), slots: 2, eligible: hidden })).toEqual([
      "c",
      "a",
    ]);
  });

  it("leaves pinned threads to the pins", () => {
    const state = open(open(EMPTY_NOW, "a", 1), "b", 2);
    expect(nowRecentKeys(state, { pinned: new Set(["b"]), slots: 3, eligible: always })).toEqual([
      "a",
    ]);
  });

  it("drops a thread by hand and brings it back when the user opens it again", () => {
    let state = open(open(EMPTY_NOW, "a", 1), "b", 2);
    state = dropFromNow(state, "b");
    expect(state.order).toEqual(["a"]);
    expect(state.dropped).toEqual(["b"]);
    state = open(state, "b", 5);
    expect(state.order).toEqual(["b", "a"]);
    expect(state.dropped).toEqual([]);
  });

  it("moves a dragged row to where it was dropped", () => {
    const state = open(open(open(EMPTY_NOW, "a", 1), "b", 2), "c", 3);
    expect(reorderNow(state, "a", "c").order).toEqual(["a", "c", "b"]);
    expect(reorderNow(state, "c", "a").order).toEqual(["b", "a", "c"]);
    expect(reorderNow(state, "c", "missing")).toBe(state);
  });

  it("starts from the threads the user wrote in most recently", () => {
    const state = seedNow(
      [
        { key: "old", wroteAt: "2026-12-01T00:00:00Z" },
        { key: "none", wroteAt: null },
        { key: "new", wroteAt: "2026-12-25T00:00:00Z" },
        { key: "mid", wroteAt: "2026-12-10T00:00:00Z" },
      ],
      2,
    );
    expect(state.order).toEqual(["new", "mid"]);
  });
});
