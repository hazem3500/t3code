import { describe, expect, it } from "vite-plus/test";

import {
  zemBacklogDedupe,
  zemAreaMatches,
  zemBacklogFilter,
  zemBacklogInScope,
  zemBacklogProject,
  zemBacklogPrompt,
  type ZemBacklogCard,
} from "./backlog";
import { ZEM_ALL_SPACE, zemProjectSpace } from "./spaces";
import { ZEM_DEFAULT_SPACES, type ZemProjectLike } from "./spaceTypes";

// Demo data only.
function card(patch: Partial<ZemBacklogCard>): ZemBacklogCard {
  return {
    id: "c1",
    title: "Frost alerts by push",
    url: "https://github.com/example/garden/issues/12",
    repo: "example/garden",
    number: 12,
    priority: "Next",
    project: null,
    area: null,
    thread: null,
    blockedBy: null,
    updatedAt: null,
    ...patch,
  };
}

describe("zemBacklogDedupe", () => {
  const threads = [
    { id: "t-1", title: "Seed tray layout", pullRequests: [] },
    {
      id: "t-2",
      title: "Other",
      pullRequests: [{ url: "https://github.com/example/garden/issues/20" }],
    },
  ] as never;

  it("drops cards a thread already covers by link, thread field or title", () => {
    const cards = [
      card({ id: "keep" }),
      card({ id: "by-url", url: "https://github.com/example/garden/issues/20" }),
      card({ id: "by-thread", url: null, thread: "https://oz/env/t-1" }),
      card({ id: "by-title", url: null, title: "  seed TRAY   layout " }),
    ];
    expect(zemBacklogDedupe(cards, threads).map((c) => c.id)).toEqual(["keep"]);
  });
});

describe("zemBacklogFilter", () => {
  it("matches title, project and repo, and keeps all on an empty needle", () => {
    const cards = [card({ id: "a" }), card({ id: "b", title: "Billing", repo: "example/acme" })];
    expect(zemBacklogFilter(cards, "  ")).toHaveLength(2);
    expect(zemBacklogFilter(cards, "ACME").map((c) => c.id)).toEqual(["b"]);
    expect(zemBacklogFilter(cards, "frost").map((c) => c.id)).toEqual(["a"]);
  });
});

describe("zemBacklogPrompt", () => {
  it("carries the title and the card link", () => {
    expect(zemBacklogPrompt(card({}))).toBe(
      "Frost alerts by push\n\nBoard card: https://github.com/example/garden/issues/12",
    );
    expect(zemBacklogPrompt(card({ url: null }))).toBe("Frost alerts by push");
  });
});

describe("zemBacklogProject", () => {
  const projects = [
    { title: "acme-billing", workspaceRoot: "/code/acme/billing" },
    { title: "Garden", workspaceRoot: "C:\\code\\garden\\" },
  ];
  it("matches the repo name to a project folder, or the Board project to a title", () => {
    expect(zemBacklogProject(card({}), projects)?.title).toBe("Garden");
    expect(zemBacklogProject(card({ repo: null, project: "Acme-Billing" }), projects)?.title).toBe(
      "acme-billing",
    );
    expect(zemBacklogProject(card({ repo: "example/other" }), projects)).toBeNull();
    expect(zemBacklogProject(card({ repo: null }), projects)).toBeNull();
  });
});

describe("zemBacklogInScope", () => {
  const project = (name: string): ZemProjectLike => ({
    id: name,
    environmentId: "local",
    title: name,
    workspaceRoot: `/code/${name}`,
  });
  const projects = ["fortress", "oz-cal", "oz-home", "kody"].map(project);
  const cards = [
    card({ id: "fortress", repo: "example/fortress" }),
    card({ id: "oz-cal", repo: "example/oz-cal" }),
    card({ id: "oz-home", repo: "example/oz-home" }),
    card({ id: "kody", repo: null, project: "kody" }),
    card({ id: "infra-area", repo: null, area: "Infra" }),
    card({ id: "side", repo: null, area: "Side project" }),
    card({ id: "none", repo: null }),
  ];
  const scopeFor = (space: string, hidden: readonly string[] = []) => {
    const label = ZEM_DEFAULT_SPACES.find((item) => item.id === space)?.name ?? "All";
    return {
      all: space === ZEM_ALL_SPACE,
      includesProject: (item: ZemProjectLike) =>
        !hidden.includes(item.id) &&
        (space === ZEM_ALL_SPACE ||
          zemProjectSpace(item, ZEM_DEFAULT_SPACES, { projectSpaces: {} }) === space),
      includesArea: (area: string) => zemAreaMatches(area, { id: space, label }),
    };
  };
  const ids = (space: string, hidden?: readonly string[]) =>
    zemBacklogInScope(cards, projects, scopeFor(space, hidden)).map((item) => item.id);

  it("keeps only the selected space's cards, with a clean Area as the fallback", () => {
    expect(ids("infra")).toEqual(["oz-home", "kody", "infra-area"]);
    expect(ids("personal")).toEqual(["fortress", "oz-cal"]);
  });

  it("shows every card under All, except those of hidden projects", () => {
    expect(ids(ZEM_ALL_SPACE)).toEqual(cards.map((item) => item.id));
    expect(ids(ZEM_ALL_SPACE, ["fortress"])).not.toContain("fortress");
  });
});
