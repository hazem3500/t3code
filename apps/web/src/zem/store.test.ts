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

describe("migrateZemConfig to v3 spaces", () => {
  it("gives the Work space the Work patterns and the guard, and keeps hand-picked groups", () => {
    const migrated = migrateZemConfig(
      {
        workPatterns: "acme",
        projectGroups: { "e1:p1": "work", "e1:p2": "personal" },
        spacePins: { work: ["e1:t1"] },
      },
      2,
    );
    const work = migrated.spaces.find((space) => space.id === "work")!;
    const personal = migrated.spaces.find((space) => space.id === "personal")!;
    expect(work).toMatchObject({ match: "acme", guard: true });
    expect(personal.match).toBe("");
    expect(migrated.projectSpaces).toEqual({ "e1:p1": "work", "e1:p2": "personal" });
    expect(migrated.spacePins).toEqual({ work: ["e1:t1"] });
    expect(migrated.pinsMigrated).toBe(false);
  });

  it("keeps custom spaces and their own patterns", () => {
    const migrated = migrateZemConfig(
      {
        spaces: [
          { id: "home", name: "Home", icon: "home", color: "teal", match: "personal" },
          { id: "lab", name: "Lab", icon: "flask", color: "amber", match: "synth" },
        ],
      },
      2,
    );
    expect(migrated.spaces.map((space) => space.match)).toEqual(["", "synth"]);
  });
});

describe("migrateZemConfig to v4 colours", () => {
  it("moves the default Work and Personal colours to blue and green", () => {
    const migrated = migrateZemConfig(
      {
        spaces: [
          { id: "work", name: "Work", icon: "briefcase", color: "purple", match: "acme" },
          { id: "personal", name: "Personal", icon: "leaf", color: "teal", match: "" },
        ],
      },
      3,
    );
    expect(migrated.spaces.map((space) => space.color)).toEqual(["blue", "green"]);
  });

  it("keeps colours picked by hand and custom spaces", () => {
    const migrated = migrateZemConfig(
      {
        spaces: [
          { id: "work", name: "Work", icon: "briefcase", color: "rose", match: "acme" },
          { id: "lab", name: "Lab", icon: "flask", color: "purple", match: "synth" },
        ],
      },
      3,
    );
    expect(migrated.spaces.map((space) => space.color)).toEqual(["rose", "purple"]);
  });
});
