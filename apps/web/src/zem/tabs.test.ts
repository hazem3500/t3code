import { describe, expect, it } from "vite-plus/test";

import {
  ZEM_TABS_EMPTY,
  zemTabsClose,
  zemTabsMove,
  zemTabsOpenPinned,
  zemTabsOrder,
  zemTabsPin,
  zemTabsVisit,
  zemThreadPath,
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
