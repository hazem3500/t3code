import { describe, expect, it } from "vite-plus/test";

import { zemProjectSpace } from "./spaces";
import { migrateZemConfig, useZemStore } from "./store";

describe("migrateZemConfig from v1", () => {
  const workMatch = (saved: object, version: number) =>
    migrateZemConfig(saved, version).spaces.find((space) => space.id === "work")?.match;

  it("fills an empty v1 pattern list with the default", () => {
    expect(workMatch({ workPatterns: "" }, 1)).toBe("toggl");
    expect(workMatch({}, 1)).toBe("toggl");
  });

  it("keeps patterns someone already set", () => {
    expect(workMatch({ workPatterns: "acme" }, 1)).toBe("acme");
  });

  it("leaves a cleared list alone once on v2", () => {
    expect(workMatch({ workPatterns: "" }, 2)).toBe("");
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

describe("migrateZemConfig to v7 without the tint and sidebar filter", () => {
  it("drops their switches and the Work / Personal settings, keeping the rest", () => {
    const migrated = migrateZemConfig(
      {
        flags: { projectTint: true, sidebarFilter: true, spaces: true },
        workPatterns: "acme",
        projectGroups: { "e:p": "work" },
        filterMode: "work",
        presets: [],
        hiddenProjects: ["e:p"],
      },
      6,
    ) as unknown as Record<string, unknown>;
    expect(migrated.flags).toEqual({ spaces: true });
    expect(migrated.hiddenProjects).toEqual(["e:p"]);
    for (const key of ["workPatterns", "projectGroups", "filterMode", "presets"]) {
      expect(migrated).not.toHaveProperty(key);
    }
  });
});

describe("migrateZemConfig to v8 without the Jump palette", () => {
  it("drops its switch, keeping the rest", () => {
    const migrated = migrateZemConfig({ flags: { jumpPalette: true, spaces: true } }, 7);
    expect(migrated.flags).toEqual({ spaces: true });
  });
});

describe("migrateZemConfig to v9 without labels, origin chip, ping buttons and cost hints", () => {
  it("drops their switches and saved values, keeping the rest", () => {
    const migrated = migrateZemConfig(
      {
        flags: {
          threadLabels: true,
          originChip: true,
          pingButtons: true,
          costHints: true,
          spaces: true,
        },
        threadLabels: { "e:t": ["a"] },
        labelFilter: "a",
        pingText: "x",
        boardText: "y",
        priceInputPerM: 1,
        priceOutputPerM: 2,
        heavyTokens: 3,
        boardUrl: "https://board.example",
      },
      8,
    ) as unknown as Record<string, unknown>;
    expect(migrated.flags).toEqual({ spaces: true });
    expect(migrated.boardUrl).toBe("https://board.example");
    for (const key of [
      "threadLabels",
      "labelFilter",
      "pingText",
      "boardText",
      "priceInputPerM",
      "priceOutputPerM",
      "heavyTokens",
    ]) {
      expect(migrated).not.toHaveProperty(key);
    }
  });
});

describe("migrateZemConfig to v10 without image previews", () => {
  it("drops the switch, keeping the rest", () => {
    const migrated = migrateZemConfig({ flags: { imagePreviews: true, spaces: true } }, 9);
    expect(migrated.flags).toEqual({ spaces: true });
  });
});

describe("migrateZemConfig to v11 with Design mode on", () => {
  it("turns a saved off switch on once, and leaves one turned off later alone", () => {
    const saved = { flags: { designMode: false, stage: false, cosChat: false } };
    expect(migrateZemConfig(saved, 10).flags).toEqual({
      designMode: true,
      stage: false,
      cosChat: false,
    });
    expect(migrateZemConfig(saved, 11).flags).toEqual(saved.flags);
  });
});

describe("Chief of Staff chat switch", () => {
  it("starts off until its security review passes", () => {
    expect(useZemStore.getState().flags.cosChat).toBe(false);
    expect(useZemStore.getState().flags.spaces).toBe(true);
  });
});
