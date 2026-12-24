import appCss from "../index.css?inline";
import "./zem.css";

import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts/baseSchemas";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../test/render";
import { useProjects, useQuietThreadShells } from "../state/entities";
import { useThreadShells } from "./threadShells";
import * as environments from "../state/environments";
import { makeThreadFixture } from "../test-fixtures";
import type { Project } from "../types";
import * as backlog from "./backlog";
import * as omb from "./omb";
import { useZemStore } from "./store";
import { ZemKanban } from "./ZemKanban";

vi.mock("../state/assets", { spy: true });
vi.mock("../state/entities", { spy: true });
vi.mock("./threadShells", { spy: true });
vi.mock("../state/environments", { spy: true });
vi.mock("../state/session", { spy: true });
vi.mock("../localApi", { spy: true });
vi.mock("./omb", { spy: true });
vi.mock("./backlog", { spy: true });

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

// A fixed "now"; only Date is faked so the Kanban's relative times stay put.
const NOW = Date.parse("2026-12-10T12:00:00.000Z");
const hoursAgo = (hours: number) => new Date(NOW - hours * 3_600_000).toISOString();
function pr(number: number, state: string, extra: Record<string, unknown> = {}) {
  return {
    host: "github.com",
    repository: "example/acme",
    number,
    url: `https://github.com/example/acme/pull/${number}`,
    source: "created",
    linkedAt: hoursAgo(5),
    snapshot: {
      state,
      title: "Change",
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
  thread("acme-billing", 1, "Invoices: CSV export", { runtime: running }),
  thread("acme-billing", 2, "Billing retries on 5xx", { hasPendingApprovals: true }),
  thread("acme-billing", 3, "Flaky export test", {
    pullRequests: [pr(41, "open", { checksState: "failing" })],
  }),
  thread("garden-planner", 4, "Frost dates per region"),
  thread("garden-planner", 5, "Seed tray layout", {
    pullRequests: [pr(42, "open", { checksState: "passing" })],
  }),
  thread("garden-planner", 7, "Compost timer", { runtime: running, blockedOnThreadWait: true }),
  thread("garden-planner", 6, "Reading list sync", {
    settledOverride: "settled",
    settledAt: hoursAgo(20),
  }),
];

const SIZES = { phone: [390, 844], desktop: [1280, 800] } as const;

function card(id: string, title: string, project: string, priority: string, extra = {}) {
  return {
    id,
    title,
    url: `https://github.com/example/${project}/issues/${id}`,
    repo: `example/${project}`,
    number: Number(id),
    priority,
    project,
    area: "Side project",
    thread: null,
    blockedBy: null,
    updatedAt: hoursAgo(Number(id)),
    ...extra,
  };
}
// Demo cards only. "Flaky export test" is also a thread, so the column leaves it out.
const CARDS = [
  card("11", "Dark mode for the invoice PDF", "acme-billing", "Now"),
  card("12", "Frost alerts by push", "garden-planner", "Next"),
  card("13", "Flaky export test", "acme-billing", "Next"),
  card("14", "Seed library import from CSV", "garden-planner", "Later", {
    blockedBy: "#12",
  }),
  card("15", "Retry budget per customer", "acme-billing", "Later"),
  card("16", "Watering reminders on the watch", "garden-planner", "Later"),
  card("17", "Plan view for small balconies", "garden-planner", "Later"),
  card("18", "Billing audit log export", "acme-billing", "Someday"),
  card("19", "Moon phase planting hints", "garden-planner", "Someday"),
];

function seed(backlogOn: boolean) {
  const state = useZemStore.getState();
  useZemStore.setState({
    flags: { ...state.flags, kanban: true, kanbanBacklog: backlogOn, spaces: false },
    activeSpace: "all",
    hiddenProjects: [],
    kanbanOpen: true,
  });
  vi.mocked(useProjects).mockReturnValue(PROJECTS);
  vi.mocked(useThreadShells).mockReturnValue(THREADS);
  vi.mocked(useQuietThreadShells).mockReturnValue(THREADS);
  vi.mocked(omb.zemOmbFind).mockResolvedValue({
    base: "http://demo.local",
    health: { service: "zem-omb", paired: true },
  });
  vi.mocked(backlog.zemFetchBacklog).mockResolvedValue(CARDS);
  vi.mocked(environments.useEnvironments).mockReturnValue({ environments: [] } as never);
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

it("shoots the Kanban with and without the Backlog column", async () => {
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

  for (const [size, [width, height]] of Object.entries(SIZES)) {
    await page.viewport(width, height);
    for (const theme of ["light", "dark"] as const) {
      document.documentElement.classList.toggle("dark", theme === "dark");
      document.body.className = "bg-background text-foreground";
      seed(false);
      {
        await using screen = await render(<ZemKanban />);
        await expect.element(screen.getByText("Invoices: CSV export")).toBeVisible();
        await frame();
        await page.screenshot({ path: `__screenshots__/backlog-before-${size}-${theme}.png` });
      }
      seed(true);
      {
        await using screen = await render(<ZemKanban />);
        await expect.element(screen.getByText("Dark mode for the invoice PDF")).toBeVisible();
        // The card a thread already covers stays out; six show, two fold away.
        expect(document.querySelectorAll("[data-zem-kanban-backlog-card]")).toHaveLength(6);
        expect(document.querySelector('[data-zem-kanban-backlog-card="13"]')).toBeNull();
        // A blocked card says so and offers no Start.
        const blocked = document.querySelector('[data-zem-kanban-backlog-card="14"]');
        expect(blocked?.textContent).toContain("Blocked by another card");
        expect(blocked?.querySelector('[data-zem="kanban-backlog-start"]')).toBeNull();
        const columns = document.querySelector<HTMLElement>('[aria-label="Kanban columns"]');
        const list = document.querySelector<HTMLElement>(
          '[data-zem-kanban-column="backlog"] > div:last-child',
        );
        if (size === "phone") {
          // Phones open on Working; the Backlog is one swipe to the left.
          await vi.waitFor(() => expect(columns?.scrollLeft).toBeGreaterThan(0));
        } else {
          await userEvent.hover(screen.getByText("Dark mode for the invoice PDF"));
        }
        await frame();
        await page.screenshot({ path: `__screenshots__/backlog-after-${size}-${theme}.png` });
        columns?.scrollTo({ left: 0 });
        list?.scrollTo({ top: list.scrollHeight });
        await expect.element(screen.getByText("Show 2 more")).toBeVisible();
        await frame();
        await page.screenshot({ path: `__screenshots__/backlog-end-${size}-${theme}.png` });
        await userEvent.click(screen.getByText("Show 2 more"));
        await expect.element(screen.getByText("Moon phase planting hints")).toBeVisible();
        list?.scrollTo({ top: list.scrollHeight });
        await frame();
        await page.screenshot({ path: `__screenshots__/backlog-expanded-${size}-${theme}.png` });
      }
    }
  }
});
