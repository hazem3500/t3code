import { describe, expect, it } from "vite-plus/test";

import {
  zemBacklogDedupe,
  zemBacklogFilter,
  zemBacklogProject,
  zemBacklogPrompt,
  type ZemBacklogCard,
} from "./backlog";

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
