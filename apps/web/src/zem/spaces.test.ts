import { describe, expect, it } from "vite-plus/test";

import type { ZemSpace } from "./spaceTypes";
import { ZEM_DEFAULT_SPACES } from "./spaceTypes";
import {
  ZEM_ALL_SPACE,
  ZEM_MAX_PINS,
  zemCountBySpace,
  zemLivePins,
  zemMovePin,
  zemProjectSpace,
  zemResolveSpace,
  zemSpaceFilterMode,
  zemStepSpace,
  zemTogglePin,
} from "./spaces";

const project = (id: string, workspaceRoot: string) => ({
  id,
  environmentId: "env",
  title: id,
  workspaceRoot,
});

const config = { projectGroups: {}, workPatterns: "acme" };

describe("zemProjectSpace", () => {
  it("follows the Work / Personal grouping by default", () => {
    expect(zemProjectSpace(project("a", "~/acme/api"), ZEM_DEFAULT_SPACES, config)).toBe("work");
    expect(zemProjectSpace(project("b", "~/garden"), ZEM_DEFAULT_SPACES, config)).toBe("personal");
  });

  it("lets a space with its own patterns claim a project, unless the project is set by hand", () => {
    const spaces: ZemSpace[] = [
      ...ZEM_DEFAULT_SPACES,
      { id: "lab", name: "Lab", icon: "flask", color: "amber", match: "experiments, sandbox" },
    ];
    expect(zemProjectSpace(project("c", "~/sandbox/x"), spaces, config)).toBe("lab");
    expect(
      zemProjectSpace(project("c", "~/sandbox/x"), spaces, {
        ...config,
        projectGroups: { "env:c": "work" },
      }),
    ).toBe("work");
  });

  it("falls back to the first space when no space follows the project's group", () => {
    const spaces: ZemSpace[] = [
      { id: "only", name: "Only", icon: "home", color: "blue", match: "work" },
    ];
    expect(zemProjectSpace(project("b", "~/garden"), spaces, config)).toBe("only");
  });
});

describe("switching", () => {
  it("steps and wraps through the spaces", () => {
    expect(zemStepSpace(ZEM_DEFAULT_SPACES, "work", 1)).toBe("personal");
    expect(zemStepSpace(ZEM_DEFAULT_SPACES, "personal", 1)).toBe("work");
    expect(zemStepSpace(ZEM_DEFAULT_SPACES, "work", -1)).toBe("personal");
    expect(zemStepSpace(ZEM_DEFAULT_SPACES, ZEM_ALL_SPACE, 1)).toBe("work");
  });

  it("keeps the hidden All view and recovers from a removed space", () => {
    expect(zemResolveSpace(ZEM_DEFAULT_SPACES, ZEM_ALL_SPACE)).toBe(ZEM_ALL_SPACE);
    expect(zemResolveSpace(ZEM_DEFAULT_SPACES, "gone")).toBe("work");
  });

  it("gives the Kanban the matching Work / Personal mode", () => {
    expect(zemSpaceFilterMode(ZEM_DEFAULT_SPACES, "personal")).toBe("personal");
    expect(zemSpaceFilterMode(ZEM_DEFAULT_SPACES, ZEM_ALL_SPACE)).toBe("all");
  });
});

describe("zemCountBySpace", () => {
  it("counts threads per space through their project", () => {
    const projects = [project("a", "~/acme/api"), project("b", "~/garden")];
    const threads = [
      { environmentId: "env", projectId: "a" },
      { environmentId: "env", projectId: "a" },
      { environmentId: "env", projectId: "b" },
      { environmentId: "env", projectId: "unknown" },
    ];
    expect(zemCountBySpace(threads, projects, ZEM_DEFAULT_SPACES, config)).toEqual({
      work: 2,
      personal: 1,
    });
  });
});

describe("pins", () => {
  it("pins, unpins and keeps each space apart", () => {
    let pins = zemTogglePin({}, "work", "env:t1");
    pins = zemTogglePin(pins, "personal", "env:t2");
    expect(pins).toEqual({ work: ["env:t1"], personal: ["env:t2"] });
    expect(zemTogglePin(pins, "work", "env:t1")).toEqual({ work: [], personal: ["env:t2"] });
  });

  it("stops at nine pins a space", () => {
    let pins = {};
    for (let index = 0; index < ZEM_MAX_PINS + 2; index += 1) {
      pins = zemTogglePin(pins, "work", `env:t${index}`);
    }
    expect((pins as Record<string, string[]>).work).toHaveLength(ZEM_MAX_PINS);
  });

  it("reorders and drops pins whose thread is gone", () => {
    const pins = { work: ["a", "b", "c"] };
    expect(zemMovePin(pins, "work", 2, 0)).toEqual({ work: ["c", "a", "b"] });
    expect(zemMovePin(pins, "work", 5, 0)).toBe(pins);
    expect(zemLivePins(pins, "work", (key) => key !== "b")).toEqual(["a", "c"]);
  });
});
