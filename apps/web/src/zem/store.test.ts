import { describe, expect, it } from "vite-plus/test";

import { ZEM_DEFAULTS, migrateZemConfig, zemProjectGroup, type ZemProjectLike } from "./store";

function project(workspaceRoot: string, title = "app"): ZemProjectLike {
  return { id: "p1", environmentId: "e1", title, workspaceRoot };
}

describe("zemProjectGroup", () => {
  it("puts toggl projects in Work with the default patterns", () => {
    expect(zemProjectGroup(project("/Users/me/code/toggl_focus_fe"), ZEM_DEFAULTS)).toBe("work");
    expect(zemProjectGroup(project("/Users/me/code/toggl-studio"), ZEM_DEFAULTS)).toBe("work");
    expect(zemProjectGroup(project("/srv/repo", "Toggl"), ZEM_DEFAULTS)).toBe("work");
  });

  it("keeps everything else in Personal with the default patterns", () => {
    expect(zemProjectGroup(project("/Users/me/code/garden-planner"), ZEM_DEFAULTS)).toBe(
      "personal",
    );
  });

  it("lets an explicit group win over the patterns", () => {
    const config = { ...ZEM_DEFAULTS, projectGroups: { "e1:p1": "personal" as const } };
    expect(zemProjectGroup(project("/code/toggl"), config)).toBe("personal");
  });

  it("puts everything in Personal when the patterns are cleared", () => {
    const config = { ...ZEM_DEFAULTS, workPatterns: "" };
    expect(zemProjectGroup(project("/code/toggl"), config)).toBe("personal");
  });
});

describe("migrateZemConfig", () => {
  it("fills an empty v1 pattern list with the default", () => {
    expect(migrateZemConfig({ workPatterns: "" }, 1).workPatterns).toBe("toggl");
    expect(migrateZemConfig({}, 1).workPatterns).toBe("toggl");
  });

  it("keeps patterns someone already set", () => {
    expect(migrateZemConfig({ workPatterns: "acme" }, 1).workPatterns).toBe("acme");
  });

  it("leaves a cleared list alone once on v2", () => {
    expect(migrateZemConfig({ workPatterns: "" }, 2).workPatterns).toBe("");
  });
});
