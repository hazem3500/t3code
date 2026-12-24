import appCss from "../index.css?inline";
import "./zem.css";

import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import * as openPrLink from "../lib/openPullRequestLink";
import { useProjects, useQuietThreadShells } from "../state/entities";
import { useThreadShells } from "./threadShells";
import { makeThreadFixture } from "../test-fixtures";
import type { Project } from "../types";
import { useZemStore } from "./store";
import { ZemKanban } from "./ZemKanban";

vi.mock("../state/assets", { spy: true });
vi.mock("../state/entities", { spy: true });
vi.mock("./threadShells", { spy: true });
vi.mock("../state/session", { spy: true });
vi.mock("../localApi", { spy: true });
vi.mock("../lib/openPullRequestLink", { spy: true });

// Demo data only: neutral names, no real threads or projects.
const ENV = EnvironmentId.make("local");
function project(id: string, root: string): Project {
  return {
    id: ProjectId.make(id),
    environmentId: ENV,
    title: id,
    workspaceRoot: root,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    scripts: [],
  };
}
const PROJECTS = [
  project("acme-billing", "/code/acme/billing"),
  project("garden-planner", "/code/home/garden"),
];

const NOW = Date.parse("2026-12-10T12:00:00.000Z");
const hoursAgo = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
function pr(number: number, title: string, extra: Record<string, unknown> = {}) {
  return {
    host: "github.com",
    repository: "example/acme",
    number,
    url: `https://github.com/example/acme/pull/${number}`,
    source: "created",
    linkedAt: hoursAgo(5),
    snapshot: {
      state: "open",
      title,
      headBranch: "change",
      baseBranch: "main",
      isDraft: false,
      updatedAt: null,
      syncedAt: hoursAgo(1),
      ...extra,
    },
    stack: null,
  };
}
function thread(projectId: string, n: number, title: string, patch: Record<string, unknown> = {}) {
  const base = makeThreadFixture({
    environmentId: ENV,
    id: ThreadId.make(`${projectId}-${n}`),
    projectId: projectId as ProjectId,
    title,
  });
  return { ...base, updatedAt: hoursAgo(n), ...patch } as typeof base;
}
const running = { status: "running", activeRunId: "r1", updatedAt: hoursAgo(0) };
const THREADS = [
  thread("acme-billing", 1, "Invoices: CSV export", {
    runtime: running,
    pullRequests: [
      pr(43, "Invoices: export as CSV", {
        isDraft: true,
        checksState: "pending",
        additions: 84,
        deletions: 12,
      }),
    ],
  }),
  thread("acme-billing", 2, "Billing retries on 5xx", { hasPendingApprovals: true }),
  thread("acme-billing", 3, "Flaky export test", {
    pullRequests: [
      pr(41, "Stabilise the export test by pinning the clock and seeding every fixture", {
        checksState: "failing",
        mergeability: "conflicting",
        reviewDecision: "changes-requested",
        additions: 1240,
        deletions: 318,
      }),
    ],
  }),
  thread("garden-planner", 4, "Frost dates per region", {
    pullRequests: [
      pr(44, "Frost dates per region", {
        checksState: "pending",
        reviewDecision: "review-required",
        additions: 230,
        deletions: 41,
      }),
    ],
  }),
  thread("garden-planner", 5, "Seed tray layout", {
    pullRequests: [
      pr(42, "Seed tray: 6x4 layout", {
        checksState: "passing",
        reviewDecision: "approved",
        mergeability: "mergeable",
        additions: 42,
        deletions: 7,
      }),
    ],
  }),
  thread("garden-planner", 6, "Reading list sync", {
    settledOverride: "settled",
    settledAt: hoursAgo(20),
  }),
];

const SIZES = { phone: [390, 844], desktop: [1280, 800] } as const;

function seed(prOn: boolean) {
  const state = useZemStore.getState();
  useZemStore.setState({
    flags: { ...state.flags, kanban: true, kanbanBacklog: false, kanbanPr: prOn, spaces: false },
    activeSpace: "all",
    hiddenProjects: [],
    kanbanOpen: true,
  });
  vi.mocked(useProjects).mockReturnValue(PROJECTS);
  vi.mocked(useThreadShells).mockReturnValue(THREADS);
  vi.mocked(useQuietThreadShells).mockReturnValue(THREADS);
}

async function frame() {
  await vi.waitFor(() => {
    const busy = document
      .getAnimations()
      .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
      .filter((animation) => animation.playState === "running");
    expect(busy).toHaveLength(0);
  });
}

function showReview(size: string) {
  if (size !== "phone") return;
  const columns = document.querySelector<HTMLElement>('[aria-label="Kanban columns"]');
  const review = document.querySelector<HTMLElement>('[data-zem-kanban-column="review"]');
  if (columns && review) columns.scrollLeft = review.offsetLeft - 16;
}

it("shows open PRs inside their cards and opens them in the app", async () => {
  using stack = new DisposableStack();
  const style = document.createElement("style");
  style.textContent = appCss;
  document.head.append(style);
  stack.defer(() => style.remove());
  stack.defer(() => document.documentElement.classList.remove("dark"));
  // oxlint-disable-next-line t3code/no-frame-waits-in-browser-tests -- only Date is faked, so the relative times in the shots stay put; renders still run on real timers
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
  stack.defer(() => vi.useRealTimers());
  const opened = vi.fn(() => true);
  vi.mocked(openPrLink.useOpenPrLink).mockReturnValue(opened as never);

  for (const [size, [width, height]] of Object.entries(SIZES)) {
    await page.viewport(width, height);
    for (const theme of ["light", "dark"] as const) {
      document.documentElement.classList.toggle("dark", theme === "dark");
      document.body.className = "bg-background text-foreground";
      seed(false);
      {
        await using screen = await render(<ZemKanban />);
        await expect.element(screen.getByText("Seed tray layout")).toBeVisible();
        showReview(size);
        await frame();
        await page.screenshot({ path: `__screenshots__/kanban-pr-before-${size}-${theme}.png` });
      }
      seed(true);
      {
        await using screen = await render(<ZemKanban />);
        await expect.element(screen.getByText("Seed tray: 6x4 layout")).toBeInTheDocument();
        // One block per open PR, the worst news first, and the size of the change.
        expect(document.querySelectorAll('[data-zem="kanban-pr"]')).toHaveLength(4);
        const flaky = screen.getByRole("button", { name: /Read pull request #41/ });
        await expect.element(flaky).toHaveAccessibleName(/Conflicts, Checks fail, Changes asked/);
        await expect
          .element(screen.getByRole("button", { name: /Read pull request #43/ }))
          .toHaveAccessibleName(/Draft/);
        expect(flaky.element().textContent).toContain("+1.2k −318");
        // The reason line steps aside in review; Working keeps "Agent running".
        expect(screen.getByText("Agent running").elements()).toHaveLength(1);
        showReview(size);
        await frame();
        await page.screenshot({ path: `__screenshots__/kanban-pr-after-${size}-${theme}.png` });
        if (size === "desktop" && theme === "light") {
          await userEvent.click(screen.getByRole("button", { name: /Read pull request #42/ }));
          expect(opened).toHaveBeenCalledWith(
            expect.anything(),
            "https://github.com/example/acme/pull/42",
            expect.objectContaining({ threadId: "garden-planner-5" }),
          );
          // Opening a PR leaves the Kanban for its thread.
          expect(useZemStore.getState().kanbanOpen).toBe(false);
        }
      }
    }
  }
});
