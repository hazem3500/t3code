import { describe, expect, it } from "vite-plus/test";

import type { ZemSpace } from "./spaceTypes";
import {
  ZEM_ALL_SPACE,
  zemCountBySpace,
  zemDefaultSpace,
  zemDeleteSpace,
  zemLegacyPinnedThreads,
  zemMoveSpace,
  zemNewSpaceId,
  zemNextSpaceColor,
  zemProjectSpace,
  zemResolveSpace,
  zemSetSpaceRules,
  zemSpaceResolver,
  zemStepSpace,
} from "./spaces";

// Demo data only: neutral names.
const project = (id: string, workspaceRoot: string) => ({
  id,
  environmentId: "env",
  title: id,
  workspaceRoot,
});

const SPACES: ZemSpace[] = [
  { id: "work", name: "Work", icon: "briefcase", color: "purple", match: "acme", guard: true },
  { id: "personal", name: "Personal", icon: "leaf", color: "teal", match: "" },
  { id: "side", name: "Side", icon: "rocket", color: "amber", match: "synth, pixel" },
];
const none = { projectSpaces: {}, threadSpaces: {} };

describe("zemProjectSpace", () => {
  it("puts a project in the first space whose rules match", () => {
    expect(zemProjectSpace(project("a", "/code/acme-billing"), SPACES, none)).toBe("work");
    expect(zemProjectSpace(project("s", "/code/synth-browser"), SPACES, none)).toBe("side");
  });

  it("sends unmatched projects to the first space with no rules", () => {
    expect(zemProjectSpace(project("g", "/code/garden"), SPACES, none)).toBe("personal");
    expect(zemDefaultSpace(SPACES)?.id).toBe("personal");
  });

  it("lets a space picked by hand win, unless that space is gone", () => {
    const p = project("a", "/code/acme-billing");
    expect(zemProjectSpace(p, SPACES, { projectSpaces: { "env:a": "side" } })).toBe("side");
    expect(zemProjectSpace(p, SPACES, { projectSpaces: { "env:a": "gone" } })).toBe("work");
  });
});

describe("zemSpaceResolver", () => {
  const projects = [project("a", "/code/acme"), project("g", "/code/garden")];
  it("uses the thread's own space first, then its project's", () => {
    const spaceOf = zemSpaceResolver(projects, SPACES, {
      projectSpaces: {},
      threadSpaces: { "env:t2": "side" },
    });
    expect(spaceOf({ environmentId: "env", projectId: "a", id: "t1" })).toBe("work");
    expect(spaceOf({ environmentId: "env", projectId: "a", id: "t2" })).toBe("side");
    expect(spaceOf({ environmentId: "env", projectId: "zzz", id: "t3" })).toBe("personal");
  });

  it("counts threads per space", () => {
    const threads = [
      { environmentId: "env", projectId: "a", id: "1" },
      { environmentId: "env", projectId: "a", id: "2" },
      { environmentId: "env", projectId: "g", id: "3" },
    ];
    expect(zemCountBySpace(threads, projects, SPACES, none)).toEqual({
      work: 2,
      personal: 1,
      side: 0,
    });
  });
});

describe("switching", () => {
  it("steps and wraps, and All steps into the first or last space", () => {
    expect(zemStepSpace(SPACES, "work", 1)).toBe("personal");
    expect(zemStepSpace(SPACES, "side", 1)).toBe("work");
    expect(zemStepSpace(SPACES, "work", -1)).toBe("side");
    expect(zemStepSpace(SPACES, ZEM_ALL_SPACE, 1)).toBe("work");
    expect(zemStepSpace(SPACES, ZEM_ALL_SPACE, -1)).toBe("side");
  });

  it("keeps All and recovers from a removed space", () => {
    expect(zemResolveSpace(SPACES, ZEM_ALL_SPACE)).toBe(ZEM_ALL_SPACE);
    expect(zemResolveSpace(SPACES, "gone")).toBe("work");
  });
});

describe("editing spaces", () => {
  it("makes unique ids that never clash with All", () => {
    expect(zemNewSpaceId("Side", SPACES)).toBe("side-2");
    expect(zemNewSpaceId("All", SPACES)).toBe("all-2");
    expect(zemNewSpaceId("📚", SPACES)).toBe("space");
  });

  it("picks a theme no space uses yet", () => {
    expect(["purple", "teal", "amber"]).not.toContain(zemNextSpaceColor(SPACES));
  });

  it("reorders", () => {
    expect(zemMoveSpace(SPACES, 2, 0).map((space) => space.id)).toEqual([
      "side",
      "work",
      "personal",
    ]);
    expect(zemMoveSpace(SPACES, 0, 9)).toEqual(SPACES);
  });

  it("stores rules as unique lowercase tokens", () => {
    expect(zemSetSpaceRules(SPACES[1]!, ["Garden", " garden ", "", "~/home"]).match).toBe(
      "garden, ~/home",
    );
  });

  it("deletes a space without losing threads", () => {
    const state = {
      spaces: SPACES,
      activeSpace: "side",
      projectSpaces: { "env:a": "side", "env:b": "work" },
      threadSpaces: { "env:t1": "side" },
    };
    const next = zemDeleteSpace(state, "side");
    expect(next.spaces.map((space) => space.id)).toEqual(["work", "personal"]);
    expect(next.activeSpace).toBe("personal");
    expect(next.projectSpaces).toEqual({ "env:b": "work" });
    expect(next.threadSpaces).toEqual({});
  });

  it("never deletes the last space", () => {
    const state = { spaces: [SPACES[0]!], activeSpace: "work", ...none };
    expect(zemDeleteSpace(state, "work")).toBe(state);
  });
});

it("collects the older per-space pins once each", () => {
  expect(zemLegacyPinnedThreads({ work: ["env:1", "env:2"], personal: ["env:2", "env:3"] })).toEqual(
    ["env:1", "env:2", "env:3"],
  );
});
