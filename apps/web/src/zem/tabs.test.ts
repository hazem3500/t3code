import { describe, expect, it } from "vite-plus/test";

import {
  ZEM_BUCKET_EMPTY,
  ZEM_TABS_EMPTY,
  zemBucketsSettled,
  zemBucketsWith,
  zemSpaceIds,
  zemTabsAdopt,
  zemTabsClose,
  zemTabsMove,
  zemTabsOpenPinned,
  zemTabsOrder,
  zemTabsPin,
  zemTabsVisible,
  zemTabsVisit,
  zemThreadPath,
  type ZemTabsBucket,
} from "./tabs";

describe("zem thread tabs", () => {
  it("a plain open shows a preview that the next plain open replaces", () => {
    const one = zemTabsVisit(ZEM_TABS_EMPTY, "e:a", "e:a");
    expect(one).toMatchObject({ tabs: [], preview: "e:a" });
    const two = zemTabsVisit(one, "e:b", "e:b");
    expect(zemTabsOrder(two)).toEqual(["e:b"]);
  });

  it("pinning keeps the preview's place and the next open makes a new preview", () => {
    const pinned = zemTabsPin(zemTabsVisit(ZEM_TABS_EMPTY, "e:a", "e:a"), "e:a");
    expect(pinned).toMatchObject({ tabs: ["e:a"], preview: null });
    const next = zemTabsVisit(pinned, "e:b", "e:b");
    expect(zemTabsOrder(next)).toEqual(["e:a", "e:b"]);
    expect(next.preview).toBe("e:b");
  });

  it("never duplicates a tab", () => {
    let state = zemTabsOpenPinned(ZEM_TABS_EMPTY, "e:a", "e:a");
    state = zemTabsOpenPinned(state, "e:a", "e:a");
    state = zemTabsVisit(state, "e:a", "e:a");
    expect(zemTabsOrder(state)).toEqual(["e:a"]);
  });

  it("Cmd/Ctrl+click pins without touching the preview", () => {
    const withPreview = zemTabsVisit(ZEM_TABS_EMPTY, "e:p", "e:p");
    const state = zemTabsOpenPinned(withPreview, "e:a", "e:a");
    expect(state).toMatchObject({ tabs: ["e:a"], preview: "e:p" });
  });

  it("a nested worker opens inside its top-level tab and is remembered", () => {
    const pinned = zemTabsOpenPinned(ZEM_TABS_EMPTY, "e:a", "e:a");
    const nested = zemTabsVisit(pinned, "e:a", "e:worker");
    expect(zemTabsOrder(nested)).toEqual(["e:a"]);
    expect(nested.at["e:a"]).toBe("e:worker");
    expect(zemTabsVisit(nested, "e:a", "e:a").at["e:a"]).toBeUndefined();
  });

  it("closing the active tab moves to its neighbour, at its remembered level", () => {
    let state = zemTabsOpenPinned(ZEM_TABS_EMPTY, "e:a", "e:a");
    state = zemTabsOpenPinned(state, "e:b", "e:b");
    state = zemTabsVisit(state, "e:a", "e:a-worker");
    const closed = zemTabsClose(state, "e:b");
    expect(closed.state.tabs).toEqual(["e:a"]);
    expect(closed.next).toBe("e:a-worker");
    expect(zemTabsClose(closed.state, "e:a")).toMatchObject({ next: null });
  });

  it("drag reorders pinned tabs", () => {
    const state = { tabs: ["e:a", "e:b", "e:c"], preview: null, at: {} };
    expect(zemTabsMove(state, "e:c", "e:a").tabs).toEqual(["e:c", "e:a", "e:b"]);
    expect(zemTabsMove(state, "e:a", "e:c").tabs).toEqual(["e:b", "e:c", "e:a"]);
    expect(zemTabsMove(state, "e:a", "e:x")).toBe(state);
  });

  it("walks subagent parents up to the top-level thread", () => {
    const shell = (parent: string | null) => ({
      environmentId: "e" as never,
      lineage: {
        rootThreadId: "a",
        parentThreadId: parent,
        relationshipToParent: parent ? "subagent" : null,
      } as never,
    });
    const byKey = new Map([
      ["e:a", shell(null)],
      ["e:b", shell("b-parent")],
      ["e:b-parent", shell("a")],
    ]);
    expect(zemThreadPath("e:b", byKey)).toEqual(["e:a", "e:b-parent", "e:b"]);
    expect(zemThreadPath("e:a", byKey)).toEqual(["e:a"]);
  });
});

describe("zem tabs per space", () => {
  const settledSet =
    (...keys: string[]) =>
    (key: string) =>
      keys.includes(key);

  it("a settled tab closes wherever it is, unless it is the one on screen", () => {
    let buckets: Record<string, ZemTabsBucket> = {};
    buckets = zemBucketsWith(
      buckets,
      "work",
      (state) => zemTabsPin(zemTabsVisit(state, "e:a", "e:a"), "e:a"),
      "e:a",
    );
    buckets = zemBucketsWith(
      buckets,
      "home",
      (state) => zemTabsPin(zemTabsVisit(state, "e:b", "e:b"), "e:b"),
      "e:b",
    );
    const settled = settledSet("e:a", "e:b");

    const shownA = zemBucketsSettled(buckets, "e:a", settled);
    expect(zemTabsOrder(shownA.work!)).toEqual(["e:a"]);
    expect(zemTabsOrder(shownA.home!)).toEqual([]);

    const awayFromA = zemBucketsSettled(shownA, "e:b", settled);
    expect(zemTabsOrder(awayFromA.work!)).toEqual([]);
  });

  it("a settled preview follows the same rule", () => {
    const buckets = zemBucketsWith({}, "work", (state) => zemTabsVisit(state, "e:p", "e:p"), "e:p");
    expect(zemBucketsSettled(buckets, "e:other", settledSet("e:p")).work!.preview).toBeNull();
    expect(zemBucketsSettled(buckets, "e:p", settledSet("e:p")).work!.preview).toBe("e:p");
  });

  it("nothing to close returns the same buckets, so the store is not written", () => {
    const buckets = zemBucketsWith(
      {},
      "work",
      (state) => zemTabsPin(zemTabsVisit(state, "e:a", "e:a"), "e:a"),
      "e:a",
    );
    expect(zemBucketsSettled(buckets, "e:a", settledSet())).toBe(buckets);
  });

  it("a settled tab that is not last shown leaves the last-shown tab in place", () => {
    let buckets = zemBucketsWith(
      {},
      "work",
      (state) => zemTabsPin(zemTabsVisit(state, "e:a", "e:a"), "e:a"),
      "e:a",
    );
    buckets = zemBucketsWith(
      buckets,
      "work",
      (state) => zemTabsPin(zemTabsVisit(state, "e:b", "e:b"), "e:b"),
      "e:b",
    );
    const after = zemBucketsSettled(buckets, "e:b", settledSet("e:a"));
    expect(zemTabsOrder(after.work!)).toEqual(["e:b"]);
    expect(after.work!.last).toBe("e:b");
  });

  it("saved tabs from before spaces move into the space of their thread", () => {
    const legacy = {
      tabs: ["e:a", "e:b", "e:c"],
      preview: "e:p",
      at: { "e:b": "e:b-worker" },
    };
    const spaceOf = (key: string) => (key === "e:c" ? "home" : "work");
    const buckets = zemTabsAdopt(legacy, spaceOf, {});
    expect(zemTabsOrder(buckets.work!)).toEqual(["e:a", "e:b", "e:p"]);
    expect(buckets.work!.preview).toBe("e:p");
    expect(buckets.work!.at).toEqual({ "e:b": "e:b-worker" });
    expect(zemTabsOrder(buckets.home!)).toEqual(["e:c"]);
    expect(buckets.work!.last).toBe("e:a");
    expect(buckets.home!.last).toBe("e:c");
  });

  it("migration keeps tabs already opened in a space ahead of the saved ones", () => {
    const opened = zemBucketsWith(
      {},
      "work",
      (state) => zemTabsPin(zemTabsVisit(state, "e:new", "e:new"), "e:new"),
      "e:new",
    );
    const buckets = zemTabsAdopt({ tabs: ["e:old"], preview: null, at: {} }, () => "work", opened);
    expect(zemTabsOrder(buckets.work!)).toEqual(["e:new", "e:old"]);
    expect(buckets.work!.last).toBe("e:new");
  });

  it("All shows every space's tabs in space order; a space shows only its own", () => {
    const buckets = {
      home: { ...ZEM_BUCKET_EMPTY, tabs: ["e:h"], last: "e:h" },
      work: { ...ZEM_BUCKET_EMPTY, tabs: ["e:w1", "e:w2"], preview: "e:wp", last: "e:w1" },
    };
    const spaces = [{ id: "work" }, { id: "home" }];
    const all = zemTabsVisible(buckets, zemSpaceIds(spaces, buckets), "all");
    expect(all.order).toEqual(["e:w1", "e:w2", "e:wp", "e:h"]);
    expect(all.previews.has("e:wp")).toBe(true);
    const work = zemTabsVisible(buckets, zemSpaceIds(spaces, buckets), "work");
    expect(work.order).toEqual(["e:w1", "e:w2", "e:wp"]);
    expect(zemTabsVisible(buckets, zemSpaceIds(spaces, buckets), "empty").order).toEqual([]);
  });

  it("closing and moving inside one space leave the other spaces alone", () => {
    const buckets = zemBucketsWith(
      zemBucketsWith(
        {},
        "work",
        (state) => zemTabsPin(zemTabsVisit(state, "e:a", "e:a"), "e:a"),
        "e:a",
      ),
      "home",
      (state) => zemTabsPin(zemTabsVisit(state, "e:b", "e:b"), "e:b"),
      "e:b",
    );
    const closed = zemTabsClose(buckets.work!, "e:a");
    expect(closed.state.tabs).toEqual([]);
    expect(zemTabsOrder(buckets.home!)).toEqual(["e:b"]);
  });
});
