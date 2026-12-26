import { describe, expect, it } from "vite-plus/test";

import { zemProjectSpace } from "./spaces";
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
    expect(migrated.spaces.map((space) => space.id)).toEqual(["infra", "home", "lab"]);
    expect(migrated.spaces.slice(1).map((space) => space.match)).toEqual(["", "synth"]);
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
    expect(migrated.spaces.map((space) => space.color)).toEqual(["blue", "teal", "green"]);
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
    expect(migrated.spaces.map((space) => space.color)).toEqual(["rose", "purple", "teal"]);
  });
});

describe("migrateZemConfig to v5 Infra & bots", () => {
  const saved = {
    spaces: [
      { id: "work", name: "Work", icon: "briefcase", color: "blue", match: "toggl" },
      { id: "personal", name: "Personal", icon: "leaf", color: "green", match: "" },
    ],
  } as const;

  it("adds the space before the catch-all so its rules win", () => {
    const migrated = migrateZemConfig(saved, 4);
    expect(migrated.spaces.map((space) => space.id)).toEqual(["work", "infra", "personal"]);
    expect(migrated.spaces[1]).toMatchObject({ name: "Infra & bots", icon: "server" });
  });

  it("leaves an existing infra space alone", () => {
    const own = { id: "infra", name: "Ops", icon: "code", color: "rose", match: "ops" } as const;
    const migrated = migrateZemConfig({ spaces: [own, saved.spaces[1]] }, 4);
    expect(migrated.spaces).toEqual([own, saved.spaces[1]]);
  });

  it("puts infra and bot projects there and keeps Personal apps in Personal", () => {
    const spaces = migrateZemConfig(saved, 4).spaces;
    const spaceOf = (title: string, workspaceRoot = `/Users/hazem/personal/${title}`) =>
      zemProjectSpace({ environmentId: "e", id: title, title, workspaceRoot }, spaces, {
        projectSpaces: {},
      });
    for (const infra of ["oz-home", "OZ-BOX Home", "kody", "n8n", "openmausbot", "dokploy-apps"]) {
      expect(spaceOf(infra)).toBe("infra");
    }
    for (const personal of ["oz-board", "studio", "halaqat", "hifz", "oz-cal"]) {
      expect(spaceOf(personal)).toBe("personal");
    }
    expect(spaceOf("version", "/home/hazem/OpenBot/Agents/agent-1/version")).toBe("infra");
    expect(spaceOf("Fleet learning", "/home/hazem/work/fleet-learning-20261107")).toBe("infra");
    expect(spaceOf("toki", "/Users/hazem/toggl/toki")).toBe("work");
  });
});

describe("migrateZemConfig to v6 without the Kanban", () => {
  it("drops its switches and saved Board links, keeping the rest", () => {
    const migrated = migrateZemConfig(
      { flags: { kanban: true, kanbanPr: true, spaces: true }, boardLinks: { "e:t": "u" } },
      5,
    ) as unknown as Record<string, unknown>;
    expect(migrated.flags).toEqual({ spaces: true });
    expect(migrated).not.toHaveProperty("boardLinks");
  });
});
